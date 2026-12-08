// ExportLogForm.cs — 导出日志窗口（WinForms）
// 设计目标：导出过程的所有关键事件都实时可见，字体小、信息密、可复制可保存。

using System;
using System.Drawing;
using System.IO;
using System.Text;
using System.Windows.Forms;

namespace NeonScope;

internal sealed class ExportLogForm : Form
{
    private static ExportLogForm? _instance;
    private static readonly object _gate = new();

    private readonly RichTextBox _box;
    private readonly CheckBox _autoScroll;
    private readonly Label _status;

    private ExportLogForm(string title)
    {
        Text = title;
        Width = 980;
        Height = 560;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(14, 12, 18);
        ForeColor = Color.FromArgb(232, 226, 236);
        Font = new Font("Consolas", 9f);
        ShowInTaskbar = true;

        _box = new RichTextBox
        {
            Dock = DockStyle.Fill,
            ReadOnly = true,
            BackColor = Color.FromArgb(10, 8, 14),
            ForeColor = Color.FromArgb(206, 200, 216),
            BorderStyle = BorderStyle.None,
            Font = new Font("Consolas", 8.5f),
            WordWrap = false,
            DetectUrls = false,
            ScrollBars = RichTextBoxScrollBars.Both,
        };

        var bar = new Panel { Dock = DockStyle.Bottom, Height = 38, BackColor = Color.FromArgb(20, 16, 26) };
        _autoScroll = new CheckBox
        {
            Text = "自动滚动",
            Checked = true,
            Left = 10,
            Top = 10,
            Width = 92,
            ForeColor = Color.FromArgb(226, 220, 236),
            BackColor = Color.Transparent,
        };
        _status = new Label
        {
            Text = "等待导出…",
            AutoSize = true,
            Left = 112,
            Top = 11,
            ForeColor = Color.FromArgb(140, 134, 152),
        };
        var copy = new Button { Text = "复制全部", Left = 470, Top = 6, Width = 92, Height = 26, FlatStyle = FlatStyle.Flat };
        var save = new Button { Text = "保存到文件", Left = 570, Top = 6, Width = 100, Height = 26, FlatStyle = FlatStyle.Flat };
        var clear = new Button { Text = "清空", Left = 678, Top = 6, Width = 70, Height = 26, FlatStyle = FlatStyle.Flat };
        foreach (var b in new[] { copy, save, clear })
        {
            b.BackColor = Color.FromArgb(32, 26, 40);
            b.ForeColor = Color.FromArgb(226, 220, 236);
        }
        copy.Click += (_, _) =>
        {
            try { Clipboard.SetText(_box.Text); _status.Text = "已复制"; } catch { _status.Text = "复制失败"; }
        };
        save.Click += (_, _) =>
        {
            using var dialog = new SaveFileDialog
            {
                Filter = "日志文件 (*.log)|*.log|文本文件 (*.txt)|*.txt",
                FileName = $"neon-export-{DateTime.Now:yyyyMMdd-HHmmss}.log",
            };
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            try
            {
                File.WriteAllText(dialog.FileName, _box.Text, Encoding.UTF8);
                _status.Text = "已保存：" + Path.GetFileName(dialog.FileName);
            }
            catch (Exception ex)
            {
                _status.Text = "保存失败：" + ex.Message;
            }
        };
        clear.Click += (_, _) => { _box.Clear(); _status.Text = "已清空"; };
        bar.Controls.AddRange(new Control[] { _autoScroll, _status, copy, save, clear });

        Controls.Add(_box);
        Controls.Add(bar);
        FormClosing += (_, _) => { _instance = null; };
    }

    private void AppendLine(string level, string message)
    {
        if (IsDisposed) return;
        var stamp = DateTime.Now.ToString("HH:mm:ss.fff");
        var prefix = level.ToLowerInvariant() switch
        {
            "error" => "ERR ",
            "warn" => "WRN ",
            "stage" => ">>  ",
            _ => "    ",
        };
        var text = $"[{stamp}] {prefix}{message}{Environment.NewLine}";
        _box.SelectionStart = _box.TextLength;
        _box.SelectionLength = 0;
        _box.SelectionColor = level.ToLowerInvariant() switch
        {
            "error" => Color.FromArgb(255, 120, 150),
            "warn" => Color.FromArgb(240, 200, 120),
            "stage" => Color.FromArgb(140, 220, 220),
            _ => Color.FromArgb(206, 200, 216),
        };
        _box.AppendText(text);
        if (_autoScroll.Checked)
        {
            _box.SelectionStart = _box.TextLength;
            _box.ScrollToCaret();
        }
        if (_box.TextLength > 2_000_000)
        {
            _box.Text = _box.Text[^1_000_000..];
        }
    }

    internal static void ShowWindow(string title = "NEON//SCOPE 导出日志")
    {
        var ui = new Action(() =>
        {
            lock (_gate)
            {
                if (_instance == null || _instance.IsDisposed)
                {
                    _instance = new ExportLogForm(title);
                }
                _instance.Show();
                _instance.Activate();
                _instance._status.Text = "日志已连接";
            }
        });
        if (Application.OpenForms.Count > 0)
        {
            var main = Application.OpenForms[0];
            if (main.InvokeRequired) main.Invoke(ui);
            else ui();
        }
        else
        {
            ui();
        }
    }

    internal static void Append(string level, string message)
    {
        if (string.IsNullOrEmpty(message)) return;
        var lines = message.Replace("\r\n", "\n").Split('\n');
        var ui = new Action(() =>
        {
            lock (_gate)
            {
                if (_instance == null || _instance.IsDisposed) return;
                foreach (var line in lines)
                {
                    if (line.Length == 0) continue;
                    _instance.AppendLine(level, line);
                }
            }
        });
        if (_instance == null) return;
        if (_instance.IsDisposed) return;
        if (_instance.InvokeRequired) _instance.BeginInvoke(ui);
        else ui();
    }

    internal static void CloseWindow()
    {
        lock (_gate)
        {
            if (_instance is { IsDisposed: false }) _instance.Close();
            _instance = null;
        }
    }
}
