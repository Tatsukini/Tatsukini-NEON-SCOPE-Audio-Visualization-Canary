// Copyright (C) 2026 Tatsukini
// LocalFileGrants.cs — 只允许页面读取宿主文件选择框里明确选过的文件。

using System;
using System.Collections.Concurrent;
using System.IO;

namespace NeonScope;

internal static class LocalFileGrants
{
    private static readonly ConcurrentDictionary<string, DateTime> Grants =
        new(StringComparer.OrdinalIgnoreCase);

    public static void Grant(string path)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(path)) return;
            Grants[Path.GetFullPath(path)] = DateTime.UtcNow;
        }
        catch
        {
            // 授权失败不影响选择流程本身
        }
    }

    public static bool IsGranted(string path)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(path)) return false;
            return Grants.ContainsKey(Path.GetFullPath(path));
        }
        catch
        {
            return false;
        }
    }
}
