// Copyright (C) 2026 Tatsukini
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace NeonScope;

internal sealed class MainForm : Form
{
    private readonly ServerHost _server = new();
    private readonly CancellationTokenSource _lifetime = new();
    private WebView2? _webView;
    private Label? _splash;
    private CoreWebView2Environment? _environment;
    private SettingsForm? _settingsForm;
    private StageForm? _stageForm;
    private string _saveFolder = string.Empty;
    private string _exportFolder = string.Empty;
    private bool _closing;
    private bool _allowClose;
    private NotifyIcon? _tray;
    private bool _trayHintShown;
    private TaskCompletionSource<bool>? _autosaveFlush;
    private string _lastAutosaveError = string.Empty;
    private Panel? _content;
    private TableLayoutPanel? _shell;
    private MenuStrip? _menuStrip;
    private static readonly HttpClient UpdateClient = new() { Timeout = TimeSpan.FromMinutes(15) };
    private string _pendingUpdatePath = string.Empty;
    private bool _updateApplying;

    public MainForm()
    {
        Text = "NEON//SCOPE";
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(7, 5, 10);
        ForeColor = Color.FromArgb(255, 79, 139);
        AutoScaleMode = AutoScaleMode.Dpi;
        MinimumSize = new Size(1120, 700);
        Icon = LoadAppIcon();

        var work = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1600, 1000);
        Width = Math.Min(1600, Math.Max(1120, work.Width - 48));
        Height = Math.Min(1000, Math.Max(700, work.Height - 48));

