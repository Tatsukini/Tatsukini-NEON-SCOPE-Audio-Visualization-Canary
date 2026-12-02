// Copyright (C) 2026 Tatsukini
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// HDR10 导出用的取帧器。
//
// 常规导出走 Canvas2D + captureStream + MediaRecorder，拿不到浮点帧；
// HDR 模式改为：把 Canvas2D 画布当纹理上传到 WebGL2，在线性光里做曝光扩展，
// 再按 SMPTE ST 2084（PQ）编码写进 RGBA16F 帧缓冲，逐帧 readPixels 读回半浮点，
// 交给原生层用 FFmpeg 编成 10 bit HEVC（yuv420p10le）并写入 HDR10 静态元数据。
//
// 注意：源画面本身是 0–1 的 sRGB，这里做的是「线性化 + 曝光扩展 + PQ 编码」，
// 不是真正的高动态范围渲染——它能保证容器、传输函数、位深、元数据是真的 HDR10。

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  vUv.y = 1.0 - vUv.y;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uExposure;
uniform float uWhiteNits;
in vec2 vUv;
out vec4 outColor;

// sRGB -> 线性光
vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

// SMPTE ST 2084 (PQ)，输入是 0–1 的「相对 10000 nit」
vec3 linearToPq(vec3 v) {
  const float m1 = 0.1593017578125;
  const float m2 = 78.84375;
  const float c1 = 0.8359375;
  const float c2 = 18.8515625;
  const float c3 = 18.6875;
  vec3 y = clamp(v, 0.0, 1.0);
  vec3 ym = pow(y, vec3(m1));
  return pow((c1 + c2 * ym) / (1.0 + c3 * ym), vec3(m2));
}

void main() {
  vec3 srgb = texture(uTex, vUv).rgb;
  vec3 lin = srgbToLinear(srgb);
  // 曝光扩展：把线性值推到可能超过 1.0 的范围，高光才有余量。
  vec3 hdr = lin * uExposure;
  // 线性 1.0 视为参考白（默认 100 nit），再换算成「相对 10000 nit」的绝对值。
  vec3 nits = hdr * (uWhiteNits / 10000.0);
  outColor = vec4(linearToPq(nits), 1.0);
}`;

/** float32 -> 半浮点（IEEE 754 binary16）。 */
const _f32 = new Float32Array(1);
const _i32 = new Int32Array(_f32.buffer);
function floatToHalf(value) {
  _f32[0] = value;
  const bits = _i32[0];
  const sign = (bits >>> 16) & 0x8000;
  const exp = ((bits >>> 23) & 0xff) - 127 + 15;
  const mant = bits & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    const m = (mant | 0x800000) >>> (1 - exp);
    return sign | (m >>> 13);
  }
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | (mant >>> 13);
}
export class HdrTap {
  constructor(width, height) {
    this.width = Math.max(2, Math.round(width));
    this.height = Math.max(2, Math.round(height));
    this.ok = false;
    this.error = '';
    try {
      const canvas = document.createElement('canvas');
      canvas.width = this.width;
      canvas.height = this.height;
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
      });
      if (!gl) throw new Error('WebGL2 不可用');
      const floatExt = gl.getExtension('EXT_color_buffer_float');
      const halfExt = gl.getExtension('EXT_color_buffer_half_float');
      if (!floatExt && !halfExt) throw new Error('显卡/驱动不支持浮点帧缓冲（EXT_color_buffer_float）');
      this.canvas = canvas;
      this.gl = gl;
      this._build();
      this.floatPixels = new Float32Array(this.width * this.height * 4);
      this.pixels = new Uint16Array(this.width * this.height * 4);
      this.ok = true;
    } catch (err) {
      this.error = String(err?.message || err);
    }
  }

  _compile(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`着色器编译失败：${log}`);
    }
    return shader;
  }

  _build() {
    const gl = this.gl;
    const program = gl.createProgram();
    gl.attachShader(program, this._compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, this._compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`着色器链接失败：${gl.getProgramInfoLog(program)}`);
    }
    this.program = program;
    this.uTex = gl.getUniformLocation(program, 'uTex');
    this.uExposure = gl.getUniformLocation(program, 'uExposure');
    this.uWhiteNits = gl.getUniformLocation(program, 'uWhiteNits');

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    // 源纹理与渲染目标必须是两个不同纹理：同一个纹理会形成
    // framebuffer/texture 反馈环，绘制直接被丢弃，读回来全是 0。
    this.srcTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.srcTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, this.width, this.height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`帧缓冲不完整（0x${status.toString(16)}）`);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** 把一张画布抓成 PQ 编码的 RGBA16F 帧。返回 Uint16Array（4 通道/像素）。 */
  capture(source) {
    if (!this.ok) return null;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.program);
    gl.uniform1i(this.uTex, 0);
    gl.uniform1f(this.uExposure, this.exposure ?? 1.85);
    gl.uniform1f(this.uWhiteNits, this.whiteNits ?? 100);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // WebGL2 里从 RGBA16F 读 HALF_FLOAT 在很多驱动上直接返回全 0（实测就是这里出的黑屏），
    // 必须读 FLOAT 再自己压成半浮点。
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.FLOAT, this.floatPixels);
    // 逐像素调用函数太慢（720p 一帧 370 万次），这里用整型视图做位运算批处理。
    const src32 = this._src32 || (this._src32 = new Uint32Array(this.floatPixels.buffer));
    const dst = this.pixels;
    const n = src32.length;
    for (let i = 0; i < n; i += 1) {
      const bits = src32[i];
      const sign = (bits >>> 16) & 0x8000;
      const exp = ((bits >>> 23) & 0xff) - 112;
      const mant = bits & 0x7fffff;
      dst[i] = exp <= 0 ? sign : exp >= 31 ? (sign | 0x7c00) : (sign | (exp << 10) | (mant >>> 13));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return this.pixels;
  }

  destroy() {
    const gl = this.gl;
    if (!gl) return;
    try {
      gl.deleteFramebuffer(this.fbo);
      gl.deleteTexture(this.texture);
      gl.deleteProgram(this.program);
    } catch { /* context may already be lost */ }
    this.ok = false;
    this.gl = null;
  }
}
