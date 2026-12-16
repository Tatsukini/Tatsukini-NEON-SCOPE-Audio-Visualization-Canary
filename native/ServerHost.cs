// Copyright (C) 2026 Tatsukini
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace NeonScope;

/// <summary>
/// Loopback-only Kestrel server. Serves the embedded web UI and provides the
/// two native endpoints the frontend needs: FFmpeg health and MP4 conversion.
/// </summary>
internal sealed class ServerHost : IAsyncDisposable
{
    private WebApplication? _app;
    private readonly string _webRoot;
    private readonly string _tempRoot;
    private readonly IFileProvider _fileProvider;
    private readonly HashSet<string> _encoders = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _hwVendors = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, ConvertLogJob> _convertJobs = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, Process> _convertProcs = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, (string Path, DateTime At)> _audioSources = new(StringComparer.OrdinalIgnoreCase);
        private readonly ConcurrentDictionary<string, string> _uploads = new(StringComparer.OrdinalIgnoreCase);
    private static readonly HttpClient NetProxyClient = new(new HttpClientHandler
    {
        AllowAutoRedirect = false,
        UseCookies = false,
    })
    {
        Timeout = Timeout.InfiniteTimeSpan,
    };
    private const int NetProxyMaxBody = 256 * 1024;
    private const int NetProxyMaxResponse = 5 * 1024 * 1024;
    private static readonly HashSet<string> NetProxyHopHeaders = new(StringComparer.OrdinalIgnoreCase)
    {
        "host", "connection", "content-length", "transfer-encoding", "keep-alive", "upgrade",
        "proxy-connection", "accept-encoding",
    };

    private sealed class ConvertLogJob
    {
        private readonly List<string> _lines = new();
        public bool Done;
        public bool Cancelled;
        public string? Error;
        public DateTime UpdatedAt = DateTime.UtcNow;

        public void Push(string text)
        {
            lock (_lines)
            {
                foreach (var part in text.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
                {
                    var line = part.Trim();
                    if (line.Length == 0) continue;
                    _lines.Add(line);
                }
                if (_lines.Count > 220) _lines.RemoveRange(0, _lines.Count - 220);
            }
            UpdatedAt = DateTime.UtcNow;
        }

        public void Reset()
        {
            lock (_lines) _lines.Clear();
            UpdatedAt = DateTime.UtcNow;
        }

        public string[] Snapshot()
        {
            lock (_lines) return _lines.ToArray();
        }
    }

    private static readonly Dictionary<string, string> ContainerTypes = new()
    {
        ["mp4"] = "video/mp4",
        ["mkv"] = "video/x-matroska",
        ["mov"] = "video/quicktime",
        ["webm"] = "video/webm",
    };

    private static readonly HashSet<string> X264Presets = new(StringComparer.OrdinalIgnoreCase)
    {
        "ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower", "veryslow",
    };

    private static readonly Dictionary<string, int> VpxSpeed = new()
    {
        ["ultrafast"] = 8, ["fast"] = 6, ["medium"] = 4, ["slow"] = 2, ["veryslow"] = 1,
    };

    private static readonly Dictionary<string, int> SvtPreset = new()
    {
        ["ultrafast"] = 12, ["fast"] = 8, ["medium"] = 6, ["slow"] = 4, ["veryslow"] = 3,
    };

    private static readonly Dictionary<string, int> CrfDefault = new()
    {
        ["h264"] = 20, ["h265"] = 24, ["vp9"] = 32, ["vp8"] = 28, ["av1"] = 30,
    };

    private static readonly Dictionary<string, int> CrfMax = new()
    {
        ["h264"] = 51, ["h265"] = 51, ["vp9"] = 63, ["vp8"] = 63, ["av1"] = 63,
    };

    private static readonly Dictionary<string, Dictionary<string, string>> HwEncoders = new()
    {
        ["nvidia"] = new() { ["h264"] = "h264_nvenc", ["h265"] = "hevc_nvenc", ["av1"] = "av1_nvenc" },
        ["amd"] = new() { ["h264"] = "h264_amf", ["h265"] = "hevc_amf", ["av1"] = "av1_amf" },
        ["intel"] = new() { ["h264"] = "h264_qsv", ["h265"] = "hevc_qsv", ["av1"] = "av1_qsv" },
    };

    private static readonly Dictionary<string, string> SoftwareEncoders = new()
    {
        ["h264"] = "libx264", ["h265"] = "libx265", ["vp9"] = "libvpx-vp9", ["vp8"] = "libvpx",
    };

    private static readonly Dictionary<string, int> NvencPreset = new()
    {
        ["ultrafast"] = 1, ["superfast"] = 2, ["veryfast"] = 3, ["faster"] = 4, ["fast"] = 4,
        ["medium"] = 5, ["slow"] = 6, ["slower"] = 7, ["veryslow"] = 7,
    };

    private static readonly Dictionary<string, string> AmfQuality = new()
    {
        ["ultrafast"] = "speed", ["superfast"] = "speed", ["veryfast"] = "speed",
        ["faster"] = "balanced", ["fast"] = "balanced", ["medium"] = "balanced",
        ["slow"] = "quality", ["slower"] = "quality", ["veryslow"] = "quality",
    };

    private static readonly Dictionary<string, string> QsvPreset = new()
    {
        ["ultrafast"] = "veryfast", ["superfast"] = "veryfast", ["veryfast"] = "veryfast",
        ["faster"] = "faster", ["fast"] = "fast", ["medium"] = "medium",
        ["slow"] = "slow", ["slower"] = "slower", ["veryslow"] = "veryslow",
    };

    private static readonly string[] EncoderVendors = { "auto", "software", "nvidia", "amd", "intel" };

    public string BaseUrl { get; private set; } = string.Empty;
    public string? FfmpegPath { get; private set; }
    public string FfmpegVersion { get; private set; } = string.Empty;

    public ServerHost()
    {
        AppPaths.EnsureDirectories();
        _webRoot = AppPaths.WebRoot;
        _tempRoot = AppPaths.TempRoot;
        _fileProvider = new PhysicalFileProvider(_webRoot);
    }

    public async Task StartAsync(CancellationToken cancellationToken = default)
    {
        await ExtractWebAssetsAsync();
        CleanupOldJobs();
        DetectFfmpeg();

        var port = FindFreePort();
        BaseUrl = $"http://127.0.0.1:{port}/";

        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            Args = Array.Empty<string>(),
            ContentRootPath = AppContext.BaseDirectory,
            EnvironmentName = Environments.Production,
        });
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(options =>
        {
            options.Listen(IPAddress.Loopback, port);
            options.AddServerHeader = false;
            options.Limits.MaxRequestBodySize = 3L * 1024 * 1024 * 1024;
            options.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(30);
        });

        var app = builder.Build();

        app.MapGet("/api/health", () => Results.Json(new
        {
            ffmpeg = FfmpegPath != null,
            version = FfmpegVersion,
            platform = "win32",
            codecs = AvailableVideoCodecs(),
            audioCodecs = AvailableAudioCodecs(),
            encoders = _encoders.OrderBy(name => name, StringComparer.OrdinalIgnoreCase).ToArray(),
            hwVendors = _hwVendors.OrderBy(name => name, StringComparer.OrdinalIgnoreCase).ToArray(),
            tempFreeBytes = FreeSpaceBytes(_tempRoot),
        }));

        // 分片上传：大体积录制流不再走单个 POST，避免回环上传卡死
        app.MapPost("/api/upload/start", () =>
        {
            var id = Guid.NewGuid().ToString("N");
            var dir = Path.Combine(_tempRoot, "up-" + id);
            Directory.CreateDirectory(dir);
            _uploads[id] = Path.Combine(dir, "input.webm");
            return Results.Json(new { id });
        });

        app.MapPost("/api/upload/chunk", async (HttpContext context) =>
        {
            var id = (context.Request.Query["id"].FirstOrDefault() ?? "").Trim();
            if (id.Length == 0 || !_uploads.TryGetValue(id, out var path))
                return Results.Json(new { error = "上传会话不存在" }, statusCode: 404);
            await using (var stream = new FileStream(path, FileMode.Append, FileAccess.Write, FileShare.None))
            {
                await context.Request.Body.CopyToAsync(stream, context.RequestAborted);
            }
            return Results.Json(new { ok = true, size = new FileInfo(path).Length });
        });

        app.MapPost("/api/upload/abort", (string? id) =>
        {
            var key = (id ?? "").Trim();
            if (key.Length > 0 && _uploads.TryRemove(key, out var path))
            {
                try { TryDeleteDirectory(Path.GetDirectoryName(path)!); } catch { }
            }
            return Results.Ok(new { ok = true });
        });
        // 本地存档读取：宿主体弹出的文件选择框把路径交给页面，由这里回传字节
        app.MapGet("/api/local-file", (HttpContext context, string? path) =>
        {
            var file = (path ?? string.Empty).Trim();
            if (file.Length == 0 || !File.Exists(file)) return Results.NotFound();
            var ext = Path.GetExtension(file).ToLowerInvariant();
            if (!LocalFileGrants.IsGranted(file) && ext is not (".neon" or ".zip" or ".json"))
                return Results.BadRequest(new { error = "仅支持 .neon / .zip / .json" });
            var info = new FileInfo(file);
            if (info.Length > 1024L * 1024 * 1024)
                return Results.BadRequest(new { error = "文件过大" });
            return Results.File(file, "application/octet-stream");
        });
        app.MapPost("/api/log-open", () =>
        {
            ExportLogForm.ShowWindow();
            return Results.Ok(new { ok = true });
        });

        // 导出日志：前端把每一步都推过来，由原生窗口实时展示
        app.MapPost("/api/log", async (HttpContext context) =>
        {
            using var reader = new StreamReader(context.Request.Body, System.Text.Encoding.UTF8);
            var body = await reader.ReadToEndAsync();
            var level = context.Request.Headers["X-Log-Level"].FirstOrDefault() ?? "info";
            ExportLogForm.Append(level, body);
            return Results.Ok(new { ok = true });
        });

