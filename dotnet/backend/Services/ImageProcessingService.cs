using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using SkiaSharp;

namespace backend.Services
{
    public sealed class InvalidImageUploadException : Exception
    {
        public InvalidImageUploadException(string message) : base(message) { }
    }

    public sealed record ProcessedImageResult(
        byte[] Bytes,
        string ContentType,
        string FileExtension,
        long OriginalSizeBytes,
        long FinalSizeBytes,
        bool WasCompressed,
        int Width,
        int Height,
        int AutoRotatedDegrees = 0,
        string OrientationMethod = "none")
    {
        public bool WasAutoRotated => AutoRotatedDegrees != 0 || OrientationMethod == "exif";
    }

    public interface IImageProcessingService
    {
        Task<ProcessedImageResult> ValidateAndNormalizeAsync(
            Stream inputStream,
            string? originalFileName = null,
            int maxTargetBytes = ImageProcessingService.DefaultMaxTargetBytes,
            CancellationToken cancellationToken = default);
    }

    public class ImageProcessingService : IImageProcessingService
    {
        // 500,000 bytes (<= 500 KB under both decimal KB and binary KiB)
        public const int DefaultMaxTargetBytes = 500_000;
        private const int MaxIncomingBytes = 25 * 1024 * 1024; // 25 MB safety guard before shrinking
        private const int InitialMaxDimension = 1920;
        private const int MinDimension = 240;

        private readonly IImageOrientationService _orientationService;

        public ImageProcessingService(IImageOrientationService orientationService)
        {
            _orientationService = orientationService;
        }

