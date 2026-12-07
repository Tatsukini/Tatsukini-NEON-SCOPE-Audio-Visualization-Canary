# NEON//SCOPE 模块化与统一配色接口（技术方案）

> 状态：设计稿，未实施
> 适用范围：界面层（CSS / DOM）与渲染层共享的色彩与结构约定
> 相关文件：`styles.css`、`js/app.js`、`js/visualizer.js`、`js/core.js`

---

## 1. 现状与问题

配色问题反复出现，不是某一处写错，而是**没有唯一出口**：

| 现象 | 根因 |
| --- | --- |
| 设置里选了四色，界面不跟 | 浅色模式把 `--bg/--panel/--text` 覆盖成另一套派生色 |
| 边框仍是洋红 | 组件用 `--accent`（图表色）当边框色 |
| 深色下小字/滑块看不见 | 组件各自写死颜色，没走对比度保护 |
| 改一处漏一处 | 颜色散落在 3000+ 行 CSS 与几十处内联样式 |

结论：**组件不应该拥有颜色决策权**。组件只读「语义 token」，颜色由一层统一接口计算。

---

## 2. 目标：三层颜色模型

```
用户输入（四色）
   │
   ▼
① 基础调色板  Palette          原始色 + 亮度/对比度推导
   │
   ▼
② 语义 Token   Token            组件只认这些名字
   │
   ▼
③ 组件         Components       只写 token，不写颜色值
```

### 2.1 基础调色板（输入）

用户可编辑的四色 + 两个派生输入：

| 字段 | 含义 | 约束 |
| --- | --- | --- |
| `bg` | 画布底色 | 任意 hex |
| `window` | 面板/窗口底色 | 任意 hex |
| `text` | 正文色 | 任意 hex，低于对比度时自动修正 |
| `chart` | 图表/模块色 | 任意 hex，可跟随前三项之一 |

### 2.2 语义 Token（唯一对外接口）

组件只允许使用下表中的名字，**不允许出现 hex、rgb、hsl 字面量**。

| Token | 用途 | 推导规则 |
| --- | --- | --- |
| `--surface-0` | 最底层背景 | `bg` |
| `--surface-1` | 面板 | `window` |
| `--surface-2` | 卡片 / 输入框 | `mix(window, bg, 0.18)` |
| `--surface-3` | 悬浮 / 激活 | `mix(window, bg, 0.32)` |
| `--border-subtle` | 普通分割线 | `text @ 12%` |
| `--border-strong` | 明确边框 | `text @ 22%` |
| `--text-primary` | 正文 | `text`（对比度 < 4.5 时自动修正） |
| `--text-secondary` | 说明文字 | 推导至对比度 ≥ 5.0 |
| `--text-tertiary` | 角标 / 辅助 | 推导至对比度 ≥ 3.4 |
| `--action-bg` | 按钮底色 | `text @ 6%` |
| `--action-bg-hover` | 按钮悬停 | `text @ 12%` |
| `--accent` | 强调（图表色） | `chart` |
| `--accent-contrast` | 强调上的文字 | 依 `accent` 亮度取黑/白 |
| `--focus-ring` | 焦点环 | `accent @ 60%` |

### 2.3 深浅色适配

不新增「主题色」，而是**自动判定**：

- `mode = luminance(window) > 0.5 ? 'light' : 'dark'`
- 用户手动指定 `dark` / `light` 时以手动为准
- `mode` 只影响两类推导：对比度修正方向、阴影强度；不改变输入色

### 2.4 形状与颜色解耦

`shape`（Default / Paper）只允许改：圆角、描边宽度、阴影、间距。
**禁止** `shape` 影响任何颜色 token。

---

## 3. 接口设计

### 3.1 运行时 API（`js/theme.js`，新增）

```js
import { createTheme } from './theme.js';

const theme = createTheme({ root: document.documentElement });

theme.apply({
  bg: '#0e1410',
  window: '#16211a',
  text: '#e9f5ec',
  chart: '#c7f5b2',
  mode: 'auto',    // 'auto' | 'dark' | 'light'
  shape: 'paper',  // 'default' | 'paper'
});

theme.token('--text-secondary');   // 读取计算后的值
theme.onChange((tokens) => {});    // 插件可监听
```

