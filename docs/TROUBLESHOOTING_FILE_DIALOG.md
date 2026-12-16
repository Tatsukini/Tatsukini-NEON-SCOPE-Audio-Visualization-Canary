# NEON//SCOPE · 导入类按钮的文件选择问题

日期：2026-12-16
相关版本：1215_04、1215_06、1215_07、1215_15

## 现象

在原生（WebView2）窗口里，点击导入类按钮没有反应，但把文件拖进窗口可以正常导入。
受影响的功能先后包括：背景图片、封面图片、「导入存档」、以及同样用隐藏 `<input type="file">`
触发选择器的音频 / MIDI / 布局 / 动画脚本 / 插件包 / 插件文件夹 / 图片选项。

## 原因

页面里用隐藏的 `<input type="file">` + JS `.click()` 打开系统文件选择器，这套写法在浏览器
标签页里正常，但在本应用的 WebView2 宿主窗口（尤其是独立设置窗口）里不可靠。宿主也没有
拦截或转发这个文件选择请求，所以表现为「点了没反应」。

## 现在的约定

**不要再直接用 `input.click()` 作为导入入口。** 统一走宿主文件选择器：

1. 页面调用 `app._openFilePicker(input, kind, opts)`（`js/app.js`）
2. 原生模式下发送 `{ action: 'choose-file', requestId, kind, multiple, directory }`
3. `native/NativeFilePicker.cs` 按 `kind` 弹系统对话（`OpenFileDialog` / `FolderBrowserDialog`），
   并把选中的文件登记到 `LocalFileGrants`
4. 宿主回 `local-files-picked`，页面通过 `GET /api/local-file?path=…` 读取字节，构造 `File`，
   用 `DataTransfer` 填进原 `<input>` 并派发 `change`，复用各功能已有的处理逻辑

`kind` 取值：`audio`、`midi`、`animation`、`addonpack`、`layout`、`image`、`plugin-folder`。
非原生模式（浏览器直开）仍回退到原来的 `input.click()`。

`/api/local-file` 只允许读取宿主选择框里明确选过的文件（`LocalFileGrants` 授权），
旧的 `.neon / .zip / .json` 存档路径保持兼容。

## 新增导入入口时

- 页面侧：调用 `_openFilePicker`，不要写 `xxxFile.click()`
- 宿主侧：如需要新过滤器，在 `NativeFilePicker.Spec()` 里加一个 `kind`
- 测试：至少验证「点击 → 弹系统选择框 → 选中后文件真正进入对应处理逻辑」