        public async Task<ProcessedImageResult> ValidateAndNormalizeAsync(
            Stream inputStream,
            string? originalFileName = null,
            int maxTargetBytes = DefaultMaxTargetBytes,
            CancellationToken cancellationToken = default)
        {
            using var rawMs = new MemoryStream();
            await inputStream.CopyToAsync(rawMs, cancellationToken);
            var rawBytes = rawMs.ToArray();

            if (rawBytes.Length == 0)
            {
                throw new InvalidImageUploadException("ไฟล์รูปภาพว่างเปล่า กรุณาเลือกไฟล์ใหม่อีกครั้ง");
            }

            if (rawBytes.Length > MaxIncomingBytes)
            {
                throw new InvalidImageUploadException("ไฟล์ต้นฉบับมีขนาดใหญ่เกิน 25 MB กรุณาเลือกไฟล์รูปภาพที่เล็กลง");
            }

            using var skData = SKData.CreateCopy(rawBytes);
            using var codec = SKCodec.Create(skData);
            if (codec == null || !IsPreviewableFormat(codec.EncodedFormat))
            {
                throw new InvalidImageUploadException(
                    "รองรับเฉพาะไฟล์รูปภาพที่สามารถแสดงตัวอย่างในระบบได้ (JPG, PNG, WebP, GIF) เท่านั้น ไม่สามารถอัปโหลดไฟล์ประเภทนี้ได้");
            }

            var origin = codec.EncodedOrigin;
            var encodedFormat = codec.EncodedFormat;

            // Fully decode to verify the image is not corrupted/truncated and can be rendered in browser
            using var decodedBitmap = SKBitmap.Decode(codec);
            if (decodedBitmap == null || decodedBitmap.Width <= 0 || decodedBitmap.Height <= 0)
            {
                throw new InvalidImageUploadException(
                    "ไม่สามารถอ่านไฟล์รูปภาพนี้ได้ (ไฟล์อาจเสียหายหรือไม่ใช่รูปภาพที่แสดงตัวอย่างได้)");
            }

            // Step 1: Always normalize EXIF orientation first
            bool exifRotated = origin != SKEncodedOrigin.TopLeft && origin != SKEncodedOrigin.Default;
            using var exifOriented = ApplyExifOrientation(decodedBitmap, origin);

            // Step 2: Detect text-based orientation (0 / 90 / 180 / 270) via OCR and auto-correct if rotated/upside-down
            var ocrOrientation = await _orientationService.DetectClockwiseRotationAsync(exifOriented, cancellationToken);
            int ocrRotateDeg = ocrOrientation.ClockwiseDegrees;
            string orientationMethod = ocrRotateDeg != 0
                ? ocrOrientation.Method
                : (exifRotated ? "exif" : "none");

            using var uprightBitmap = ocrRotateDeg != 0
                ? ImageOrientationService.RotateBitmapClockwise(exifOriented, ocrRotateDeg)
                : exifOriented.Copy();

            // If no rotation was needed and file is already within 500 KB -> keep original bytes untouched
            if (!exifRotated && ocrRotateDeg == 0 && rawBytes.Length <= maxTargetBytes)
            {
                var (mime, ext) = ResolveMimeAndExtension(encodedFormat);
                return new ProcessedImageResult(
                    Bytes: rawBytes,
                    ContentType: mime,
                    FileExtension: ext,
                    OriginalSizeBytes: rawBytes.Length,
                    FinalSizeBytes: rawBytes.Length,
                    WasCompressed: false,
                    Width: uprightBitmap.Width,
                    Height: uprightBitmap.Height,
                    AutoRotatedDegrees: 0,
                    OrientationMethod: "none");
            }

            // Re-encode upright bitmap (and resize/compress if needed so result is strictly <= 500 KB)
            var targetW = uprightBitmap.Width;
            var targetH = uprightBitmap.Height;
            var maxSide = Math.Max(targetW, targetH);
            if (maxSide > InitialMaxDimension)
            {
                var scale = (double)InitialMaxDimension / maxSide;
                targetW = Math.Max(1, (int)Math.Round(targetW * scale));
                targetH = Math.Max(1, (int)Math.Round(targetH * scale));
            }

            // If rotated from a small PNG and the rotated PNG still fits <= maxTargetBytes, preserve PNG format
            if (encodedFormat == SKEncodedImageFormat.Png && targetW == uprightBitmap.Width && targetH == uprightBitmap.Height)
            {
                using var pngImg = SKImage.FromBitmap(uprightBitmap);
                using var pngData = pngImg.Encode(SKEncodedImageFormat.Png, 100);
                if (pngData != null && pngData.Size <= maxTargetBytes)
                {
                    var pngBytes = pngData.ToArray();
                    return new ProcessedImageResult(
                        Bytes: pngBytes,
                        ContentType: "image/png",
                        FileExtension: ".png",
                        OriginalSizeBytes: rawBytes.Length,
                        FinalSizeBytes: pngBytes.Length,
                        WasCompressed: rawBytes.Length > maxTargetBytes,
                        Width: uprightBitmap.Width,
                        Height: uprightBitmap.Height,
                        AutoRotatedDegrees: ocrRotateDeg,
                        OrientationMethod: orientationMethod);
                }
            }

            int[] qualities = { 90, 84, 76, 66, 56, 46, 36, 28 };
            byte[]? bestBytes = null;
            int finalW = targetW;
            int finalH = targetH;

            for (int pass = 0; pass < 8; pass++)
            {
                cancellationToken.ThrowIfCancellationRequested();

                using var flattened = RenderResizedOnWhite(uprightBitmap, targetW, targetH);
                using var skImage = SKImage.FromBitmap(flattened);

                foreach (var q in qualities)
                {
                    using var encoded = skImage.Encode(SKEncodedImageFormat.Jpeg, q);
                    if (encoded == null) continue;
                    var candidate = encoded.ToArray();
                    bestBytes = candidate;
                    finalW = targetW;
                    finalH = targetH;

                    if (candidate.Length <= maxTargetBytes)
                    {
                        return new ProcessedImageResult(
                            Bytes: candidate,
                            ContentType: "image/jpeg",
                            FileExtension: ".jpg",
                            OriginalSizeBytes: rawBytes.Length,
                            FinalSizeBytes: candidate.Length,
                            WasCompressed: rawBytes.Length > maxTargetBytes,
                            Width: finalW,
                            Height: finalH,
                            AutoRotatedDegrees: ocrRotateDeg,
                            OrientationMethod: orientationMethod);
                    }
                }

                if (Math.Max(targetW, targetH) <= MinDimension) break;
                targetW = Math.Max(MinDimension, (int)Math.Round(targetW * 0.8));
                targetH = Math.Max(MinDimension, (int)Math.Round(targetH * 0.8));
            }

            if (bestBytes == null || bestBytes.Length > maxTargetBytes)
            {
                throw new InvalidImageUploadException(
                    "ไม่สามารถลดขนาดรูปภาพให้ไม่เกิน 500 KB ได้ กรุณาเลือกรูปภาพที่มีความละเอียดต่ำลง");
            }

            return new ProcessedImageResult(
                Bytes: bestBytes,
                ContentType: "image/jpeg",
                FileExtension: ".jpg",
                OriginalSizeBytes: rawBytes.Length,
                FinalSizeBytes: bestBytes.Length,
                WasCompressed: rawBytes.Length > maxTargetBytes,
                Width: finalW,
                Height: finalH,
                AutoRotatedDegrees: ocrRotateDeg,
                OrientationMethod: orientationMethod);
        }