        app.MapPost("/api/convert/cancel", (string? id) =>
        {
            var key = Regex.Replace(id ?? string.Empty, "[^A-Za-z0-9._-]", string.Empty);
            if (key.Length > 64) key = key.Substring(0, 64);
            var killed = false;
            if (key.Length > 0 && _convertProcs.TryGetValue(key, out var process))
            {
                try { process.Kill(entireProcessTree: true); killed = true; } catch { }
                _convertProcs.TryRemove(key, out _);
            }
            if (key.Length > 0 && _convertJobs.TryGetValue(key, out var job))
            {
                job.Cancelled = true;
                job.Done = true;
                job.Error = "已取消";
                job.Push("已取消（客户端请求）");
            }
            return Results.Json(new { ok = true, killed });
        }).DisableAntiforgery();

        app.MapPost("/api/audio-source", async (HttpContext context) =>
        {
            var id = Regex.Replace(context.Request.Query["id"].FirstOrDefault() ?? string.Empty,
                "[^A-Za-z0-9._-]", string.Empty);
            if (id.Length > 64) id = id.Substring(0, 64);
            if (id.Length == 0) return Results.Json(new { error = "缺少任务 id" }, statusCode: 400);
            var ext = Regex.Replace(context.Request.Headers["X-Audio-Ext"].FirstOrDefault() ?? "bin",
                "[^A-Za-z0-9]", string.Empty);
            if (ext.Length == 0) ext = "bin";
            if (ext.Length > 5) ext = ext.Substring(0, 5);
            Directory.CreateDirectory(_tempRoot);
            PruneAudioSources();
            var target = Path.Combine(_tempRoot, $"audio-{id}.{ext}");
            try
            {
                await using (var file = new FileStream(target, FileMode.Create, FileAccess.Write,
                    FileShare.None, 1024 * 1024, true))
                {
                    await context.Request.Body.CopyToAsync(file, context.RequestAborted);
                }
                var info = new FileInfo(target);
                if (info.Length < 1024)
                {
                    info.Delete();
                    return Results.Json(new { error = "音频数据为空" }, statusCode: 400);
                }
                _audioSources[id] = (target, DateTime.UtcNow);
                return Results.Json(new { ok = true, bytes = info.Length });
            }
            catch (Exception ex)
            {
                try { if (File.Exists(target)) File.Delete(target); } catch { }
                return Results.Json(new { error = "音频上传失败：" + ex.Message }, statusCode: 500);
            }
        }).DisableAntiforgery();

        app.MapGet("/api/convert/log", (string? id) =>
        {
            PruneConvertJobs();
            ConvertLogJob? job = null;
            if (!string.IsNullOrWhiteSpace(id)) _convertJobs.TryGetValue(id, out job);
            return Results.Json(new
            {
                lines = job?.Snapshot() ?? Array.Empty<string>(),
                done = job?.Done ?? false,
                error = job?.Error,
            });
        });

        app.MapPost("/api/net-proxy", (Delegate)HandleNetProxyAsync)
            .DisableAntiforgery();

        // ── HDR10 导出：开会话 → 分块灌帧 → 收尾（浏览器不支持流式 fetch 请求体）──
        app.MapPost("/api/hdr-audio", async (HttpRequest request) =>
        {
            try
            {
                Directory.CreateDirectory(Path.Combine(_tempRoot, "hdr-audio"));
                var id = "a" + Guid.NewGuid().ToString("N")[..10];
                var target = Path.Combine(_tempRoot, "hdr-audio", id + ".bin");
                await using (var stream = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    await request.Body.CopyToAsync(stream);
                }
                HdrAudioFiles[id] = new FileInfo(target).Length;
                return Results.Json(new { id, bytes = new FileInfo(target).Length });
            }
            catch (Exception ex)
            {
                return Results.Json(new { error = ex.Message }, statusCode: 500);
            }
        }).DisableAntiforgery();

