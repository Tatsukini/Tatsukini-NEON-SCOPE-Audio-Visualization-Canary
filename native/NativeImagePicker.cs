// Copyright (C) 2026 Tatsukini
// NativeImagePicker.cs — 由宿主直接弹系统图片选择框，读成 data URL。
// 背景图片导入在 WebView2 的设置窗口里偶尔点不出文件选择器，走宿主更稳。

using System;
using System.IO;
using System.Linq;
using System.Windows.Forms;

namespace NeonScope;

internal static class NativeImagePicker
{
    public const long MaxBytes = 40L * 1024 * 1024;

    public static (string DataUrl, string Name)? Pick(IWin32Window owner, string title = "选择背景图片")
    {
        try
        {
            using var dialog = new OpenFileDialog
            {
                Title = title,
                Filter = "图片文件 (*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.gif)|*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.gif|所有文件 (*.*)|*.*",
                CheckFileExists = true,
                Multiselect = false,
            };
            if (dialog.ShowDialog(owner) != DialogResult.OK) return null;
            var info = new FileInfo(dialog.FileName);
            if (!info.Exists || info.Length <= 0) return null;
            if (info.Length > MaxBytes)
            {
                MessageBox.Show(owner, "图片太大（上限 40 MB），请换一张。", "NEON//SCOPE",
                    MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return null;
            }
            // 缩放并转 JPEG：避免把几十 MB 的 base64 通过 WebView2 消息一次性发送
            using var image = System.Drawing.Image.FromFile(info.FullName);
            var max = 2560;
            var scale = Math.Min(1.0, (double)max / Math.Max(image.Width, image.Height));
            var width = Math.Max(2, (int)Math.Round(image.Width * scale));
            var height = Math.Max(2, (int)Math.Round(image.Height * scale));
            using var canvas = new System.Drawing.Bitmap(width, height);
            using (var g = System.Drawing.Graphics.FromImage(canvas))
            {
                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                g.DrawImage(image, 0, 0, width, height);
            }
            using var stream = new MemoryStream();
            var encoder = System.Drawing.Imaging.ImageCodecInfo.GetImageEncoders()
                .FirstOrDefault(item => item.FormatID == System.Drawing.Imaging.ImageFormat.Jpeg.Guid);
            if (encoder != null)
            {
                using var parameters = new System.Drawing.Imaging.EncoderParameters(1);
                parameters.Param[0] = new System.Drawing.Imaging.EncoderParameter(
                    System.Drawing.Imaging.Encoder.Quality, 88L);
                canvas.Save(stream, encoder, parameters);
            }
            else
            {
                canvas.Save(stream, System.Drawing.Imaging.ImageFormat.Jpeg);
            }
            return ($"data:image/jpeg;base64,{Convert.ToBase64String(stream.ToArray())}", info.Name);
        }
        catch (Exception ex)
        {
            AppPaths.Log("Native image picker failed: " + ex.Message);
            return null;
        }
    }
}