        private static bool IsPreviewableFormat(SKEncodedImageFormat format) =>
            format is SKEncodedImageFormat.Jpeg
                or SKEncodedImageFormat.Png
                or SKEncodedImageFormat.Webp
                or SKEncodedImageFormat.Gif;

        private static (string Mime, string Ext) ResolveMimeAndExtension(SKEncodedImageFormat format) => format switch
        {
            SKEncodedImageFormat.Png => ("image/png", ".png"),
            SKEncodedImageFormat.Webp => ("image/webp", ".webp"),
            SKEncodedImageFormat.Gif => ("image/gif", ".gif"),
            _ => ("image/jpeg", ".jpg")
        };

        private static SKBitmap RenderResizedOnWhite(SKBitmap source, int width, int height)
        {
            var info = new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Opaque);
            var target = new SKBitmap(info);
            using var canvas = new SKCanvas(target);
            canvas.Clear(SKColors.White);
            using var sourceImg = SKImage.FromBitmap(source);
            var destRect = new SKRect(0, 0, width, height);
            var sampling = new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear);
            canvas.DrawImage(sourceImg, destRect, sampling);
            canvas.Flush();
            return target;
        }

        private static SKBitmap ApplyExifOrientation(SKBitmap bitmap, SKEncodedOrigin origin)
        {
            if (origin == SKEncodedOrigin.TopLeft || origin == SKEncodedOrigin.Default)
            {
                return bitmap.Copy();
            }

            bool swap = origin is SKEncodedOrigin.LeftTop
                or SKEncodedOrigin.RightTop
                or SKEncodedOrigin.RightBottom
                or SKEncodedOrigin.LeftBottom;

            int newW = swap ? bitmap.Height : bitmap.Width;
            int newH = swap ? bitmap.Width : bitmap.Height;

            var oriented = new SKBitmap(newW, newH, bitmap.ColorType, bitmap.AlphaType);
            using var canvas = new SKCanvas(oriented);
            canvas.Clear(SKColors.White);

            switch (origin)
            {
                case SKEncodedOrigin.TopRight:
                    canvas.Scale(-1, 1);
                    canvas.Translate(-bitmap.Width, 0);
                    break;
                case SKEncodedOrigin.BottomRight:
                    canvas.RotateDegrees(180, bitmap.Width / 2f, bitmap.Height / 2f);
                    break;
                case SKEncodedOrigin.BottomLeft:
                    canvas.Scale(1, -1);
                    canvas.Translate(0, -bitmap.Height);
                    break;
                case SKEncodedOrigin.LeftTop:
                    canvas.Translate(newW, 0);
                    canvas.RotateDegrees(90);
                    canvas.Scale(1, -1);
                    canvas.Translate(0, -bitmap.Height);
                    break;
                case SKEncodedOrigin.RightTop:
                    canvas.Translate(newW, 0);
                    canvas.RotateDegrees(90);
                    break;
                case SKEncodedOrigin.RightBottom:
                    canvas.Translate(0, newH);
                    canvas.RotateDegrees(270);
                    canvas.Scale(1, -1);
                    canvas.Translate(0, -bitmap.Height);
                    break;
                case SKEncodedOrigin.LeftBottom:
                    canvas.Translate(0, newH);
                    canvas.RotateDegrees(270);
                    break;
            }

            using var srcImg = SKImage.FromBitmap(bitmap);
            var sampling = new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.None);
            canvas.DrawImage(srcImg, new SKRect(0, 0, bitmap.Width, bitmap.Height), sampling);
            canvas.Flush();
            return oriented;
        }
    }
}