        // HDR10 转码：吃一段普通录制的视频，转成 HEVC 10bit / PQ / BT.2020 / HDR10 元数据。
        app.MapPost("/api/hdr-transcode", async (HttpContext context) =>
        {
            try
            {
                var jobDir = Path.Combine(_tempRoot, "hdrx-" + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(jobDir);
                var input = Path.Combine(jobDir, "source.bin");
                await using (var stream = new FileStream(input, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    await context.Request.Body.CopyToAsync(stream, context.RequestAborted);
                }
                var baseName = SanitizeFileName(context.Request.Headers["X-Output-Name"].FirstOrDefault()) ?? "neon-scope-hdr";
                var output = Path.Combine(jobDir, baseName + ".mkv");
                var crf = ClampInt(context.Request.Headers["X-HDR-Crf"].FirstOrDefault(), 18, 0, 51);
                var present = ClampInt(context.Request.Headers["X-HDR-Master-Nits"].FirstOrDefault(), 1000, 100, 4000);
                var maxCll = ClampInt(context.Request.Headers["X-HDR-Max-Cll"].FirstOrDefault(), 1000, 100, 4000);
                var maxFall = ClampInt(context.Request.Headers["X-HDR-Max-Fall"].FirstOrDefault(), 400, 50, 4000);
                var masterDisplay = $"G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L({present},1)";
                var fps = ClampInt(context.Request.Headers["X-Fps"].FirstOrDefault(), 60, 1, 240);
                // 音频参数：HDR 曾经写死 -c:a copy，导致伪 Hi-Res / 伪杜比在 HDR 下完全失效
                var allowedRates = new[] { 44100, 48000, 88200, 96000, 192000 };
                var sampleRate = int.TryParse(context.Request.Headers["X-Sample-Rate"].FirstOrDefault(), out var requestedRate)
                    && Array.IndexOf(allowedRates, requestedRate) >= 0
                    ? requestedRate
                    : 48000;
                var audioChannels = context.Request.Headers["X-Audio-Channels"].FirstOrDefault() == "6" ? 6 : 2;
                var audioCodec = OneOf(context.Request.Headers["X-Audio-Codec"].FirstOrDefault(),
                    new[] { "aac", "opus" }, "aac");
                var audioBitrate = 192;
                if (int.TryParse(context.Request.Headers["X-Audio-Bitrate"].FirstOrDefault(), out var parsedAudioBitrate))
                {
                    audioBitrate = Math.Clamp(parsedAudioBitrate, 64, 512);
                }
                var audioEncoder = audioCodec == "opus"
                    ? (_encoders.Count == 0 || _encoders.Contains("libopus") ? "libopus"
                    : _encoders.Contains("opus") ? "opus" : "aac")
                    : "aac";
                // 降速录制：与 /api/convert 一致，用 setpts + atempo 恢复到原始速度
                var playbackRate = 1.0;
                if (double.TryParse(context.Request.Headers["X-Playback-Rate"].FirstOrDefault(),
                    System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var parsedRate))
                {
                    playbackRate = Math.Clamp(parsedRate, 0.05, 1.0);
                }
                var retime = playbackRate < 0.995;
                var hdrLogId = Regex.Replace(context.Request.Headers["X-Log-Id"].FirstOrDefault() ?? string.Empty, "[^A-Za-z0-9._-]", string.Empty);
                string? hdrOriginalAudio = null;
                if ((context.Request.Headers["X-Audio-Original"].FirstOrDefault() ?? string.Empty) == "1"
                    && hdrLogId.Length > 0 && _audioSources.TryRemove(hdrLogId, out var hdrAudioEntry)
                    && File.Exists(hdrAudioEntry.Path))
                {
                    hdrOriginalAudio = hdrAudioEntry.Path;
                }
                var hdrLossless = (context.Request.Headers["X-Audio-Lossless"].FirstOrDefault() ?? "") == "1";
                if (!hdrLossless && audioChannels == 6 && audioEncoder == "aac" && _encoders.Contains("eac3")) { audioEncoder = "eac3"; audioCodec = "eac3"; }
                var hdrAudioBitrate = audioEncoder == "eac3" ? Math.Max(audioBitrate, 448) : audioBitrate;
                var args = new List<string> { "-y", "-i", input };
                if (hdrOriginalAudio != null) args.AddRange(new[] { "-i", hdrOriginalAudio });
                args.AddRange(new[]
                {
                    "-map", "0:v:0", "-map", hdrOriginalAudio != null ? "1:a:0" : "0:a:0?",
                    "-vf", $"{(retime ? string.Create(System.Globalization.CultureInfo.InvariantCulture, $"setpts={playbackRate:F4}*PTS,") : "")}zscale=pin=bt709:tin=bt709:min=bt709:rin=tv:p=bt2020:t=smpte2084:m=bt2020nc:r=tv:npl=1000,format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc:range=tv",
                });
                if (retime) args.AddRange(new[] { "-r", fps.ToString() });
                args.AddRange(new[]
                {
                    "-c:v", "libx265", "-preset", "medium", "-crf", crf.ToString(),
                    "-x265-params",
                    $"hdr10=1:hdr10-opt=1:repeat-headers=1:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:master-display={masterDisplay}:max-cll={maxCll},{maxFall}",
                    "-color_primaries", "bt2020", "-color_trc", "smpte2084", "-colorspace", "bt2020nc",
                });
                // 原始音频文件本身已是原速，只有录制流（随播放降速）才需要 atempo 补回
                if (retime && hdrOriginalAudio == null)
                {
                    args.AddRange(new[] { "-af", string.Create(System.Globalization.CultureInfo.InvariantCulture, $"atempo={1 / playbackRate:F4}") });
                }
                if (hdrLossless)
                {
                    args.AddRange(new[] { "-c:a", "flac", "-sample_fmt", "s32" });
                }
                else
                {
                    args.AddRange(new[] { "-c:a", audioEncoder, "-b:a", $"{hdrAudioBitrate}k" });
                }
                args.AddRange(new[] { "-threads", "0", "-ar", (audioCodec == "opus" || audioCodec == "eac3") ? "48000" : sampleRate.ToString() });
                if (audioChannels == 6) args.AddRange(new[] { "-ac", "6", "-channel_layout", "5.1" });
                args.AddRange(new[] { "-shortest", output });
                var hdrRun = await RunFfmpegAsync(args.ToArray(), jobDir); var code = hdrRun.Code; var errText = hdrRun.ErrorText;
                if (code != 0 || !File.Exists(output))
                {
                    TryDeleteDirectory(jobDir);
                    return Results.Json(new { error = "HDR10 转码失败：" + errText }, statusCode: 500);
                }
                var info = new FileInfo(output);
                context.Response.ContentType = "video/x-matroska";
                context.Response.ContentLength = info.Length;
                context.Response.Headers["Content-Disposition"] =
                    $"attachment; filename=\"{baseName}-hdr10.mkv\"; filename*=UTF-8''{Uri.EscapeDataString(baseName + "-hdr10.mkv")}";
                context.Response.Headers.CacheControl = "no-store";
                await using (var read = info.OpenRead())
                {
                    await read.CopyToAsync(context.Response.Body, context.RequestAborted);
                }
                TryDeleteDirectory(jobDir);
                return Results.Empty;
            }
            catch (Exception ex)
            {
                AppPaths.Log("HDR transcode failed: " + ex.Message);
                return Results.Json(new { error = ex.Message }, statusCode: 500);
            }
        }).DisableAntiforgery();
        app.MapPost("/api/hdr-start", (HttpRequest request) =>
        {
            try
            {
                var width = ClampInt(request.Headers["X-HDR-Width"].FirstOrDefault(), 1920, 2, 7680);
                var height = ClampInt(request.Headers["X-HDR-Height"].FirstOrDefault(), 1080, 2, 4320);
                var fps = ClampInt(request.Headers["X-HDR-Fps"].FirstOrDefault(), 60, 1, 240);
                var crf = ClampInt(request.Headers["X-HDR-Crf"].FirstOrDefault(), 18, 0, 51);
                var present = ClampInt(request.Headers["X-HDR-Master-Nits"].FirstOrDefault(), 1000, 100, 4000);
                var maxCll = ClampInt(request.Headers["X-HDR-Max-Cll"].FirstOrDefault(), 1000, 100, 4000);
                var maxFall = ClampInt(request.Headers["X-HDR-Max-Fall"].FirstOrDefault(), 400, 50, 4000);
                var baseName = SanitizeFileName(request.Headers["X-Output-Name"].FirstOrDefault()) ?? "neon-scope-hdr";
                var jobDir = Path.Combine(_tempRoot, "hdr-" + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(jobDir);
                var output = Path.Combine(jobDir, baseName + ".mkv");
                var masterDisplay = $"G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L({present},1)";
                var args = new List<string>
                {
                    "-y", "-f", "rawvideo", "-pix_fmt", "rgba",
                    "-s", $"{width}x{height}", "-framerate", fps.ToString(), "-i", "pipe:0",
                    "-an", "-vf", "zscale=pin=bt709:tin=bt709:min=bt709:rin=tv:p=bt2020:t=smpte2084:m=bt2020nc:r=tv:npl=1000,format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc:range=tv",
                    "-c:v", "libx265", "-preset", "ultrafast", "-crf", crf.ToString(),
                    "-x265-params",
                    $"hdr10=1:hdr10-opt=1:repeat-headers=1:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:master-display={masterDisplay}:max-cll={maxCll},{maxFall}",
                    "-color_primaries", "bt2020", "-color_trc", "smpte2084", "-colorspace", "bt2020nc",
                    output,
                };
                var psi = new ProcessStartInfo
                {
                    FileName = FfmpegPath,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardInput = true,
                    RedirectStandardOutput = false,
                    RedirectStandardError = true,
                };
                foreach (var a in args) psi.ArgumentList.Add(a);
                var proc = new Process { StartInfo = psi };
                var err = new System.Text.StringBuilder();
                proc.ErrorDataReceived += (_, e) =>
                {
                    if (e.Data == null) return;
                    lock (err) { err.AppendLine(e.Data); if (err.Length > 12000) err.Remove(0, 6000); }
                };
                proc.Start();
                proc.BeginErrorReadLine();
                var id = "h" + Guid.NewGuid().ToString("N")[..10];
                HdrJobs[id] = new HdrJob(proc, jobDir, output, baseName, width, height, fps, err);
                return Results.Json(new { id });
            }
            catch (Exception ex)
            {
                AppPaths.Log("HDR start failed: " + ex.Message);
                return Results.Json(new { error = ex.Message }, statusCode: 500);
            }
        }).DisableAntiforgery();

        app.MapPost("/api/hdr-chunk", async (HttpContext context) =>
        {
            var id = context.Request.Query["id"].ToString();
            if (string.IsNullOrEmpty(id) || !HdrJobs.TryGetValue(id, out var job))
                return Results.Json(new { error = "HDR 会话不存在或已超时" }, statusCode: 404);
            try
            {
                await context.Request.Body.CopyToAsync(job.Process.StandardInput.BaseStream, context.RequestAborted);
                await job.Process.StandardInput.BaseStream.FlushAsync(context.RequestAborted);
                return Results.Json(new { ok = true });
            }
            catch (Exception ex)
            {
                return Results.Json(new { error = "写入帧失败：" + ex.Message }, statusCode: 500);
            }
        }).DisableAntiforgery();

        app.MapPost("/api/hdr-finish", async (HttpContext context) =>
        {
            var id = context.Request.Query["id"].ToString();
            if (string.IsNullOrEmpty(id) || !HdrJobs.TryRemove(id, out var job))
                return Results.Json(new { error = "HDR 会话不存在或已超时" }, statusCode: 404);
            try
            {
                try { job.Process.StandardInput.BaseStream.Close(); } catch { }
            // 客户端断开时结束 HDR 编码进程，避免留下孤儿与临时目录
            using var hdrAbort = context.RequestAborted.Register(() =>
            {
                try { if (!job.Process.HasExited) job.Process.Kill(entireProcessTree: true); } catch { }
            });
                await job.Process.WaitForExitAsync();
                if (job.Process.ExitCode != 0 || !File.Exists(job.Output))
                {
                    var text = job.Errors.ToString();
                    TryDeleteDirectory(job.Dir);
                    return Results.Json(new { error = "HDR10 编码失败：" + text[^Math.Min(800, text.Length)..] }, statusCode: 500);
                }
                var finalPath = job.Output;
                var audioId = context.Request.Headers["X-HDR-Audio-Id"].FirstOrDefault();
                if (!string.IsNullOrEmpty(audioId) && HdrAudioFiles.ContainsKey(audioId))
                {
                    var audioPath = Path.Combine(_tempRoot, "hdr-audio", audioId + ".bin");
                    if (File.Exists(audioPath))
                    {
                        var muxed = Path.Combine(job.Dir, "muxed.mkv");
                        var muxArgs = new[] { "-y", "-i", job.Output, "-i", audioPath, "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-shortest", muxed };
                        var (muxCode, _) = await RunFfmpegAsync(muxArgs, job.Dir);
                        if (muxCode == 0 && File.Exists(muxed)) { finalPath = muxed; try { File.Delete(audioPath); } catch { } HdrAudioFiles.TryRemove(audioId, out _); }
                    }
                }
                var info = new FileInfo(finalPath);
                context.Response.ContentType = "video/x-matroska";
                context.Response.ContentLength = info.Length;
                context.Response.Headers["Content-Disposition"] =
                    $"attachment; filename=\"{SafeAscii(job.BaseName)}.mkv\"; filename*=UTF-8''{Uri.EscapeDataString(job.BaseName + ".mkv")}";
                context.Response.Headers.CacheControl = "no-store";
                await using (var read = info.OpenRead())
                {
                    await read.CopyToAsync(context.Response.Body, context.RequestAborted);
                }
                return Results.Empty;
            }
            catch (Exception ex)
            {
                AppPaths.Log("HDR finish failed: " + ex.Message);
                return Results.Json(new { error = ex.Message }, statusCode: 500);
            }
            finally
            {
                TryDeleteDirectory(job.Dir);
            }
        }).DisableAntiforgery();
        app.MapPost("/api/convert", (Delegate)HandleConvertAsync)
            .DisableAntiforgery();

        app.MapGet("/api/last-archive", (HttpContext context, string? folder) =>
            ServeRecentFileAsync(context, folder, archive: true));

        app.MapGet("/api/recent-audio", (HttpContext context, string? folder) =>
            ServeRecentFileAsync(context, folder, archive: false));

        app.MapGet("/api/saves", (string? folder) =>
        {
            try
            {
                var targetFolder = string.IsNullOrWhiteSpace(folder)
                    ? Path.Combine(AppPaths.Root, "Saves")
                    : folder;
                var files = Directory.Exists(targetFolder)
                    ? Directory.GetFiles(targetFolder, "*.NEON")
                        .Select(Path.GetFileName)
                        .Where(name => !string.IsNullOrWhiteSpace(name))
                        .ToArray()
                    : Array.Empty<string>();
                return Results.Json(new { ok = true, files });
            }
            catch (Exception ex)
            {
                return Results.Json(new { ok = false, files = Array.Empty<string>(), message = ex.Message });
            }
        });

        app.MapPost("/api/save-archive", async (HttpRequest request, string? filename, string? folder) =>
        {
            try
            {
                var targetFolder = string.IsNullOrWhiteSpace(folder)
                    ? Path.Combine(AppPaths.Root, "Saves")
                    : folder;
                Directory.CreateDirectory(targetFolder);
                var safeName = Path.GetFileName(string.IsNullOrWhiteSpace(filename) ? "neon-scope.NEON" : filename);
                if (string.IsNullOrWhiteSpace(safeName)) safeName = "neon-scope.NEON";
                var target = Path.Combine(targetFolder, safeName);
                await using (var stream = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    await request.Body.CopyToAsync(stream);
                }
                return Results.Json(new { ok = true, path = target });
            }
            catch (Exception ex)
            {
                AppPaths.Log("HTTP archive save failed: " + ex.Message);
                return Results.Json(new { ok = false, message = ex.Message }, statusCode: 500);
            }
        }).DisableAntiforgery();

        app.MapGet("/api/autosave", (HttpContext context) => ServeAutosaveAsync(context));

        app.MapPost("/api/autosave", async (HttpRequest request) =>
        {
            try
            {
                var target = ResolveAutosavePath(request);
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                var temp = target + ".tmp";
                await using (var stream = new FileStream(temp, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    await request.Body.CopyToAsync(stream);
                }
                if (File.Exists(target)) File.Delete(target);
                File.Move(temp, target);
                return Results.Json(new { ok = true, path = target });
            }
            catch (Exception ex)
            {
                AppPaths.Log("HTTP autosave failed: " + ex.Message);
                return Results.Json(new { ok = false, message = ex.Message }, statusCode: 500);
            }
        }).DisableAntiforgery();

        app.MapDelete("/api/autosave", (HttpRequest request) =>
        {
            try
            {
                var target = ResolveAutosavePath(request);
                if (File.Exists(target)) File.Delete(target);
                return Results.Json(new { ok = true });
            }
            catch (Exception ex)
            {
                return Results.Json(new { ok = false, message = ex.Message }, statusCode: 500);
            }
        });

        var defaultFiles = new DefaultFilesOptions { FileProvider = _fileProvider };
        defaultFiles.DefaultFileNames.Clear();
        defaultFiles.DefaultFileNames.Add("index.html");
        app.UseDefaultFiles(defaultFiles);
        app.UseStaticFiles(new StaticFileOptions
        {
            FileProvider = _fileProvider,
            ServeUnknownFileTypes = true,
            OnPrepareResponse = ctx =>
            {
                ctx.Context.Response.Headers.CacheControl = "no-cache";
            },
        });

        await app.StartAsync(cancellationToken);
        _app = app;
        AppPaths.Log($"Server started at {BaseUrl}");
        AppPaths.Log(FfmpegPath == null
            ? "FFmpeg not found. MP4 export will fall back to WebM."
            : $"FFmpeg: {FfmpegPath} ({FfmpegVersion})");
    }

    private static readonly HashSet<string> ArchiveExtensions = new(StringComparer.OrdinalIgnoreCase) { ".neon" };
    private sealed record HdrJob(Process Process, string Dir, string Output, string BaseName, int Width, int Height, int Fps, System.Text.StringBuilder Errors);
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, HdrJob> HdrJobs = new();
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, long> HdrAudioFiles = new();

    private static int ClampInt(string? raw, int fallback, int min, int max)
    {
        return int.TryParse(raw, out var value) ? Math.Clamp(value, min, max) : fallback;
    }
    private static string AutosavePath => Path.Combine(AppPaths.Root, "Autosave", "autosave.NEON");

    /// <summary>
    /// 自动存档位置跟随设置里的「存档位置」：带 ?folder= 且目录存在时写进那个目录，
    /// 否则退回程序数据目录下的 Autosave。
    /// </summary>
    private static string ResolveAutosavePath(HttpRequest request)
    {
        try
        {
            var folder = request.Query["folder"].ToString();
            if (!string.IsNullOrWhiteSpace(folder))
            {
                folder = folder.Trim();
                if (Path.IsPathFullyQualified(folder) && Directory.Exists(folder))
                    return Path.Combine(folder, "autosave.NEON");
            }
        }
        catch (Exception ex)
        {
            AppPaths.Log("Autosave folder resolve failed: " + ex.Message);
        }
        return AutosavePath;
    }
    private static readonly HashSet<string> AudioExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".mp3", ".wav", ".flac", ".ogg", ".oga", ".opus", ".m4a", ".aac", ".wma", ".aif", ".aiff",
    };

    private static readonly FileExtensionContentTypeProvider ContentTypes = CreateContentTypes();

    private static FileExtensionContentTypeProvider CreateContentTypes()
    {
        var provider = new FileExtensionContentTypeProvider();
        provider.Mappings[".neon"] = "application/zip";
        return provider;
    }

    private static IEnumerable<string> RecentSourceFolders(string? folder)
    {
        var list = new List<string>();
        if (!string.IsNullOrWhiteSpace(folder)) list.Add(folder);
        list.Add(Path.Combine(AppPaths.Root, "Saves"));
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (!string.IsNullOrWhiteSpace(home))
        {
            list.Add(Path.Combine(home, "Desktop"));
            list.Add(Path.Combine(home, "Music"));
            list.Add(Path.Combine(home, "Downloads"));
        }
        return list.Where(Directory.Exists).Distinct(StringComparer.OrdinalIgnoreCase);
    }

    private static FileInfo? FindNewestFile(IEnumerable<string> dirs, HashSet<string> exts, int depth = 1)
    {
        FileInfo? best = null;
        foreach (var dir in dirs)
        {
            try
            {
                var options = new EnumerationOptions
                {
                    RecurseSubdirectories = depth > 0,
                    MaxRecursionDepth = depth,
                    IgnoreInaccessible = true,
                    AttributesToSkip = FileAttributes.System,
                };
                foreach (var file in new DirectoryInfo(dir).EnumerateFiles("*", options))
                {
                    if (!exts.Contains(file.Extension) || file.Length < 1024) continue;
                    if (best == null || file.LastWriteTimeUtc > best.LastWriteTimeUtc) best = file;
                }
            }
            catch { /* unreadable folder, skip */ }
        }
        return best;
    }

    private static async Task<IResult> ServeRecentFileAsync(HttpContext context, string? folder, bool archive)
    {
        var found = FindNewestFile(RecentSourceFolders(folder), archive ? ArchiveExtensions : AudioExtensions);
        if (found == null) return Results.Json(new { error = "not found" }, statusCode: 404);
        var mime = ContentTypes.TryGetContentType(found.Name, out var type)
            ? type
            : (archive ? "application/zip" : "application/octet-stream");
        context.Response.ContentType = mime;
        context.Response.ContentLength = found.Length;
        context.Response.Headers["X-File-Name"] = Uri.EscapeDataString(found.Name);
        context.Response.Headers.CacheControl = "no-store";
        await using var stream = found.OpenRead();
        await stream.CopyToAsync(context.Response.Body, context.RequestAborted);
        return Results.Empty;
    }

    private static async Task ServeAutosaveAsync(HttpContext context)
    {
        var path = ResolveAutosavePath(context.Request);
        if (!File.Exists(path))
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            await context.Response.WriteAsJsonAsync(new { error = "not found" });
            return;
        }
        var info = new FileInfo(path);
        context.Response.ContentType = "application/zip";
        context.Response.ContentLength = info.Length;
        context.Response.Headers["X-File-Name"] = "autosave.NEON";
        context.Response.Headers.CacheControl = "no-store";
        await using var stream = info.OpenRead();
        await stream.CopyToAsync(context.Response.Body, context.RequestAborted);
    }

    /// <summary>
    /// 纯音频导出：请求体是一段 WAV，用本机 FFmpeg 转成 FLAC / WAV 后回传。
    /// </summary>
    private async Task<IResult> HandleAudioOnlyConvertAsync(HttpContext context, string? outputName, string extension)
    {
        var allowedRates = new[] { 44100, 48000, 88200, 96000, 192000 };
        var sampleRate = int.TryParse(context.Request.Headers["X-Sample-Rate"].FirstOrDefault(), out var requestedRate)
            && Array.IndexOf(allowedRates, requestedRate) >= 0
            ? requestedRate
            : 48000;
        var channels = context.Request.Headers["X-Audio-Channels"].FirstOrDefault() == "6" ? 6 : 2;
        var depth = context.Request.Headers["X-Bit-Depth"].FirstOrDefault() ?? "24";
        var sampleFmt = depth == "16" ? "s16" : depth == "32f" ? "flt" : "s32";
        var audioCodec = extension == "flac"
            ? "flac"
            : depth == "16" ? "pcm_s16le" : depth == "32f" ? "pcm_f32le" : "pcm_s24le";
        if (extension == "flac" && sampleFmt == "flt") sampleFmt = "s32"; // FLAC 只吃整数样本

        var jobDir = Path.Combine(_tempRoot, "audio-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(jobDir);
        var inputExt = Regex.Replace(context.Request.Headers["X-Audio-Ext"].FirstOrDefault() ?? "wav", "[^a-z0-9]", "").ToLowerInvariant();
        if (inputExt.Length == 0) inputExt = "wav";
        var inputPath = Path.Combine(jobDir, "input." + inputExt);
        var outputPath = Path.Combine(jobDir, "output." + extension);
        try
        {
            await using (var stream = new FileStream(inputPath, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                await context.Request.Body.CopyToAsync(stream);
            }
            var args = new[]
            {
                "-y", "-i", inputPath, "-vn",
                "-ar", sampleRate.ToString(), "-ac", channels.ToString(),
                "-c:a", audioCodec, "-sample_fmt", sampleFmt, outputPath,
            };
            var hdrRun = await RunFfmpegAsync(args.ToArray(), jobDir); var code = hdrRun.Code; var errText = hdrRun.ErrorText;
            if (code != 0 || !File.Exists(outputPath))
            {
                AppPaths.Log("Audio-only convert failed: " + errText);
                return Results.Json(new { error = "FFmpeg 音频编码失败：" + Tail(errText, 800) },
                    statusCode: StatusCodes.Status500InternalServerError);
            }
            var info = new FileInfo(outputPath);
            var name = string.IsNullOrWhiteSpace(outputName) ? "neon-scope" : outputName!;
            var asciiName = SafeAscii(name) + "." + extension;
            context.Response.ContentType = extension == "flac" ? "audio/flac" : "audio/wav";
            context.Response.ContentLength = info.Length;
            context.Response.Headers["Content-Disposition"] =
                $"attachment; filename=\"{asciiName}\"; filename*=UTF-8''{Uri.EscapeDataString(name + "." + extension)}";
            context.Response.Headers.CacheControl = "no-store";
            await using var read = info.OpenRead();
            await read.CopyToAsync(context.Response.Body, context.RequestAborted);
            return Results.Empty;
        }
        catch (Exception ex)
        {
            AppPaths.Log("Audio-only convert error: " + ex.Message);
            return Results.Json(new { error = ex.Message }, statusCode: StatusCodes.Status500InternalServerError);
        }
        finally
        {
            TryDeleteDirectory(jobDir);
        }
    }

    private async Task<(int Code, string ErrorText)> RunFfmpegAsync(string[] args, string workingDir)
    {
        var psi = new ProcessStartInfo
        {
            FileName = FfmpegPath,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            WorkingDirectory = workingDir,
        };
        foreach (var arg in args) psi.ArgumentList.Add(arg);
        using var process = new Process { StartInfo = psi };
        var errText = string.Empty;
        process.ErrorDataReceived += (_, e) =>
        {
            if (e.Data == null) return;
            errText += e.Data + "\n";
            if (errText.Length > 16000) errText = errText[^8000..];
        };
        process.Start();
        process.BeginErrorReadLine();
        process.BeginOutputReadLine();
        await process.WaitForExitAsync();
        return (process.ExitCode, errText);
    }

    private static string Tail(string text, int max)
        => string.IsNullOrEmpty(text) ? "" : text.Length <= max ? text : text[^max..];

    private static string SafeAscii(string name)
    {
        var sb = new System.Text.StringBuilder(name.Length);
        foreach (var ch in name)
        {
            sb.Append(ch >= 0x20 && ch <= 0x7E ? ch : '_');
        }
        return sb.ToString();
    }

    private async Task<IResult> HandleConvertAsync(HttpContext context)
    {
        if (!HttpMethods.IsPost(context.Request.Method))
        {
            return Results.StatusCode(StatusCodes.Status405MethodNotAllowed);
        }
        if (FfmpegPath == null)
        {
            return Results.Json(new { error = "未检测到 FFmpeg。请把 ffmpeg.exe 放在本程序同目录，或安装 FFmpeg 并加入 PATH。" },
                statusCode: StatusCodes.Status503ServiceUnavailable);
        }

        var outputName = SanitizeFileName(context.Request.Headers["X-Output-Name"].FirstOrDefault());
        var rawContainer = (context.Request.Headers["X-Container"].FirstOrDefault() ?? "").ToLowerInvariant();
        // 纯音频导出（FLAC / WAV）：不涉及视频流，直接交给音频编码分支。
        if (rawContainer == "flac" || rawContainer == "wav")
        {
            return await HandleAudioOnlyConvertAsync(context, outputName, rawContainer);
        }
        var container = OneOf(context.Request.Headers["X-Container"].FirstOrDefault(), ContainerTypes.Keys, "mp4");
        var codec = OneOf(context.Request.Headers["X-Codec"].FirstOrDefault(), new[] { "h264", "h265", "av1", "vp9", "vp8" }, "h264");
        var requestedVendor = OneOf(
            (context.Request.Headers["X-Encoder"].FirstOrDefault() ?? "auto").ToLowerInvariant(),
            EncoderVendors, "auto");
        var encoder = ResolveEncoder(codec, requestedVendor);
        if (encoder == null)
        {
            return Results.Json(new { error = $"当前 FFmpeg 不支持 {codec.ToUpperInvariant()} 编码，请改用其他编码或更新 FFmpeg。" },
                statusCode: StatusCodes.Status400BadRequest);
        }

        var crf = CrfDefault.GetValueOrDefault(codec, 20);
        if (int.TryParse(context.Request.Headers["X-Video-CRF"].FirstOrDefault(), out var parsedCrf))
        {
            crf = Math.Clamp(parsedCrf, 0, CrfMax.GetValueOrDefault(codec, 51));
        }

        var preset = context.Request.Headers["X-Preset"].FirstOrDefault();
        if (string.IsNullOrWhiteSpace(preset) || !X264Presets.Contains(preset)) preset = "medium";

        var fps = 60;
        if (int.TryParse(context.Request.Headers["X-Fps"].FirstOrDefault(), out var parsedFps))
        {
            fps = Math.Clamp(parsedFps, 1, 240);
        }
        var gopSeconds = 2.0;
        if (double.TryParse(context.Request.Headers["X-Gop"].FirstOrDefault(),
                System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var parsedGop))
        {
            gopSeconds = Math.Clamp(parsedGop, 0.5, 10.0);
        }
        var gopFrames = Math.Max(1, (int)Math.Round(gopSeconds * fps));

        // 采样率白名单：88.2 kHz 以上是升采样模拟，由 FFmpeg 重采样写出。
        var allowedRates = new[] { 44100, 48000, 88200, 96000, 192000 };
        var sampleRate = int.TryParse(context.Request.Headers["X-Sample-Rate"].FirstOrDefault(), out var requestedRate)
            && Array.IndexOf(allowedRates, requestedRate) >= 0
            ? requestedRate
            : 48000;
        var audioChannels = context.Request.Headers["X-Audio-Channels"].FirstOrDefault() == "6" ? 6 : 2;
        var audioBitrate = 192;
        if (int.TryParse(context.Request.Headers["X-Audio-Bitrate"].FirstOrDefault(), out var parsedAudioBitrate))
        {
            audioBitrate = Math.Clamp(parsedAudioBitrate, 64, 512);
        }
        var audioCodec = OneOf(context.Request.Headers["X-Audio-Codec"].FirstOrDefault(),
            new[] { "aac", "opus" }, container == "webm" ? "opus" : "aac");
        if (container == "webm") audioCodec = "opus";
        if (container == "mp4" || container == "mov") audioCodec = "aac";
        var audioEncoder = audioCodec == "opus"
            ? (_encoders.Count == 0 || _encoders.Contains("libopus") ? "libopus"
                : _encoders.Contains("opus") ? "opus" : null)
            : "aac";
        if (audioEncoder == null)
        {
            return Results.Json(new { error = "当前 FFmpeg 不支持 OPUS 编码，无法封装 WebM。" },
                statusCode: StatusCodes.Status400BadRequest);
        }

        var jobDir = Path.Combine(_tempRoot, "job-" + Guid.NewGuid().ToString("N"));
            var losslessAudio = (context.Request.Headers["X-Audio-Lossless"].FirstOrDefault() ?? "") == "1";
            var effectiveAudioBitrate = audioBitrate;
            if (!losslessAudio && audioChannels == 6 && audioEncoder == "aac" && container != "webm" && _encoders.Contains("eac3"))
            {
                audioEncoder = "eac3";
                audioCodec = "eac3";
                effectiveAudioBitrate = Math.Max(audioBitrate, 448);
            }
        Directory.CreateDirectory(jobDir);
        var inputPath = Path.Combine(jobDir, "input.webm");
        var outputPath = Path.Combine(jobDir, "output." + container);

        var logId = Regex.Replace(context.Request.Headers["X-Log-Id"].FirstOrDefault() ?? string.Empty,
            "[^A-Za-z0-9._-]", string.Empty);
        if (logId.Length > 64) logId = logId.Substring(0, 64);
        ConvertLogJob? logJob = null;
        if (logId.Length > 0)
        {
            PruneConvertJobs();
            logJob = _convertJobs.GetOrAdd(logId, _ => new ConvertLogJob());
            logJob.Reset();
        }

        var playbackRate = 1.0;
        if (double.TryParse(context.Request.Headers["X-Playback-Rate"].FirstOrDefault(),
                System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var parsedRate))
        {
            playbackRate = Math.Clamp(parsedRate, 0.05, 1.0);
        }
        var retime = playbackRate < 0.995;
        logJob?.Push($"retime {playbackRate:F4}x  fps {fps}  codec {codec}");
        logJob?.Push($"encoder {encoder}  vendor {requestedVendor}  hardware {(EncoderKind(encoder) == "software" ? "no" : "yes")}");

        string? originalAudio = null;
        if ((context.Request.Headers["X-Audio-Original"].FirstOrDefault() ?? string.Empty) == "1"
            && logId.Length > 0 && _audioSources.TryRemove(logId, out var audioEntry)
            && File.Exists(audioEntry.Path))
        {
            originalAudio = audioEntry.Path;
        }
        logJob?.Push(originalAudio != null ? "audio source: original file" : "audio source: recorded stream");

        try
        {
            var inputId = Regex.Replace(context.Request.Headers["X-Input-Id"].FirstOrDefault() ?? string.Empty,
                "[^A-Za-z0-9]", string.Empty);
            if (inputId.Length > 0 && _uploads.TryRemove(inputId, out var uploadedPath) && File.Exists(uploadedPath))
            {
                inputPath = uploadedPath;
                logJob?.Push($"[ffmpeg] 使用分片上传的录制流 · {new FileInfo(inputPath).Length / (1024 * 1024)} MB");
            }
            else
            {
                await using (var file = new FileStream(inputPath, FileMode.Create, FileAccess.Write, FileShare.None, 1024 * 1024, true))
                {
                    await context.Request.Body.CopyToAsync(file, context.RequestAborted);
                }
            }

            var inputInfo = new FileInfo(inputPath);
            if (!inputInfo.Exists || inputInfo.Length < 1024)
            {
                TryDeleteDirectory(jobDir);
                return Results.Json(new { error = "上传的视频流为空或损坏。" },
                    statusCode: StatusCodes.Status400BadRequest);
            }

            List<string> BuildArgs(string videoEncoder)
            {
                var list = new List<string>
                {
                    "-hide_banner", "-loglevel", "info", "-stats", "-stats_period", "1", "-y",
                    "-i", inputPath,
                };
                if (originalAudio != null) list.AddRange(new[] { "-i", originalAudio });
                list.AddRange(new[]
                {
                    "-map", "0:v:0", "-map", originalAudio != null ? "1:a:0" : "0:a:0?",
                    "-vf", $"{(retime ? string.Create(System.Globalization.CultureInfo.InvariantCulture, $"setpts={playbackRate:F4}*PTS,") : string.Empty)}scale=trunc(iw/2)*2:trunc(ih/2)*2",
                });
                if (retime) list.AddRange(new[] { "-r", fps.ToString() });
                list.AddRange(VideoEncoderArgs(videoEncoder, preset, crf));
                if (NeedsHvc1Tag(videoEncoder)) list.AddRange(new[] { "-tag:v", "hvc1" });
                list.AddRange(new[] { "-pix_fmt", "yuv420p", "-g", gopFrames.ToString() });
                if (retime && originalAudio == null)
                {
                    list.AddRange(new[] { "-af", string.Create(System.Globalization.CultureInfo.InvariantCulture, $"atempo={1 / playbackRate:F4}") });
                }
                if (container == "mp4" || container == "mov") list.AddRange(new[] { "-movflags", "+faststart" });
            if (losslessAudio) list.AddRange(new[] { "-c:a", "flac", "-sample_fmt", "s32" });
            else list.AddRange(new[] { "-c:a", audioEncoder, "-b:a", $"{effectiveAudioBitrate}k" });
                // 音频转码/重采样尽量吃满多核（-threads 0 交给 ffmpeg 自动分配）
            list.AddRange(new[] { "-threads", "0", "-ar", (audioCodec == "opus" || audioCodec == "eac3") ? "48000" : sampleRate.ToString() });
                // 伪杜比：矩阵上混到 6 声道（模拟，不是真正的 Dolby 编码）。
                if (audioChannels == 6) list.AddRange(new[] { "-ac", "6", "-channel_layout", "5.1" });
                list.AddRange(new[] { "-shortest", outputPath });
                return list;
            }

            async Task<(int Code, string ErrorText, string? StartError)> RunAttemptAsync(string videoEncoder)
            {
                var psi = new ProcessStartInfo
                {
                    FileName = FfmpegPath,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    WindowStyle = ProcessWindowStyle.Hidden,
                };
                foreach (var arg in BuildArgs(videoEncoder)) psi.ArgumentList.Add(arg);

                Process? process;
                try
                {
                    process = Process.Start(psi);
                }
                catch (Exception ex)
                {
                    return (-1, ex.Message, ex.Message);
                }
                if (process == null) return (-1, string.Empty, "无法启动 FFmpeg 进程。");
                if (logId.Length > 0) _convertProcs[logId] = process;
                try
                {
                    var errorBuffer = new StringBuilder();
                    var readTask = Task.Run(async () =>
                    {
                        var buffer = new char[4096];
                        var pending = new StringBuilder();
                        try
                        {
                            while (true)
                            {
                                var read = await process.StandardError.ReadAsync(buffer, 0, buffer.Length);
                                if (read <= 0) break;
                                var text = new string(buffer, 0, read);
                                if (errorBuffer.Length < 8000) errorBuffer.Append(text);
                                if (errorBuffer.Length > 8000) errorBuffer.Remove(0, errorBuffer.Length - 8000);
                                if (logJob == null) continue;
                                pending.Append(text);
                                if (pending.Length > 64 * 1024) pending.Remove(0, pending.Length - 8192);
                                var cut = pending.ToString().LastIndexOfAny(new[] { '\r', '\n' });
                                if (cut >= 0)
                                {
                                    logJob.Push(pending.ToString(0, cut));
                                    pending.Remove(0, cut + 1);
                                }
                            }
                        }
                        catch
                        {
                            // Process closed mid-read; the exit code below decides the outcome.
                        }
                        if (logJob != null && pending.Length > 0) logJob.Push(pending.ToString());
                    });

                    using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
                    // 客户端断开（取消 / 超时 / 关窗口）时必须结束 ffmpeg，否则会留下孤儿进程继续占用 CPU 与磁盘
                    using var abortReg = context.RequestAborted.Register(() =>
                    {
                        try { if (!process.HasExited) process.Kill(entireProcessTree: true); } catch { }
                    });
                    // 伪 Hi-Res（>48k）与伪杜比（6 声道）都会显著增加编码量，按时长与音频负载分级超时
                    var audioLoadFactor = (sampleRate > 48000 ? 2.0 : 1.0) * (audioChannels == 6 ? 2.0 : 1.0);
                    var timeoutMinutes = Math.Min(180, (30 / playbackRate) * audioLoadFactor);
                    timeoutCts.CancelAfter(TimeSpan.FromMinutes(timeoutMinutes));
                    try
                    {
                        await process.WaitForExitAsync(timeoutCts.Token);
                    }
                    catch
                    {
                        try { process.Kill(entireProcessTree: true); } catch { }
                        throw;
                    }

                    await readTask;
                    return (process.ExitCode, errorBuffer.ToString(), null);
                }
                finally
                {
                    if (logId.Length > 0) _convertProcs.TryRemove(logId, out _);
                    process.Dispose();
                }
            }

            var fallback = EncoderKind(encoder) == "software" ? null : ResolveEncoder(codec, "software");
            var attempts = fallback != null && fallback != encoder
                ? new[] { encoder, fallback }
                : new[] { encoder };
            var code = -1;
            var errorText = string.Empty;
            string? startError = null;
            for (var attempt = 0; attempt < attempts.Length; attempt++)
            {
                if (logJob?.Cancelled == true) break;
                var current = attempts[attempt];
                if (attempt > 0) logJob?.Push($"硬件编码失败，回退软件编码 {current}");
                    logJob?.Push($"[ffmpeg] 尝试编码器 {current} · {container}/{audioCodec} {sampleRate}Hz {audioChannels}ch");
                var result = await RunAttemptAsync(current);
                code = result.Code;
                errorText = result.ErrorText;
                startError = result.StartError;
                if (startError != null) break;
                if (logJob != null) { logJob.Done = true; logJob.Error = code == 0 ? null : $"FFmpeg exit {code}"; }
                if (code == 0)
                {
                    if (attempt > 0) logJob?.Push($"已回退到 {current} 完成编码");
                    break;
                }
                if (logJob?.Cancelled == true) break;
                if (attempt + 1 < attempts.Length) logJob?.Push($"{current} 失败（exit {code}），尝试软件编码…");
            }

            if (logJob?.Cancelled == true)
            {
                logJob.Done = true;
                logJob.Error = "已取消";
                TryDeleteDirectory(jobDir);
                return Results.Json(new { error = "已取消" }, statusCode: 499);
            }
            if (startError != null)
            {
                if (logJob != null) { logJob.Done = true; logJob.Error = startError; }
                TryDeleteDirectory(jobDir);
                return Results.Json(new { error = startError },
                    statusCode: StatusCodes.Status500InternalServerError);
            }
            if (logJob != null)
            {
                logJob.Done = true;
                logJob.Error = code == 0 ? null : $"FFmpeg exit {code}";
                if (code == 0) logJob.Push("封装完成");
            }
            if (code != 0 || !File.Exists(outputPath))
            {
                AppPaths.Log("FFmpeg failed: " + errorText);
                TryDeleteDirectory(jobDir);
                return Results.Json(new { error = "FFmpeg 转码失败。" + Shorten(errorText, 800) },
                    statusCode: StatusCodes.Status500InternalServerError);
            }

            var outputInfo = new FileInfo(outputPath);
            AppPaths.Log($"{container.ToUpperInvariant()} ready: {outputName}.{container} ({outputInfo.Length} bytes, {codec})");
            // Keep the file briefly: Results.File streams it after this handler
            // returns, and deleting the job directory immediately can truncate
            // the response in some clients.
            _ = Task.Run(async () =>
            {
                try { await Task.Delay(TimeSpan.FromMinutes(5)); }
                finally { TryDeleteDirectory(jobDir); }
            });

            var downloadName = $"{outputName}.{container}";
            return Results.File(outputPath, ContainerTypes[container], downloadName);
        }
        catch (OperationCanceledException)
        {
            if (logJob != null) { logJob.Done = true; logJob.Error = "转码已取消"; }
            TryDeleteDirectory(jobDir);
            return Results.StatusCode(499);
        }
        catch (Exception ex)
        {
            if (logJob != null && !logJob.Cancelled)
            {
                logJob.Done = true;
                logJob.Error = ex.Message;
                logJob.Push("error: " + ex.Message);
            }
            AppPaths.Log("Convert error: " + ex);
            TryDeleteDirectory(jobDir);
            return Results.Json(new { error = "转码服务异常：" + ex.Message },
                statusCode: StatusCodes.Status500InternalServerError);
        }
        finally
        {
            if (originalAudio != null)
            {
                try { if (File.Exists(originalAudio)) File.Delete(originalAudio); } catch { }
            }
        }
    }

    private void PruneAudioSources()
    {
        var cutoff = DateTime.UtcNow.AddMinutes(-30);
        foreach (var pair in _audioSources)
        {
            if (pair.Value.At > cutoff) continue;
            if (!_audioSources.TryRemove(pair.Key, out var entry)) continue;
            try { if (File.Exists(entry.Path)) File.Delete(entry.Path); } catch { }
        }
    }

    private void PruneConvertJobs()
    {
        var cutoff = DateTime.UtcNow.AddMinutes(-10);
        foreach (var pair in _convertJobs)
        {
            if (pair.Value.UpdatedAt < cutoff) _convertJobs.TryRemove(pair.Key, out _);
        }
    }

    private async Task ExtractWebAssetsAsync()
    {
        Directory.CreateDirectory(_webRoot);
        var assembly = Assembly.GetExecutingAssembly();
        foreach (var resourceName in assembly.GetManifestResourceNames())
        {
            if (!resourceName.StartsWith("web/", StringComparison.Ordinal)) continue;
            var relative = resourceName["web/".Length..].Replace('/', Path.DirectorySeparatorChar);
            var destination = Path.Combine(_webRoot, relative);
            Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
            await using var source = assembly.GetManifestResourceStream(resourceName);
            if (source == null) continue;
            try
            {
                if (File.Exists(destination)) File.SetAttributes(destination, FileAttributes.Normal);
                await using var target = new FileStream(destination, FileMode.Create, FileAccess.Write, FileShare.Read);
                await source.CopyToAsync(target);
            }
            catch (Exception ex) when ((ex is IOException || ex is UnauthorizedAccessException) && File.Exists(destination))
            {
                // A previous WebView2 process may still be serving the old file.
                // Keep the existing asset and continue starting the app.
                AppPaths.Log($"Web asset update skipped ({relative}): {ex.Message}");
            }
        }

        // Portable ZIP assets override the embedded copies. This keeps the
        // distribution editable without requiring a rebuild of the EXE.
        var externalAssets = Path.Combine(AppContext.BaseDirectory, "assets");
        if (Directory.Exists(externalAssets))
        {
            var targetAssets = Path.Combine(_webRoot, "assets");
            Directory.CreateDirectory(targetAssets);
            foreach (var file in Directory.EnumerateFiles(externalAssets, "*", SearchOption.AllDirectories))
            {
                var relative = Path.GetRelativePath(externalAssets, file);
                var destination = Path.Combine(targetAssets, relative);
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
                    if (File.Exists(destination)) File.SetAttributes(destination, FileAttributes.Normal);
                    File.Copy(file, destination, true);
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    AppPaths.Log($"External asset update skipped ({relative}): {ex.Message}");
                }
            }
        }
    }

    private static int FindFreePort()
    {
        // A stable loopback origin keeps localStorage (layout, accent,
        // settings) persistent between desktop-app launches.
        for (var port = 17321; port <= 17325; port++)
        {
            if (IsPortFree(port)) return port;
        }

        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            return ((IPEndPoint)listener.LocalEndpoint).Port;
        }
        finally
        {
            listener.Stop();
        }
    }

    private static bool IsPortFree(int port)
    {
        var listener = new TcpListener(IPAddress.Loopback, port);
        try
        {
            listener.Start();
            return true;
        }
        catch
        {
            return false;
        }
        finally
        {
            try { listener.Stop(); } catch { }
        }
    }

    private void DetectFfmpeg()
    {
        var candidates = new List<string>();
        var baseDir = AppContext.BaseDirectory;
        candidates.Add(Path.Combine(baseDir, "ffmpeg.exe"));
        candidates.Add(Path.Combine(baseDir, "resources", "ffmpeg.exe"));

        var path = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
        foreach (var dir in path.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        {
            try
            {
                candidates.Add(Path.Combine(dir.Trim(), "ffmpeg.exe"));
                candidates.Add(Path.Combine(dir.Trim(), "ffmpeg"));
            }
            catch
            {
                // Ignore malformed PATH entries.
            }
        }

        foreach (var candidate in candidates.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            if (!File.Exists(candidate)) continue;
            FfmpegPath = candidate;
            break;
        }

        if (FfmpegPath == null) return;

        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = FfmpegPath,
                Arguments = "-version",
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                WindowStyle = ProcessWindowStyle.Hidden,
            };
            using var process = Process.Start(psi);
            if (process == null) return;
            var firstLine = process.StandardOutput.ReadLine() ?? string.Empty;
            if (!process.WaitForExit(4000))
            {
                try { process.Kill(); } catch { }
                return;
            }
            FfmpegVersion = firstLine.Replace("ffmpeg version ", string.Empty, StringComparison.OrdinalIgnoreCase)
                .Trim();
            if (process.ExitCode != 0)
            {
                FfmpegPath = null;
                FfmpegVersion = string.Empty;
            }
        }
        catch
        {
            FfmpegPath = null;
            FfmpegVersion = string.Empty;
        }

        if (FfmpegPath != null)
        {
            DetectEncoders();
            DetectHwVendors();
        }
    }