        LoadPathSettings();
        CreateShell();
        CreateSplash();
        Shown += async (_, _) => await StartAsync();
        FormClosing += OnFormClosing;
        HandleCreated += OnHandleCreated;
    }

    private void CreateShell()
    {
        _shell = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 1,
            RowCount = 2,
            BackColor = Color.FromArgb(7, 5, 10),
            Margin = Padding.Empty,
            Padding = Padding.Empty,
        };
        _shell.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        _shell.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        _shell.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
        Controls.Add(_shell);

        _menuStrip = new MenuStrip
        {
            Dock = DockStyle.Fill,
            BackColor = Color.FromArgb(12, 8, 18),
            ForeColor = Color.FromArgb(226, 214, 230),
            Font = new Font("Microsoft YaHei UI", 9f, FontStyle.Regular),
            Renderer = new DarkMenuRenderer(),
            GripStyle = ToolStripGripStyle.Hidden,
            Padding = new Padding(8, 2, 0, 2),
            Margin = Padding.Empty,
            CanOverflow = false,
            AllowItemReorder = false,
            TabStop = false,
        };

        var fileMenu = new ToolStripMenuItem("文件");
        var editMenu = new ToolStripMenuItem("编辑");
        var viewMenu = new ToolStripMenuItem("视图");
        var animMenu = new ToolStripMenuItem("动画");
        var pluginMenu = new ToolStripMenuItem("插件");
        var helpMenu = new ToolStripMenuItem("帮助");
        foreach (var menu in new[] { fileMenu, editMenu, viewMenu, animMenu, pluginMenu, helpMenu })
        {
            menu.DropDown.Renderer = new DarkMenuRenderer();
            menu.Padding = new Padding(6, 2, 6, 2);
        }

        // 文件
        fileMenu.DropDownItems.AddRange(new ToolStripItem[]
        {
            CommandItem("新建存档…", "保存当前工程后新建", "new-archive"),
            CommandItem("打开存档…", "导入 .NEON 工程", "open-archive"),
            CommandItem("保存存档", "Ctrl + S", "save-archive"),
            new ToolStripSeparator(),
            CommandItem("导入音频…", "mp3 / wav / flac / ogg", "import-audio"),
            CommandItem("导入 MIDI…", "可多选，轨道合并进 3D 卷帘", "import-midi"),
            new ToolStripSeparator(),
            CommandItem("导入舞台排版…", ".NEONMDUL", "import-layout"),
            CommandItem("导出舞台排版…", ".NEONMDUL", "export-layout"),
            CommandItem("导入动画脚本…", ".json / 旧 .txt", "import-animation"),
            CommandItem("导出动画脚本…", ".json", "export-animation"),
            new ToolStripSeparator(),
            CommandItem("导出视频…", "Ctrl + Shift + E", "export-video"),
            new ToolStripSeparator(),
            SettingsItem("设置…", "files"),
            new ToolStripSeparator(),
            ExitItem(),
        });

        // 编辑
        editMenu.DropDownItems.AddRange(new ToolStripItem[]
        {
            CommandItem("编辑 / 预览模式", "E", "editing-toggle"),
            CommandItem("吸附对齐", "G", "snap-toggle"),
            new ToolStripSeparator(),
            CommandItem("撤销动画编辑", "Ctrl + Z", "animation-undo"),
            CommandItem("重做动画编辑", "Ctrl + Shift + Z", "animation-redo"),
            new ToolStripSeparator(),
            CommandItem("恢复默认面板布局", "Ctrl + Shift + R", "reset-panels"),
            CommandItem("快捷键映射表…", "F1", "shortcuts"),
        });

        // 视图
        viewMenu.DropDownItems.AddRange(new ToolStripItem[]
        {
            CommandItem("显示 / 收起时间轴", "T", "timeline-toggle"),
            CommandItem("关键帧管理总线", "K", "keyframes-open"),
            CommandItem("专注预览", "F", "focus-toggle"),
            CommandItem("循环播放", "L", "loop-toggle"),
        });

        // 动画
        animMenu.DropDownItems.AddRange(new ToolStripItem[]
        {
            CommandItem("添加动作…", "A", "add-action"),
            new ToolStripSeparator(),
            CommandItem("导入动画脚本…", ".json / 旧 .txt", "import-animation"),
            CommandItem("导出动画脚本…", ".json", "export-animation"),
        });

        // 插件
        pluginMenu.DropDownItems.AddRange(new ToolStripItem[]
        {
            SettingsItem("插件管理…", "plugins"),
            CommandItem("重新加载插件", "从本地记录重新激活", "plugins-refresh"),
        });

        // 帮助
        var contactMenu = new ToolStripMenuItem("联系方式");
        contactMenu.DropDown.Renderer = new DarkMenuRenderer();
        contactMenu.DropDownItems.AddRange(new ToolStripItem[]
        {
            UrlItem("爱发电 · afdian.com", "https://afdian.com/a/tatsukini2333"),
            UrlItem("Bilibili · 个人空间", "https://space.bilibili.com/3546631108561311"),
            UrlItem("GitHub Issues · 反馈问题", "https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization/issues"),
            UrlItem("项目仓库 · Canary", "https://github.com/Tatsukini/Tatsukini-NEON-SCOPE-Audio-Visualization-Canary"),
            UrlItem("邮箱 · arebilaitbrown@gmail.com", "mailto:arebilaitbrown@gmail.com"),
        });
        helpMenu.DropDownItems.AddRange(new ToolStripItem[]
        {
            CommandItem("帮助文档（Wiki）", "进阶配置与罕见故障", "open-wiki"),
            CommandItem("应用内帮助", "F2 · 常用操作与常见问题", "help"),
            CommandItem("快捷键映射表…", "F1", "shortcuts"),
            new ToolStripSeparator(),
            CommandItem("检查更新…", "按当前更新通道", "check-update"),
            new ToolStripSeparator(),
            contactMenu,
            new ToolStripSeparator(),
            SettingsItem("关于…", "about"),
        });

        _menuStrip.Items.AddRange(new ToolStripItem[] { fileMenu, editMenu, viewMenu, animMenu, pluginMenu, helpMenu });
        MainMenuStrip = _menuStrip;
        _shell.Controls.Add(_menuStrip, 0, 0);

        _content = new Panel
        {
            Dock = DockStyle.Fill,
            Margin = Padding.Empty,
            BackColor = Color.FromArgb(7, 5, 10),
        };
        _shell.Controls.Add(_content, 0, 1);
    }

    private void CreateSplash()
    {
        _splash = new Label
        {
            Dock = DockStyle.Fill,
            BackColor = Color.FromArgb(7, 5, 10),
            ForeColor = Color.FromArgb(255, 79, 139),
            TextAlign = ContentAlignment.MiddleCenter,
            Font = new Font("Segoe UI", 12f, FontStyle.Regular),
            Text = "NEON//SCOPE\r\n\r\n正在启动音频可视化引擎…",
        };
        _content!.Controls.Add(_splash);
    }

    private async Task StartAsync()
    {
        try
        {
            AppPaths.Log("Application starting.");
            _splash!.Text = "NEON//SCOPE\r\n\r\n正在启动本地渲染服务…";
            await _server.StartAsync(_lifetime.Token);

            _splash.Text = "NEON//SCOPE\r\n\r\n正在准备 WebView2 窗口…";
            _environment = await CoreWebView2Environment.CreateAsync(
                browserExecutableFolder: null,
                userDataFolder: AppPaths.WebViewData,
                options: null);

            _webView = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = Color.FromArgb(7, 5, 10),
            };
            _content!.Controls.Add(_webView);
            _webView.BringToFront();
            _splash?.BringToFront();

            await _webView.EnsureCoreWebView2Async(_environment);
            var core = _webView.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.Settings.IsSwipeNavigationEnabled = false;

            core.DownloadStarting += OnDownloadStarting;
            core.NewWindowRequested += OnNewWindowRequested;
            core.PermissionRequested += (_, args) => args.State = CoreWebView2PermissionState.Deny;
            core.ProcessFailed += OnProcessFailed;
            core.WebMessageReceived += OnWebMessageReceived;
            _webView.NavigationCompleted += OnNavigationCompleted;

            core.Navigate(_server.BaseUrl);
            Text = "NEON//SCOPE — Audio Visualizer";
            AppPaths.Log($"WebView2 navigating to {_server.BaseUrl}");
        }
        catch (WebView2RuntimeNotFoundException ex)
        {
            AppPaths.Log("WebView2 Runtime missing: " + ex.Message);
            ShowFatal("当前系统没有安装 Microsoft Edge WebView2 Runtime。\r\n\r\n" +
                      "请安装 WebView2 Runtime 后重新打开程序：\r\n" +
                      "https://developer.microsoft.com/microsoft-edge/webview2/");
        }
        catch (OperationCanceledException)
        {
            // The user closed the window while it was starting.
        }
        catch (Exception ex)
        {
            AppPaths.Log("Startup failed: " + ex);
            ShowFatal("启动失败：\r\n" + ex.Message +
                      "\r\n\r\n详细日志：\r\n" + AppPaths.LogPath);
        }
    }

    private void OnNavigationCompleted(object? sender, CoreWebView2NavigationCompletedEventArgs e)
    {
        if (e.IsSuccess)
        {
            if (_splash != null)
            {
                _content!.Controls.Remove(_splash);
                _splash.Dispose();
                _splash = null;
            }
            AppPaths.Log("WebView2 navigation completed.");
        }
        else
        {
            AppPaths.Log("Navigation failed: " + e.WebErrorStatus);
            ShowFatal("页面加载失败：" + e.WebErrorStatus +
                      "\r\n\r\n日志：\r\n" + AppPaths.LogPath);
        }
    }

    private void OnDownloadStarting(object? sender, CoreWebView2DownloadStartingEventArgs e)
    {
        try
        {
            var downloads = string.IsNullOrWhiteSpace(_exportFolder)
                ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads")
                : _exportFolder;
            Directory.CreateDirectory(downloads);

            var suggested = string.IsNullOrWhiteSpace(e.ResultFilePath)
                ? string.Empty
                : Path.GetFileName(e.ResultFilePath);
            if (string.IsNullOrWhiteSpace(suggested) && e.DownloadOperation != null &&
                Uri.TryCreate(e.DownloadOperation.Uri, UriKind.Absolute, out var downloadUri))
            {
                suggested = Path.GetFileName(Uri.UnescapeDataString(downloadUri.AbsolutePath));
            }
            if (string.IsNullOrWhiteSpace(suggested)) suggested = "neon-scope-output.webm";
            var target = MakeUniquePath(downloads, suggested);
            e.ResultFilePath = target;
            e.Handled = true;

            if (e.DownloadOperation != null)
            {
                e.DownloadOperation.StateChanged += (_, _) =>
                {
                    if (e.DownloadOperation.State == CoreWebView2DownloadState.Completed)
                    {
                        AppPaths.Log("Download complete: " + target);
                    }
                };
            }
            AppPaths.Log("Download requested: " + suggested + " -> " + target);
        }
        catch (Exception ex)
        {
            AppPaths.Log("Download setup failed: " + ex);
        }
    }

    private static string MakeUniquePath(string folder, string fileName)
    {
        var stem = Path.GetFileNameWithoutExtension(fileName);
        var ext = Path.GetExtension(fileName);
        if (string.IsNullOrWhiteSpace(stem)) stem = "neon-scope-output";
        if (string.IsNullOrWhiteSpace(ext)) ext = ".webm";

        var candidate = Path.Combine(folder, stem + ext);
        var index = 1;
        while (File.Exists(candidate))
        {
            candidate = Path.Combine(folder, $"{stem} ({index}){ext}");
            index++;
        }
        return candidate;
    }

    private void OnNewWindowRequested(object? sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        e.Handled = true;
        if (string.IsNullOrWhiteSpace(e.Uri)) return;
        try
        {
            Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true });
        }
        catch
        {
            // External navigation is a convenience, not a requirement.
        }
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            if (!doc.RootElement.TryGetProperty("action", out var actionElement)) return;
            switch (actionElement.GetString())
            {
                case "open-settings":
                    OpenSettingsWindow(doc.RootElement.TryGetProperty("tab", out var tabElement) ? tabElement.GetString() : null);
                    break;
                case "open-stage-window":
                    OpenStageWindow();
                    break;
                case "open-external":
                    if (doc.RootElement.TryGetProperty("url", out var urlElement))
                        OpenExternal(urlElement.GetString());
                    break;
                case "choose-folder":
                    ChooseFolder(doc.RootElement);
                    break;
                case "choose-image":
                    ChooseImage(doc.RootElement);
                    break;
                case "choose-archive":
                    ChooseArchive();
                    break;
                case "choose-file":
                    ChooseFiles(doc.RootElement);
                    break;
                case "open-folder":
                    OpenFolder(doc.RootElement);
                    break;
                case "paths-updated":
                    ApplyPaths(doc.RootElement);
                    break;
                case "save-archive":
                    SaveArchive(doc.RootElement);
                    break;
                case "archive-import":
                    if (doc.RootElement.TryGetProperty("archive", out var archive))
                        PostToMain($"{{\"action\":\"archive-import\",\"archive\":{archive.GetRawText()}}}");
                    break;
                case "autosave-flushed":
                    // 页面回传 ok:false 表示这次冲刷没写成，退出流程要拦下来。
                    var flushedOk = !(doc.RootElement.TryGetProperty("ok", out var okElement)
                        && okElement.ValueKind == JsonValueKind.False);
                    _autosaveFlush?.TrySetResult(flushedOk);
                    break;
                case "plugin-update-prompt":
                    ShowPluginUpdatePrompt(doc.RootElement);
                    break;
                case "plugins-changed":
                    _settingsForm?.PostJson("{\"action\":\"plugins-changed\"}");
                    break;
                case "plugin-settings-changed":
                    _settingsForm?.PostJson(e.WebMessageAsJson);
                    break;
                case "app-update-download":
                    DownloadAppUpdate(doc.RootElement);
                    break;
                case "app-update-apply":
                    ApplyAppUpdate();
                    break;
                case "app-channel-backup":
                    SaveChannelBackup(doc.RootElement);
                    break;
            }
        }
        catch (Exception ex)
        {
            AppPaths.Log("Native bridge message failed: " + ex.Message);
        }
    }

    private void ShowPluginUpdatePrompt(System.Text.Json.JsonElement element, IWin32Window? owner = null)
    {
        if (!element.TryGetProperty("updates", out var updates) || updates.ValueKind != JsonValueKind.Array) return;
        var items = new List<PluginUpdateItem>();
        foreach (var update in updates.EnumerateArray())
        {
            var id = update.TryGetProperty("id", out var idElement) ? idElement.GetString() : null;
            if (string.IsNullOrWhiteSpace(id)) continue;
            var name = update.TryGetProperty("name", out var nameElement) ? nameElement.GetString() : id;
            var current = update.TryGetProperty("currentVersion", out var currentElement) ? currentElement.GetString() : null;
            var latest = update.TryGetProperty("latestVersion", out var latestElement) ? latestElement.GetString() : null;
            var note = update.TryGetProperty("note", out var noteElement) ? noteElement.GetString() : null;
            items.Add(new PluginUpdateItem(id!, name ?? id!, current ?? "0.0.0", latest ?? "0.0.0", note ?? ""));
        }
        if (items.Count == 0) return;
        try
        {
            using var dialog = new PluginUpdateForm(items);
            if (dialog.ShowDialog(owner ?? this) != DialogResult.OK)
            {
                PostToMain("{\"action\":\"plugin-update-cancel\"}");
                return;
            }
            if (dialog.SelectedIds.Count == 0)
            {
                PostToMain("{\"action\":\"plugin-update-cancel\"}");
                return;
            }
            var ids = JsonSerializer.Serialize(dialog.SelectedIds);
            PostToMain($"{{\"action\":\"plugin-update-apply\",\"ids\":{ids}}}");
        }
        catch (Exception ex)
        {
            AppPaths.Log("Plugin update dialog failed: " + ex);
            PostToMain("{\"action\":\"plugin-update-cancel\"}");
        }
    }

    private static void OpenExternal(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return;
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return;
        if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) return;
        try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
        catch (Exception ex) { AppPaths.Log("Open external failed: " + ex.Message); }
    }

    private static void OpenFolder(System.Text.Json.JsonElement element)
    {
        var kind = element.TryGetProperty("kind", out var kindElement) ? kindElement.GetString() : "save";
        var path = element.TryGetProperty("path", out var pathElement) ? pathElement.GetString() : null;
        string? folder = null;
        if (!string.IsNullOrWhiteSpace(path))
        {
            var trimmed = path.Trim();
            if (Directory.Exists(trimmed)) folder = trimmed;
            else
            {
                try
                {
                    var current = Path.GetDirectoryName(trimmed);
                    while (!string.IsNullOrEmpty(current))
                    {
                        if (Directory.Exists(current)) { folder = current; break; }
                        current = Path.GetDirectoryName(current);
                    }
                }
                catch { /* fall through to defaults */ }
            }
        }
        folder ??= kind == "export"
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads")
            : Path.Combine(AppPaths.Root, "Saves");
        if (!Directory.Exists(folder))
        {
            try { Directory.CreateDirectory(folder); } catch { folder = AppPaths.Root; }
        }
        try
        {
            Process.Start(new ProcessStartInfo
            {
                FileName = "explorer.exe",
                UseShellExecute = true,
                ArgumentList = { folder },
            });
        }
        catch (Exception ex) { AppPaths.Log("Open folder failed: " + ex.Message); }
    }

    private void OpenSettingsWindow(string? tab = null)
    {
        try
        {
            if (_environment == null) return;
            if (_settingsForm != null && !_settingsForm.IsDisposed)
            {
                if (!_settingsForm.Visible) _settingsForm.Show();
                _settingsForm.Activate();
                _settingsForm.BringToFront();
                if (!string.IsNullOrWhiteSpace(tab)) _settingsForm.OpenTab(tab!);
                return;
            }
            var form = new SettingsForm(_environment, _server.BaseUrl, tab);
            form.SettingsChanged += OnSettingsChanged;
            form.FormClosed += (_, _) => _settingsForm = null;
            _settingsForm = form;
            form.Show();
            form.Activate();
        }
        catch (Exception ex)
        {
            AppPaths.Log("Open settings window failed: " + ex);
        }
    }

    private string PathConfigFile => Path.Combine(AppPaths.Root, "paths.json");

    private void LoadPathSettings()
    {
        try
        {
            if (!File.Exists(PathConfigFile)) return;
            using var doc = JsonDocument.Parse(File.ReadAllText(PathConfigFile));
            if (doc.RootElement.TryGetProperty("savePath", out var save)) _saveFolder = save.GetString() ?? string.Empty;
            if (doc.RootElement.TryGetProperty("exportPath", out var export)) _exportFolder = export.GetString() ?? string.Empty;
        }
        catch (Exception ex)
        {
            AppPaths.Log("Loading path settings failed: " + ex.Message);
        }
    }

    private void SavePathSettings()
    {
        try
        {
            File.WriteAllText(PathConfigFile, JsonSerializer.Serialize(new
            {
                savePath = _saveFolder,
                exportPath = _exportFolder,
            }));
        }
        catch (Exception ex)
        {
            AppPaths.Log("Saving path settings failed: " + ex.Message);
        }
    }

    private void ApplyPaths(JsonElement root)
    {
        if (root.TryGetProperty("savePath", out var save)) _saveFolder = save.GetString() ?? string.Empty;
        if (root.TryGetProperty("exportPath", out var export)) _exportFolder = export.GetString() ?? string.Empty;
        SavePathSettings();
    }

    private void ChooseImage(JsonElement root)
    {
        try
        {
            var kind = root.TryGetProperty("kind", out var kindElement) ? kindElement.GetString() : "background";
            var title = kind == "cover" ? "选择封面图片" : "选择背景图片";
            var picked = NativeImagePicker.Pick(this, title);
            if (picked is null) return;
            var json = JsonSerializer.Serialize(new
            {
                action = kind == "cover" ? "cover-image" : "background-image",
                dataUrl = picked.Value.DataUrl,
                name = picked.Value.Name,
            });
            PostToMain(json);
        }
        catch (Exception ex)
        {
            AppPaths.Log("Main image pick failed: " + ex.Message);
        }
    }
    private void ChooseFiles(JsonElement root)
    {
        try
        {
            var requestId = root.TryGetProperty("requestId", out var requestElement) ? requestElement.GetString() : "";
            var kind = root.TryGetProperty("kind", out var kindElement) ? kindElement.GetString() : "";
            var items = NativeFilePicker.Pick(root, this);
            var payload = new List<object>();
            foreach (var item in items)
            {
                payload.Add(new { path = item.Path, name = item.Name, relativePath = item.RelativePath });
            }
            PostToMain(JsonSerializer.Serialize(new
            {
                action = "local-files-picked",
                requestId,
                kind,
                items = payload,
            }));
        }
        catch (Exception ex)
        {
            AppPaths.Log("File pick failed: " + ex.Message);
        }
    }
    private void ChooseArchive()
    {
        try
        {
            using var dialog = new OpenFileDialog
            {
                Title = "导入工程存档",
                Filter = "NEON//SCOPE 存档 (*.neon;*.zip)|*.neon;*.zip|JSON 存档 (*.json)|*.json|所有文件 (*.*)|*.*",
                CheckFileExists = true,
                Multiselect = false,
            };
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            LocalFileGrants.Grant(dialog.FileName);
            var json = JsonSerializer.Serialize(new
            {
                action = "archive-import-path",
                path = dialog.FileName,
                name = Path.GetFileName(dialog.FileName),
            });
            PostToMain(json);
        }
        catch (Exception ex)
        {
            AppPaths.Log("Archive pick failed: " + ex.Message);
        }
    }
    private void ChooseFolder(JsonElement root)
    {
        var kind = root.TryGetProperty("kind", out var kindElement) ? kindElement.GetString() : "save";
        using var dialog = new FolderBrowserDialog
        {
            Description = kind == "export" ? "选择默认视频导出文件夹" : "选择默认工程存档文件夹",
            UseDescriptionForTitle = true,
            ShowNewFolderButton = true,
        };
        var current = kind == "export" ? _exportFolder : _saveFolder;
        if (!string.IsNullOrWhiteSpace(current)) dialog.SelectedPath = current;
        if (dialog.ShowDialog(this) == DialogResult.OK)
        {
            if (kind == "export") _exportFolder = dialog.SelectedPath;
            else _saveFolder = dialog.SelectedPath;
            SavePathSettings();
            var payload = JsonSerializer.Serialize(new
            {
                action = "folder-chosen",
                kind,
                path = dialog.SelectedPath,
            });
            PostToMain(payload);
            _settingsForm?.PostJson(payload);
        }
    }

    private void SaveArchive(JsonElement root)
    {
        try
        {
            var filename = root.TryGetProperty("filename", out var nameElement) ? nameElement.GetString() : null;
            var content = root.TryGetProperty("content", out var contentElement) ? contentElement.GetString() : null;
            var contentBase64 = root.TryGetProperty("contentBase64", out var base64Element) ? base64Element.GetString() : null;
            if (string.IsNullOrWhiteSpace(content) && string.IsNullOrWhiteSpace(contentBase64)) return;
            var folder = string.IsNullOrWhiteSpace(_saveFolder)
                ? Path.Combine(AppPaths.Root, "Saves")
                : _saveFolder;
            Directory.CreateDirectory(folder);
            if (string.IsNullOrWhiteSpace(filename)) filename = "neon-scope.neon";
            filename = Path.GetFileName(filename);
            var saveAs = root.TryGetProperty("saveAs", out var saveAsElement) && saveAsElement.ValueKind == JsonValueKind.True;
            string target;
            if (saveAs)
            {
                using var dialog = new SaveFileDialog
                {
                    Title = "另存工程存档",
                    Filter = "NEON//SCOPE 工程存档 (*.neon)|*.neon|JSON 文件 (*.json)|*.json",
                    FileName = filename,
                    InitialDirectory = folder,
                    AddExtension = true,
                    DefaultExt = "neon",
                };
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                target = dialog.FileName;
            }
            else
            {
                target = MakeUniquePath(folder, filename);
            }
            if (!string.IsNullOrWhiteSpace(contentBase64))
            {
                File.WriteAllBytes(target, Convert.FromBase64String(contentBase64));
            }
            else
            {
                File.WriteAllText(target, content, new System.Text.UTF8Encoding(false));
            }
            var payload = JsonSerializer.Serialize(new { action = "archive-saved", path = target });
            PostToMain(payload);
            _settingsForm?.PostJson(payload);
            AppPaths.Log("Archive saved: " + target);
        }
        catch (Exception ex)
        {
            AppPaths.Log("Save archive failed: " + ex.Message);
            PostToMain(JsonSerializer.Serialize(new { action = "archive-error", message = ex.Message }));
        }
    }

    private void PostToMain(string json)
    {
        try
        {
            _webView?.CoreWebView2?.PostWebMessageAsJson(json);
        }
        catch (Exception ex)
        {
            AppPaths.Log("Posting to main window failed: " + ex.Message);
        }
    }

    private ToolStripMenuItem CommandItem(string text, string? hint, string command)
    {
        var item = new ToolStripMenuItem(text)
        {
            Padding = new Padding(6, 4, 6, 4),
            ShortcutKeyDisplayString = hint,
        };
        item.Click += (_, _) => PostToMain($"{{\"action\":\"app-command\",\"command\":\"{command}\"}}");
        return item;
    }

    private ToolStripMenuItem SettingsItem(string text, string tab)
    {
        var item = new ToolStripMenuItem(text) { Padding = new Padding(6, 4, 6, 4) };
        item.Click += (_, _) => OpenSettingsWindow(tab);
        return item;
    }

    private ToolStripMenuItem UrlItem(string text, string url)
    {
        var item = new ToolStripMenuItem(text) { Padding = new Padding(6, 4, 6, 4) };
        item.Click += (_, _) => OpenExternalUrl(url);
        return item;
    }

    private ToolStripMenuItem ExitItem()
    {
        var item = new ToolStripMenuItem("退出") { Padding = new Padding(6, 4, 6, 4) };
        item.Click += (_, _) => Close();
        return item;
    }

    private void OpenExternalUrl(string url)
    {
        try
        {
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            AppPaths.Log("Open external failed: " + ex.Message);
        }
    }

    private void BroadcastToWindows(string json)
    {
        PostToMain(json);
        _settingsForm?.PostJson(json);
    }

    private static string SafeFileToken(string value)
    {
        var chars = value.ToCharArray();
        for (var i = 0; i < chars.Length; i += 1)
        {
            if (!char.IsLetterOrDigit(chars[i]) && chars[i] != '.' && chars[i] != '-' && chars[i] != '_') chars[i] = '_';
        }
        var token = new string(chars);
        return string.IsNullOrWhiteSpace(token) ? "latest" : token;
    }

    private void SaveChannelBackup(JsonElement element)
    {
        try
        {
            var from = element.TryGetProperty("from", out var fromElement) ? (fromElement.GetString() ?? "unknown") : "unknown";
            var to = element.TryGetProperty("to", out var toElement) ? (toElement.GetString() ?? "unknown") : "unknown";
            var payload = element.TryGetProperty("payload", out var payloadElement) && payloadElement.ValueKind == JsonValueKind.String
                ? payloadElement.GetString()
                : null;
            if (string.IsNullOrWhiteSpace(payload)) throw new InvalidDataException("备份内容为空");
            var directory = Path.Combine(AppPaths.Root, "channel-migration");
            Directory.CreateDirectory(directory);
            var name = $"{DateTime.Now:yyyyMMdd-HHmmss}-{SafeFileToken(from)}-to-{SafeFileToken(to)}.json";
            var path = Path.Combine(directory, name);
            File.WriteAllText(path, payload, new UTF8Encoding(false));
            AppPaths.Log("Channel switch backup written: " + path);
            BroadcastToWindows(JsonSerializer.Serialize(new { action = "channel-backup-done", path }));
        }
        catch (Exception ex)
        {
            AppPaths.Log("Channel switch backup failed: " + ex.Message);
            BroadcastToWindows(JsonSerializer.Serialize(new { action = "channel-backup-error", message = ex.Message }));
        }
    }

    private async void DownloadAppUpdate(JsonElement element)
    {
        var url = element.TryGetProperty("url", out var urlElement) ? urlElement.GetString() : null;
        var tag = element.TryGetProperty("tag", out var tagElement) ? (tagElement.GetString() ?? string.Empty) : string.Empty;
        var expectedSize = element.TryGetProperty("size", out var sizeElement) && sizeElement.TryGetInt64(out var parsedSize) ? parsedSize : 0;
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps)
        {
            BroadcastToWindows(JsonSerializer.Serialize(new { action = "app-update-error", tag, message = "无效的下载地址" }));
            return;
        }
        var currentExe = Environment.ProcessPath;
        if (string.IsNullOrWhiteSpace(currentExe) ||
            !string.Equals(Path.GetExtension(currentExe), ".exe", StringComparison.OrdinalIgnoreCase) ||
            !Path.GetFileName(currentExe).StartsWith("NEON-SCOPE", StringComparison.OrdinalIgnoreCase))
        {
            BroadcastToWindows(JsonSerializer.Serialize(new { action = "app-update-error", tag, message = "当前不是独立安装版，请从发布页手动下载" }));
            return;
        }
        try
        {
            var updateDir = Path.Combine(AppPaths.TempRoot, "update");
            Directory.CreateDirectory(updateDir);
            var target = Path.Combine(updateDir, $"NEON-SCOPE-{SafeFileToken(tag)}.exe");
            _pendingUpdatePath = target;
            if (File.Exists(target) && new FileInfo(target).Length > 1_000_000)
            {
                AppPaths.Log("Reusing previously downloaded update: " + target);
                BroadcastToWindows(JsonSerializer.Serialize(new { action = "app-update-downloaded", tag }));
                return;
            }

            using var request = new HttpRequestMessage(HttpMethod.Get, uri);
            request.Headers.UserAgent.ParseAdd("NEON-SCOPE-Updater/1.0");
            using var response = await UpdateClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead);
            response.EnsureSuccessStatusCode();
            var total = response.Content.Headers.ContentLength ?? -1;
            if (total > 0 && total < 20_000_000) throw new InvalidDataException("下载内容异常（文件过小）");

            var tempPath = target + ".part";
            try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { /* overwritten below */ }
            long received = 0;
            var lastPercent = -10;
            await using (var source = await response.Content.ReadAsStreamAsync())
            await using (var file = File.Create(tempPath))
            {
                var buffer = new byte[81920];
                int read;
                while ((read = await source.ReadAsync(buffer)) > 0)
                {
                    await file.WriteAsync(buffer.AsMemory(0, read));
                    received += read;
                    if (total > 0)
                    {
                        var percent = (int)(received * 100 / total);
                        if (percent >= lastPercent + 5)
                        {
                            lastPercent = percent;
                            BroadcastToWindows(JsonSerializer.Serialize(new { action = "app-update-progress", tag, percent }));
                        }
                    }
                }
            }

            try
            {
                using var probe = File.OpenRead(tempPath);
                var header = new byte[2];
                if (probe.Read(header, 0, 2) < 2 || header[0] != (byte)'M' || header[1] != (byte)'Z')
                    throw new InvalidDataException("下载的文件不是可执行程序");
            }
            catch (InvalidDataException) { throw; }
            catch (Exception) { throw new InvalidDataException("无法校验下载的文件"); }

            if (expectedSize > 0 && received != expectedSize)
                throw new InvalidDataException($"文件大小不一致（{received} / {expectedSize} 字节）");

            if (File.Exists(target)) File.Delete(target);
            File.Move(tempPath, target);
            AppPaths.Log($"Update downloaded: {tag} -> {target} ({received} bytes)");
            BroadcastToWindows(JsonSerializer.Serialize(new { action = "app-update-downloaded", tag }));
        }
        catch (Exception ex)
        {
            AppPaths.Log("Update download failed: " + ex.Message);
            BroadcastToWindows(JsonSerializer.Serialize(new { action = "app-update-error", tag, message = ex.Message }));
        }
    }

    private async void ApplyAppUpdate()
    {
        if (_updateApplying) return;
        var currentExe = Environment.ProcessPath;
        if (string.IsNullOrWhiteSpace(currentExe) || !File.Exists(_pendingUpdatePath))
        {
            BroadcastToWindows(JsonSerializer.Serialize(new { action = "app-update-error", message = "没有可安装的更新文件，请重新检查更新" }));
            return;
        }
        _updateApplying = true;
        try
        {
            var script = Path.Combine(AppPaths.TempRoot, "apply-update.ps1");
            var lines = new[]
            {
                "param([int]$ProcessId, [string]$Target, [string]$New)",
                "$deadline = (Get-Date).AddMinutes(3)",
                "while ((Get-Date) -lt $deadline) {",
                "  if (-not (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)) { break }",
                "  Start-Sleep -Milliseconds 400",
                "}",
                "Start-Sleep -Milliseconds 600",
                "$backup = \"$Target.old\"",
                "for ($i = 0; $i -lt 40; $i++) {",
                "  try {",
                "    if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue }",
                "    Move-Item -LiteralPath $Target -Destination $backup -Force -ErrorAction Stop",
                "    Move-Item -LiteralPath $New -Destination $Target -Force -ErrorAction Stop",
                "    Start-Process -FilePath $Target -WorkingDirectory (Split-Path -LiteralPath $Target)",
                "    Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue",
                "    Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue",
                "    break",
                "  } catch {",
                "    if ((Test-Path -LiteralPath $backup) -and -not (Test-Path -LiteralPath $Target)) {",
                "      Move-Item -LiteralPath $backup -Destination $Target -Force -ErrorAction SilentlyContinue",
                "    }",
                "    Start-Sleep -Milliseconds 500",
                "  }",
                "}",
            };
            File.WriteAllText(script, string.Join("\r\n", lines), new UTF8Encoding(true));
            var psi = new ProcessStartInfo("powershell.exe",
                $"-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"{script}\" -ProcessId {Environment.ProcessId} -Target \"{currentExe}\" -New \"{_pendingUpdatePath}\"")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden,
            };
            Process.Start(psi);
            AppPaths.Log("Applying update; restarting via helper script.");
            _closing = true;
            await ShutdownAsync();
        }
        catch (Exception ex)
        {
            _updateApplying = false;
            AppPaths.Log("Apply update failed: " + ex.Message);
            BroadcastToWindows(JsonSerializer.Serialize(new { action = "app-update-error", message = ex.Message }));
        }
    }

    private void OpenStageWindow()
    {
        try
        {
            if (_environment == null) return;
            if (_stageForm != null && !_stageForm.IsDisposed)
            {
                if (!_stageForm.Visible) _stageForm.Show();
                _stageForm.Activate();
                _stageForm.BringToFront();
                return;
            }
            var form = new StageForm(_environment, _server.BaseUrl);
            form.FormClosed += (_, _) => _stageForm = null;
            _stageForm = form;
            form.Show();
            form.Activate();
        }
        catch (Exception ex)
        {
            AppPaths.Log("Open stage window failed: " + ex);
        }
    }

    private void OnSettingsChanged(object? sender, string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.TryGetProperty("action", out var actionElement))
            {
                var action = actionElement.GetString();
                if (action == "save-archive")
                {
                    SaveArchive(doc.RootElement);
                    return;
                }
                if (action == "archive-import")
                {
                    if (doc.RootElement.TryGetProperty("archive", out var archive))
                        PostToMain($"{{\"action\":\"archive-import\",\"archive\":{archive.GetRawText()}}}");
                    return;
                }
                if (action == "plugin-update-prompt")
                {
                    ShowPluginUpdatePrompt(doc.RootElement, sender as IWin32Window);
                    return;
                }
                if (action == "plugin-settings-changed")
                {
                    PostToMain(json);
                    return;
                }
                if (action == "app-update-download")
                {
                    DownloadAppUpdate(doc.RootElement);
                    return;
                }
                if (action == "app-update-apply")
                {
                    ApplyAppUpdate();
                    return;
                }
                if (action == "app-channel-backup")
                {
                    SaveChannelBackup(doc.RootElement);
                    return;
                }
            }
            if (doc.RootElement.TryGetProperty("settings", out var settings))
            {
                if (settings.TryGetProperty("savePath", out var save)) _saveFolder = save.GetString() ?? string.Empty;
                if (settings.TryGetProperty("exportPath", out var export)) _exportFolder = export.GetString() ?? string.Empty;
                SavePathSettings();
            }
            PostToMain(json);
        }
        catch (Exception ex)
        {
            AppPaths.Log("Applying settings to main window failed: " + ex);
        }
    }

    private void OnProcessFailed(object? sender, CoreWebView2ProcessFailedEventArgs e)
    {
        AppPaths.Log("WebView2 process failed: " + e.ProcessFailedKind);
    }

    private sealed class DarkMenuColorTable : ProfessionalColorTable
    {
        public override Color MenuBorder => Color.FromArgb(58, 43, 72);
        public override Color MenuItemBorder => Color.FromArgb(58, 43, 72);
        public override Color MenuItemSelected => Color.FromArgb(52, 28, 64);
        public override Color MenuItemSelectedGradientBegin => Color.FromArgb(52, 28, 64);
        public override Color MenuItemSelectedGradientEnd => Color.FromArgb(52, 28, 64);
        public override Color ToolStripDropDownBackground => Color.FromArgb(18, 12, 26);
        public override Color ImageMarginGradientBegin => Color.FromArgb(18, 12, 26);
        public override Color ImageMarginGradientMiddle => Color.FromArgb(18, 12, 26);
        public override Color ImageMarginGradientEnd => Color.FromArgb(18, 12, 26);
        public override Color MenuStripGradientBegin => Color.FromArgb(12, 8, 18);
        public override Color MenuStripGradientEnd => Color.FromArgb(12, 8, 18);
        public override Color MenuItemPressedGradientBegin => Color.FromArgb(44, 26, 56);
        public override Color MenuItemPressedGradientEnd => Color.FromArgb(44, 26, 56);
        public override Color ToolStripGradientBegin => Color.FromArgb(12, 8, 18);
        public override Color ToolStripGradientMiddle => Color.FromArgb(12, 8, 18);
        public override Color ToolStripGradientEnd => Color.FromArgb(12, 8, 18);
    }

    private sealed class DarkMenuRenderer : ToolStripProfessionalRenderer
    {
        public DarkMenuRenderer() : base(new DarkMenuColorTable())
        {
            RoundedEdges = false;
        }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            e.TextColor = e.Item.Selected ? Color.White : Color.FromArgb(232, 219, 233);
            base.OnRenderItemText(e);
        }
    }

    private void OnHandleCreated(object? sender, EventArgs e)
    {
        TryEnableDarkTitleBar();
    }

    private void TryEnableDarkTitleBar()
    {
        if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 17763)) return;
        try
        {
            var enabled = 1;
            var result = DwmSetWindowAttribute(Handle, 20, ref enabled, sizeof(int));
            if (result != 0) DwmSetWindowAttribute(Handle, 19, ref enabled, sizeof(int));
        }
        catch
        {
            // Dark title bar merely improves the frame; ignore failures.
        }
    }

    private void ShowFatal(string message)
    {
        _splash?.Hide();
        MessageBox.Show(this, message, "NEON//SCOPE", MessageBoxButtons.OK, MessageBoxIcon.Error);
        Close();
    }

    private static Icon? LoadAppIcon()
    {
        try
        {
            var path = Environment.ProcessPath;
            if (!string.IsNullOrWhiteSpace(path))
            {
                var icon = Icon.ExtractAssociatedIcon(path);
                if (icon != null) return icon;
            }
        }
        catch { }
        return null;
    }

    private async void OnFormClosing(object? sender, FormClosingEventArgs e)
    {
        if (_allowClose) return;
        if (_closing)
        {
            e.Cancel = true;
            return;
        }
        e.Cancel = true;

        if (e.CloseReason == CloseReason.WindowsShutDown || e.CloseReason == CloseReason.TaskManagerClosing)
        {
            _closing = true;
            await ShutdownAsync();
            return;
        }

        // The page owns the project state; ask it whether anything changed since
        // launch. A clean session closes immediately without the tray prompt.
        var hasChanges = true;
        try
        {
            var core = _webView?.CoreWebView2;
            if (core != null)
            {
                var json = await core.ExecuteScriptAsync(
                    "window.neonScope && window.neonScope._sessionHasChanges ? (window.neonScope._sessionHasChanges() ? '1' : '0') : '1'");
                hasChanges = (json ?? "1").Replace("\"", "").Trim() != "0";
            }
        }
        catch (Exception ex)
        {
            AppPaths.Log("Session change check failed: " + ex.Message);
        }
        if (!hasChanges)
        {
            AppPaths.Log("No project changes since launch; closing without prompt.");
            _closing = true;
            await ShutdownAsync();
            return;
        }

        var behavior = LoadCloseBehavior();
        CloseChoice choice;
        var remember = false;
        if (behavior.Remember && behavior.Mode == "tray")
        {
            choice = CloseChoice.Tray;
        }
        else if (behavior.Remember && behavior.Mode == "close")
        {
            choice = CloseChoice.Exit;
        }
        else
        {
            using var dialog = new CloseConfirmForm();
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            choice = dialog.Choice;
            remember = dialog.Remember;
            if (remember) SaveCloseBehavior(choice == CloseChoice.Tray ? "tray" : "close");
        }

        if (choice == CloseChoice.Tray)
        {
            MinimizeToTray();
            return;
        }
        if (choice != CloseChoice.Exit) return;
        _closing = true;

        // 自动存档失败时中断退出：不能带着未保存的改动关掉程序。
        var flushed = await TryFlushAutosaveAsync();
        if (!flushed)
        {
            _closing = false;
            _allowClose = false;
            AppPaths.Log("Exit interrupted: final autosave failed. " + (_lastAutosaveError.Length > 0 ? "Reason: " + _lastAutosaveError : "Reason: 未返回详情"));
            var answer = MessageBox.Show(
                this,
                "自动存档失败，已经中断这次退出，未保存的改动还在。\n\n" +
                "原因：" + (_lastAutosaveError.Length > 0 ? _lastAutosaveError : "未收到页面返回的具体原因（可能超时）") + "\n" +
                "存档路径：" + (string.IsNullOrWhiteSpace(_saveFolder) ? "默认路径" : _saveFolder) + "\n\n" +
                "可以先检查存档路径是否可写，或直接在界面上手动保存一次。\n\n" +
                "仍要强制退出吗？（会丢失最近的改动）",
                "NEON//SCOPE · 存档失败",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Warning,
                MessageBoxDefaultButton.Button2);
            if (answer != DialogResult.Yes) return;
            _closing = true;
            await ShutdownAsync(flushAutosave: false);
            return;
        }
        await ShutdownAsync(flushAutosave: false);
    }

    /// <summary>
    /// 请页面冲刷一次自动存档。返回 false 表示没写成或超时。
    /// </summary>
    private async Task<bool> TryFlushAutosaveAsync()
    {
        var core = _webView?.CoreWebView2;
        if (core == null) return true;
        try
        {
            // ExecuteScriptAsync cannot await a promise returned by the page, so
            // the page signals completion with a second web message instead.
            _autosaveFlush = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            core.PostWebMessageAsJson("{\"action\":\"flush-autosave\"}");
            var finished = await Task.WhenAny(_autosaveFlush.Task, Task.Delay(TimeSpan.FromSeconds(8)));
            if (finished != _autosaveFlush.Task)
            {
                AppPaths.Log("Final autosave flush timed out.");
                return false;
            }
            var okResult = _autosaveFlush.Task.Result;
            if (!okResult && string.IsNullOrEmpty(_lastAutosaveError)) _lastAutosaveError = "页面返回自动存档失败（未提供详情）";
            return okResult;
        }
        catch (Exception ex)
        {
            AppPaths.Log("Final autosave flush failed: " + ex.Message);
            return false;
        }
        finally
        {
            _autosaveFlush = null;
        }
    }

    private async Task ShutdownAsync(bool flushAutosave = true)
    {
        Text = "NEON//SCOPE — 正在关闭…";
        try
        {
            // Persist the latest project before tearing the WebView down so an
            // enabled autosave restore resumes exactly where the user left off.
            if (flushAutosave) await TryFlushAutosaveAsync();

            _lifetime.Cancel();
            if (_settingsForm != null && !_settingsForm.IsDisposed)
            {
                _settingsForm.Close();
                _settingsForm = null;
            }
            if (_stageForm != null && !_stageForm.IsDisposed)
            {
                _stageForm.Close();
                _stageForm = null;
            }
            if (_webView != null)
            {
                _webView.Dispose();
                _webView = null;
            }
            await _server.DisposeAsync();
        }
        catch (Exception ex)
        {
            AppPaths.Log("Shutdown error: " + ex);
        }
        finally
        {
            if (_tray != null)
            {
                _tray.Visible = false;
                _tray.Dispose();
                _tray = null;
            }
            _allowClose = true;
            Close();
        }
    }

    private void MinimizeToTray()
    {
        EnsureTray();
        ShowInTaskbar = false;
        Hide();
        if (!_trayHintShown && _tray != null)
        {
            _tray.ShowBalloonTip(2600, "NEON//SCOPE", "程序已最小化到托盘，双击图标可恢复窗口。", ToolTipIcon.Info);
            _trayHintShown = true;
        }
        AppPaths.Log("Main window minimized to tray.");
    }

    private void EnsureTray()
    {
        if (_tray != null) return;
        var menu = new ContextMenuStrip();
        var show = new ToolStripMenuItem("显示 NEON//SCOPE");
        show.Click += (_, _) => RestoreFromTray();
        var exit = new ToolStripMenuItem("退出");
        exit.Click += async (_, _) =>
        {
            if (_closing) return;
            _closing = true;
            await ShutdownAsync();
        };
        menu.Items.Add(show);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(exit);
        _tray = new NotifyIcon
        {
            Icon = Icon ?? SystemIcons.Application,
            Text = "NEON//SCOPE",
            Visible = true,
            ContextMenuStrip = menu,
        };
        _tray.DoubleClick += (_, _) => RestoreFromTray();
        _tray.BalloonTipClicked += (_, _) => RestoreFromTray();
    }

    private void RestoreFromTray()
    {
        ShowInTaskbar = true;
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        BringToFront();
    }

    private sealed class CloseBehavior
    {
        public string Mode { get; set; } = string.Empty;
        public bool Remember { get; set; }
    }

    private static string CloseBehaviorPath => Path.Combine(AppPaths.Root, "close-behavior.json");

    private static CloseBehavior LoadCloseBehavior()
    {
        try
        {
            if (!File.Exists(CloseBehaviorPath)) return new CloseBehavior();
            var behavior = JsonSerializer.Deserialize<CloseBehavior>(File.ReadAllText(CloseBehaviorPath));
            return behavior ?? new CloseBehavior();
        }
        catch
        {
            return new CloseBehavior();
        }
    }

    private static void SaveCloseBehavior(string mode)
    {
        try
        {
            Directory.CreateDirectory(AppPaths.Root);
            File.WriteAllText(
                CloseBehaviorPath,
                JsonSerializer.Serialize(new CloseBehavior { Mode = mode, Remember = true }));
        }
        catch (Exception ex)
        {
            AppPaths.Log("Saving close behavior failed: " + ex.Message);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && _tray != null)
        {
            _tray.Visible = false;
            _tray.Dispose();
            _tray = null;
        }
        base.Dispose(disposing);
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
}
