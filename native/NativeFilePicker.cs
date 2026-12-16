// Copyright (C) 2026 Tatsukini
// NativeFilePicker.cs — 统一的宿主文件选择器（音轨 / MIDI / 动画脚本 / 布局 / 插件包 / 插件文件夹 / 图片）。

using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using System.Windows.Forms;

namespace NeonScope;

internal static class NativeFilePicker
{
    public sealed record PickedFile(string Path, string Name, string? RelativePath);

    public static List<PickedFile> Pick(JsonElement root, IWin32Window owner)
    {
        var results = new List<PickedFile>();
        try
        {
            var kind = root.TryGetProperty("kind", out var kindElement) ? kindElement.GetString() : "";
            var multiple = root.TryGetProperty("multiple", out var multipleElement)
                && multipleElement.ValueKind == JsonValueKind.True;
            var directory = root.TryGetProperty("directory", out var directoryElement)
                && directoryElement.ValueKind == JsonValueKind.True;
            if (string.Equals(kind, "plugin-folder", StringComparison.OrdinalIgnoreCase) || directory)
            {
                return PickFolder(owner);
            }
            var (title, filter) = Spec(kind);
            using var dialog = new OpenFileDialog
            {
                Title = title,
                Filter = filter,
                CheckFileExists = true,
                Multiselect = multiple,
            };
            if (dialog.ShowDialog(owner) != DialogResult.OK) return results;
            foreach (var file in dialog.FileNames)
            {
                try
                {
                    LocalFileGrants.Grant(file);
                    results.Add(new PickedFile(file, System.IO.Path.GetFileName(file), null));
                }
                catch (Exception ex)
                {
                    AppPaths.Log("File picker item failed: " + ex.Message);
                }
            }
        }
        catch (Exception ex)
        {
            AppPaths.Log("Native file picker failed: " + ex.Message);
        }
        return results;
    }

    private static (string Title, string Filter) Spec(string kind) => kind.ToLowerInvariant() switch
    {
        "audio" => ("导入音频",
            "音频文件 (*.wav;*.mp3;*.flac;*.ogg;*.m4a;*.aac;*.opus)|*.wav;*.mp3;*.flac;*.ogg;*.m4a;*.aac;*.opus|所有文件 (*.*)|*.*"),
        "midi" => ("导入 MIDI",
            "MIDI 文件 (*.mid;*.midi)|*.mid;*.midi|所有文件 (*.*)|*.*"),
        "animation" => ("导入动画脚本",
            "动画脚本 (*.json;*.txt;*.js)|*.json;*.txt;*.js|所有文件 (*.*)|*.*"),
        "addonpack" => ("导入插件包",
            "插件包 (*.neonaddpk;*.zip)|*.neonaddpk;*.zip|所有文件 (*.*)|*.*"),
        "layout" => ("导入模块布局",
            "模块布局 (*.neonmdul;*.json)|*.neonmdul;*.NEONMDUL;*.json|所有文件 (*.*)|*.*"),
        "image" => ("选择图片",
            "图片文件 (*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.gif)|*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.gif|所有文件 (*.*)|*.*"),
        _ => ("选择文件", "所有文件 (*.*)|*.*"),
    };

    private static List<PickedFile> PickFolder(IWin32Window owner)
    {
        var results = new List<PickedFile>();
        try
        {
            using var dialog = new FolderBrowserDialog
            {
                Description = "选择本地插件文件夹（根目录需包含 plugin.json）",
                UseDescriptionForTitle = true,
                ShowNewFolderButton = false,
            };
            if (dialog.ShowDialog(owner) != DialogResult.OK) return results;
            var root = dialog.SelectedPath;
            var folderName = new DirectoryInfo(root).Name;
            var options = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.Hidden | FileAttributes.System };
            foreach (var file in Directory.EnumerateFiles(root, "*", options))
            {
                if (results.Count >= 800) break;
                try
                {
                    var info = new FileInfo(file);
                    if (!info.Exists || info.Length > 100L * 1024 * 1024) continue;
                    var relative = System.IO.Path.GetRelativePath(root, file).Replace('\\', '/');
                    LocalFileGrants.Grant(file);
                    results.Add(new PickedFile(file, info.Name, folderName + "/" + relative));
                }
                catch
                {
                    // 跳过敏捷失败的单文件
                }
            }
        }
        catch (Exception ex)
        {
            AppPaths.Log("Plugin folder picker failed: " + ex.Message);
        }
        return results;
    }
}