约束：

- `apply()` 是唯一入口，重复调用幂等
- 所有推导在该函数内完成，不在别处补丁
- 抛错不回滚（非法色值退化为上次有效值）

### 3.2 插件侧

插件**不得**直接读写 CSS 变量，只通过：

```js
context.theme.tokens()      // 只读快照
context.theme.onChange(fn)  // 主题变化通知
```

这样宿主改配色实现时，插件无需改动。

---

## 4. 模块划分

| 模块 | 职责 | 边界 |
| --- | --- | --- |
| `theme` | 调色板 → token → CSS 变量 | 不认识任何组件 |
| `ui/chrome` | 顶栏、面板、检查器、设置页 | 只读 token |
| `ui/stage` | 画布容器、选择框、手柄 | 只读 token |
| `render` | Canvas 绘制、模块、特效 | 读 palette 对象，不读 DOM |
| `exporter` | 录制、转码、HDR | 不感知配色 |
| `plugin-host` | 加载、依赖、钩子 | 向插件暴露 `theme` 只读面 |

### 4.1 CSS 组织

```
styles/
  tokens.css      # 变量声明（唯一的颜色字面量出现地）
  base.css        # 重置、排版
  chrome.css      # 顶栏 / 面板 / 检查器
  stage.css       # 画布与手柄
  components.css  # 按钮 / 输入 / 滑块 / 列表
  shapes.css      # Default / Paper 形状差异
```

迁移期允许并行存在，最终 `styles.css` 只做 `@import`。

---

## 5. 迁移步骤

### 阶段 0：冻结新增（立即）
- 新代码禁止写颜色字面量
- 新组件只允许用 token 名

### 阶段 1：抽出变量层（1 次提交）
- 新建 `styles/tokens.css`，把现有最终层的四色规则迁入
- `js/app.js` 中 `_applyThemePalette` 改为调用 `theme.apply()`
- 验收：界面外观与当前版本逐像素一致

### 阶段 2：清理组件颜色（分批）
- 按模块逐个把 `#hex` / `rgba()` 替换为 token
- 每批一个提交，附截图对照
- 验收：`grep` 在 `chrome.css` / `components.css` 中无颜色字面量

### 阶段 3：形状层独立
- 把 Paper/Default 的差异全部收敛到 `shapes.css`
- 验收：切换形状不改变任何颜色 token

### 阶段 4：插件接口
- 暴露 `context.theme`
- `PLUGIN_SPEC.md` 同步更新

---

## 6. 验收清单

- [ ] 改动四色后，全局无残留旧色（含边框、滑块、按钮、角标）
- [ ] 深色 / 浅色自动切换，正文对比度 ≥ 4.5:1，次级 ≥ 5:1
- [ ] Paper 与 Default 切换只影响形状
- [ ] 组件代码中无颜色字面量
- [ ] 插件只通过 token 读取颜色
- [ ] 导出画面不受界面配色影响

---

## 7. 风险与取舍

| 风险 | 处理 |
| --- | --- |
| 大规模替换 CSS 导致视觉回归 | 每阶段单独提交 + 截图对照，可逐批回滚 |
| 强制 token 削弱设计表现力 | 允许 `accent` 系用于数据可视化，骨架禁用 |
| 派生色在极端输入下失效 | 对比度修正兜底；非法输入退化为上次有效值 |
| 拆分 CSS 增加构建复杂度 | 迁移期用 `@import`，不做打包 |

**明确不做**：不引入第三方 CSS 框架、不做运行时主题编辑器（设置页已覆盖）、不为每个组件保留独立主题。

---

## 8. 与版本的关系

- 本文档对应的实施版本：`V0.1.4_Alpha_Canary_1207_5` 起分阶段推进
- 每次阶段完成后更新本文档的「状态」与「验收」小节
- build 号命名规则：`MMDD_n`，**每次命名前先取当天日期**