    private void DetectHwVendors()
    {
        _hwVendors.Clear();
        if (FfmpegPath == null) return;
        foreach (var pair in HwEncoders)
        {
            if (!pair.Value.TryGetValue("h264", out var name)) continue;
            if (_encoders.Count > 0 && !_encoders.Contains(name)) continue;
            if (ProbeEncoder(name)) _hwVendors.Add(pair.Key);
        }
    }

    private bool ProbeEncoder(string name)
    {
        // A full FFmpeg build lists every encoder it was compiled with, including
        // GPUs that are not installed. Encode two tiny frames to check for real.
        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = FfmpegPath,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                WindowStyle = ProcessWindowStyle.Hidden,
            };
            foreach (var arg in new[]
            {
                "-hide_banner", "-loglevel", "error", "-nostdin",
                "-f", "lavfi", "-i", "nullsrc=s=320x240:d=0.1",
                "-frames:v", "2", "-pix_fmt", "yuv420p", "-c:v", name, "-f", "null", "-",
            })
            {
                psi.ArgumentList.Add(arg);
            }
            using var process = Process.Start(psi);
            if (process == null) return false;
            process.StandardOutput.ReadToEnd();
            process.StandardError.ReadToEnd();
            if (!process.WaitForExit(6000))
            {
                try { process.Kill(entireProcessTree: true); } catch { }
                return false;
            }
            return process.ExitCode == 0;
        }
        catch
        {
            return false;
        }
    }

    private void DetectEncoders()
    {
        _encoders.Clear();
        if (FfmpegPath == null) return;
        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = FfmpegPath,
                Arguments = "-hide_banner -encoders",
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                WindowStyle = ProcessWindowStyle.Hidden,
            };
            using var process = Process.Start(psi);
            if (process == null) return;
            var text = process.StandardOutput.ReadToEnd();
            if (!process.WaitForExit(5000))
            {
                try { process.Kill(); } catch { }
                return;
            }
            foreach (var line in text.Split('\n'))
            {
                var match = Regex.Match(line.TrimEnd('\r'), @"^\s*[VAS][A-Z.]{5}\s+(\S+)");
                if (match.Success && Regex.IsMatch(match.Groups[1].Value, @"^[A-Za-z0-9_.-]{2,}$"))
                {
                    _encoders.Add(match.Groups[1].Value);
                }
            }
        }
        catch
        {
            _encoders.Clear();
        }
    }

    private List<string> AvailableVideoCodecs()
    {
        var codecs = new List<string>();
        if (_encoders.Contains("libx264") || _encoders.Contains("h264_nvenc") || _encoders.Contains("h264_amf") || _encoders.Contains("h264_qsv")) codecs.Add("h264");
        if (_encoders.Contains("libx265") || _encoders.Contains("hevc_nvenc") || _encoders.Contains("hevc_amf") || _encoders.Contains("hevc_qsv")) codecs.Add("h265");
        if (_encoders.Contains("libvpx-vp9")) codecs.Add("vp9");
        if (_encoders.Contains("libvpx")) codecs.Add("vp8");
        if (_encoders.Contains("libsvtav1") || _encoders.Contains("libaom-av1")
            || _encoders.Contains("av1_nvenc") || _encoders.Contains("av1_amf") || _encoders.Contains("av1_qsv")) codecs.Add("av1");
        return codecs;
    }

    private List<string> AvailableAudioCodecs()
    {
        var codecs = new List<string>();
        if (_encoders.Contains("aac")) codecs.Add("aac");
        if (_encoders.Contains("libopus") || _encoders.Contains("opus")) codecs.Add("opus");
        return codecs;
    }

    private static string EncoderKind(string name)
    {
        if (name.EndsWith("_nvenc", StringComparison.OrdinalIgnoreCase)) return "nvidia";
        if (name.EndsWith("_amf", StringComparison.OrdinalIgnoreCase)) return "amd";
        if (name.EndsWith("_qsv", StringComparison.OrdinalIgnoreCase)) return "intel";
        return "software";
    }

    private bool EncoderAvailable(string name)
    {
        return _encoders.Count == 0 || _encoders.Contains(name);
    }

    private string? ResolveEncoder(string codec, string vendor)
    {
        if (vendor != "software" && (vendor != "auto" || _encoders.Count > 0))
        {
            var order = vendor == "auto"
                ? new[] { "nvidia", "amd", "intel" }.Where(v => _hwVendors.Contains(v))
                : new[] { vendor };
            foreach (var candidate in order)
            {
                if (!HwEncoders.TryGetValue(candidate, out var map)) continue;
                if (!map.TryGetValue(codec, out var name)) continue;
                if (EncoderAvailable(name)) return name;
            }
        }
        if (codec == "av1")
        {
            if (EncoderAvailable("libsvtav1")) return "libsvtav1";
            if (EncoderAvailable("libaom-av1")) return "libaom-av1";
            return _encoders.Count == 0 ? "libsvtav1" : null;
        }
        if (!SoftwareEncoders.TryGetValue(codec, out var software)) return null;
        return EncoderAvailable(software) ? software : null;
    }

    private string[] VideoEncoderArgs(string name, string preset, int crf)
    {
        var kind = EncoderKind(name);
        if (kind == "nvidia")
        {
            return new[] { "-c:v", name, "-preset", $"p{NvencPreset.GetValueOrDefault(preset, 5)}", "-rc", "vbr", "-cq", crf.ToString(), "-b:v", "0" };
        }
        if (kind == "amd")
        {
            return new[] { "-c:v", name, "-quality", AmfQuality.GetValueOrDefault(preset, "balanced"), "-rc", "cqp", "-qp_i", crf.ToString(), "-qp_p", crf.ToString(), "-qp_b", crf.ToString() };
        }
        if (kind == "intel")
        {
            return new[] { "-c:v", name, "-preset", QsvPreset.GetValueOrDefault(preset, "medium"), "-global_quality", crf.ToString() };
        }
        return name switch
        {
            "libx264" or "libx265" => new[] { "-c:v", name, "-preset", preset, "-crf", crf.ToString() },
            "libsvtav1" => new[] { "-c:v", "libsvtav1", "-preset", SvtPreset.GetValueOrDefault(preset, 6).ToString(), "-crf", crf.ToString() },
            "libaom-av1" => new[] { "-c:v", "libaom-av1", "-cpu-used", "6", "-row-mt", "1", "-crf", crf.ToString(), "-b:v", "0" },
            _ => new[] { "-c:v", name, "-crf", crf.ToString(), "-b:v", "0", "-cpu-used", VpxSpeed.GetValueOrDefault(preset, 4).ToString(), "-row-mt", "1" },
        };
    }

    private static bool NeedsHvc1Tag(string name)
    {
        return name.StartsWith("hevc_", StringComparison.OrdinalIgnoreCase) ||
               string.Equals(name, "libx265", StringComparison.OrdinalIgnoreCase);
    }

    private static string OneOf(string? value, IEnumerable<string> allowed, string fallback)
    {
        return !string.IsNullOrWhiteSpace(value) && allowed.Contains(value) ? value : fallback;
    }

    private void CleanupOldJobs()
    {
        try
        {
            if (!Directory.Exists(_tempRoot)) return;
            foreach (var dir in Directory.GetDirectories(_tempRoot))
            {
                try
                {
                    if (Directory.GetLastWriteTimeUtc(dir) < DateTime.UtcNow.AddDays(-1))
                    {
                        Directory.Delete(dir, true);
                    }
                }
                catch { }
            }
        }
        catch { }
    }

    private static string SanitizeFileName(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "neon-scope";
        string decoded;
        try { decoded = Uri.UnescapeDataString(value); }
        catch { decoded = value; }

        foreach (var c in Path.GetInvalidFileNameChars())
        {
            decoded = decoded.Replace(c, '-');
        }
        decoded = Regex.Replace(decoded, @"\s+", "-");
        decoded = decoded.Trim('-', '.', ' ');
        if (decoded.Length == 0) return "neon-scope";
        return decoded.Length > 80 ? decoded[..80] : decoded;
    }

    private static string Shorten(string? text, int max)
    {
        if (string.IsNullOrWhiteSpace(text)) return string.Empty;
        return text.Length <= max ? text : text[^max..];
    }

    private sealed class NetProxyRequest
    {
        public string? Url { get; set; }
        public string? Method { get; set; }
        public Dictionary<string, string>? Headers { get; set; }
        public string? Body { get; set; }
        public int? TimeoutMs { get; set; }
        public bool? Binary { get; set; }
    }

    private async Task<IResult> HandleNetProxyAsync(HttpContext context)
    {
        NetProxyRequest? payload;
        try
        {
            payload = await context.Request.ReadFromJsonAsync<NetProxyRequest>(context.RequestAborted);
        }
        catch
        {
            return Results.Json(new { error = "请求体必须是 JSON" }, statusCode: 400);
        }
        if (payload == null || string.IsNullOrWhiteSpace(payload.Url))
            return Results.Json(new { error = "缺少 url" }, statusCode: 400);

        var method = (payload.Method ?? "GET").ToUpperInvariant();
        if (method is not ("GET" or "HEAD" or "POST" or "PUT" or "PATCH" or "DELETE"))
            return Results.Json(new { error = "不支持的请求方法" }, statusCode: 400);
        var timeoutMs = Math.Clamp(payload.TimeoutMs ?? 15000, 1000, 60000);

        using var cts = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
        cts.CancelAfter(timeoutMs);
        try
        {
            var target = await AssertPublicUrlAsync(payload.Url, cts.Token);
            HttpResponseMessage? response = null;
            for (var hop = 0; hop <= 3; hop += 1)
            {
                using var request = new HttpRequestMessage(new HttpMethod(method), target);
                if (!method.Equals("GET", StringComparison.OrdinalIgnoreCase) &&
                    !method.Equals("HEAD", StringComparison.OrdinalIgnoreCase) &&
                    payload.Body != null)
                {
                    request.Content = new StringContent(payload.Body);
                }
                if (payload.Headers != null)
                {
                    foreach (var pair in payload.Headers)
                    {
                        if (string.IsNullOrWhiteSpace(pair.Key) || NetProxyHopHeaders.Contains(pair.Key)) continue;
                        if (!request.Headers.TryAddWithoutValidation(pair.Key, pair.Value))
                            request.Content?.Headers.TryAddWithoutValidation(pair.Key, pair.Value);
                    }
                }

                response = await NetProxyClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cts.Token);
                var status = (int)response.StatusCode;
                var isRedirect = status is 301 or 302 or 303 or 307 or 308;
                if (!isRedirect) break;
                var location = response.Headers.Location;
                if (location == null || method is not ("GET" or "HEAD")) break;
                target = await AssertPublicUrlAsync(new Uri(target, location).AbsoluteUri, cts.Token);
                response.Dispose();
                response = null;
            }
            if (response == null) throw new InvalidOperationException("重定向次数过多");

            var length = response.Content.Headers.ContentLength ?? 0;
            if (length > NetProxyMaxResponse) throw new InvalidOperationException("响应过大");
            byte[] buffer;
            await using (var stream = await response.Content.ReadAsStreamAsync(cts.Token))
            {
                using var ms = new MemoryStream();
                var chunk = new byte[81920];
                int read;
                while ((read = await stream.ReadAsync(chunk, cts.Token)) > 0)
                {
                    if (ms.Length + read > NetProxyMaxResponse) throw new InvalidOperationException("响应过大");
                    ms.Write(chunk, 0, read);
                }
                buffer = ms.ToArray();
            }

            var contentType = response.Content.Headers.ContentType?.ToString() ?? string.Empty;
            var isText = Regex.IsMatch(contentType,
                "^(text/|application/(json|xml|javascript|x-www-form-urlencoded)|image/svg)",
                RegexOptions.IgnoreCase);
            var headers = new Dictionary<string, string>();
            foreach (var name in new[] { "Content-Type", "Cache-Control", "ETag", "Last-Modified" })
            {
                if (response.Content.Headers.TryGetValues(name, out var values))
                    headers[name.ToLowerInvariant()] = string.Join(", ", values);
                else if (response.Headers.TryGetValues(name, out var rawValues))
                    headers[name.ToLowerInvariant()] = string.Join(", ", rawValues);
            }

            var statusText = response.ReasonPhrase ?? string.Empty;
            var wantsBase64 = payload.Binary == true || !isText;
            var payloadJson = wantsBase64
                ? (object)new { status = (int)response.StatusCode, statusText, headers, base64 = Convert.ToBase64String(buffer) }
                : new { status = (int)response.StatusCode, statusText, headers, text = Encoding.UTF8.GetString(buffer) };
            return Results.Json(payloadJson);
        }
        catch (Exception ex)
        {
            return Results.Json(new { error = "代理请求失败：" + ex.Message }, statusCode: 502);
        }
    }

    private static async Task<Uri> AssertPublicUrlAsync(string raw, CancellationToken token)
    {
        if (!Uri.TryCreate(raw, UriKind.Absolute, out var uri))
            throw new InvalidOperationException("URL 无效");
        if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
            throw new InvalidOperationException("只允许 http(s) URL");
        var host = uri.Host.Trim('[', ']').ToLowerInvariant();
        if (host is "localhost" || host.EndsWith(".localhost") || host.EndsWith(".local") || host.EndsWith(".internal"))
            throw new InvalidOperationException("不允许访问本机或内网地址");
        if (IPAddress.TryParse(host, out var direct))
        {
            if (IsPrivateAddress(direct)) throw new InvalidOperationException("不允许访问内网地址");
            return uri;
        }
        var addresses = await Dns.GetHostAddressesAsync(host, token);
        if (addresses.Length == 0) throw new InvalidOperationException("域名解析失败");
        if (addresses.Any(IsPrivateAddress)) throw new InvalidOperationException("不允许访问内网地址");
        return uri;
    }

    private static bool IsPrivateAddress(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        if (IPAddress.IsLoopback(address)) return true;
        if (address.AddressFamily == AddressFamily.InterNetworkV6)
        {
            if (address.IsIPv6LinkLocal || address.IsIPv6SiteLocal) return true;
            var bytes = address.GetAddressBytes();
            if ((bytes[0] & 0xFE) == 0xFC) return true;
            return false;
        }
        var v4 = address.GetAddressBytes();
        if (v4[0] == 0 || v4[0] == 10 || v4[0] == 127) return true;
        if (v4[0] == 169 && v4[1] == 254) return true;
        if (v4[0] == 172 && v4[1] >= 16 && v4[1] <= 31) return true;
        if (v4[0] == 192 && v4[1] == 168) return true;
        if (v4[0] == 100 && v4[1] >= 64 && v4[1] <= 127) return true;
        return false;
    }

    private static void TryDeleteDirectory(string path)
    {
        try
        {
            if (Directory.Exists(path)) Directory.Delete(path, true);
        }
        catch { }
    }

    private static long FreeSpaceBytes(string target)
    {
        try
        {
            var root = Path.GetPathRoot(Path.GetFullPath(target));
            if (string.IsNullOrEmpty(root)) return -1;
            return new DriveInfo(root).AvailableFreeSpace;
        }
        catch
        {
            return -1;
        }
    }

    public async ValueTask DisposeAsync()
    {
        if (_app == null) return;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(2));
            await _app.StopAsync(cts.Token);
        }
        catch { }
        try
        {
            await _app.DisposeAsync();
        }
        catch { }
        _app = null;
    }
}
