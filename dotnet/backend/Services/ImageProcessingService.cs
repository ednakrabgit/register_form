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
        string OrientationMethod = "none",
        bool WasAutoFlipped = false)
    {
        public bool WasAutoRotated => AutoRotatedDegrees != 0 || OrientationMethod == "exif";
    }

    public interface IImageProcessingService
    {
        Task<ProcessedImageResult> ValidateAndNormalizeAsync(
            Stream inputStream,
            string? originalFileName = null,
            int maxTargetBytes = ImageProcessingService.DefaultMaxTargetBytes,
            string? documentType = null,
            CancellationToken cancellationToken = default);

        Task<ProcessedImageResult> TransformAndNormalizeAsync(
            byte[] rawBytes,
            int rotateDegrees = 0,
            bool flipHorizontal = false,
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
            string? documentType = null,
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

            // Step 2: Detect text-based orientation (0 / 90 / 180 / 270) and horizontal mirror via OCR
            var ocrOrientation = await _orientationService.DetectClockwiseRotationAsync(exifOriented, documentType, cancellationToken);
            int ocrRotateDeg = ocrOrientation.ClockwiseDegrees;
            bool ocrFlipHorizontal = ocrOrientation.FlipHorizontal;
            string orientationMethod = (ocrRotateDeg != 0 || ocrFlipHorizontal)
                ? ocrOrientation.Method
                : (exifRotated ? "exif" : "none");

            using var rotatedBitmap = ocrRotateDeg != 0
                ? ImageOrientationService.RotateBitmapClockwise(exifOriented, ocrRotateDeg)
                : exifOriented.Copy();

            using var uprightBitmap = ocrFlipHorizontal
                ? ImageOrientationService.FlipBitmapHorizontal(rotatedBitmap)
                : rotatedBitmap.Copy();

            // If no rotation/flip was needed and file is already within 500 KB -> keep original bytes untouched
            if (!exifRotated && ocrRotateDeg == 0 && !ocrFlipHorizontal && rawBytes.Length <= maxTargetBytes)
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
                    OrientationMethod: "none",
                    WasAutoFlipped: false);
            }

            return EncodeUprightBitmap(
                uprightBitmap,
                encodedFormat,
                rawBytes.Length,
                maxTargetBytes,
                ocrRotateDeg,
                orientationMethod,
                ocrFlipHorizontal,
                cancellationToken);
        }

        public Task<ProcessedImageResult> TransformAndNormalizeAsync(
            byte[] rawBytes,
            int rotateDegrees = 0,
            bool flipHorizontal = false,
            int maxTargetBytes = DefaultMaxTargetBytes,
            CancellationToken cancellationToken = default)
        {
            if (rawBytes == null || rawBytes.Length == 0)
            {
                throw new InvalidImageUploadException("ไม่พบข้อมูลไฟล์รูปภาพสำหรับปรับแต่ง");
            }

            using var skData = SKData.CreateCopy(rawBytes);
            using var codec = SKCodec.Create(skData);
            if (codec == null || !IsPreviewableFormat(codec.EncodedFormat))
            {
                throw new InvalidImageUploadException("รองรับเฉพาะไฟล์รูปภาพ JPG, PNG, WebP หรือ GIF");
            }

            using var decodedBitmap = SKBitmap.Decode(codec);
            if (decodedBitmap == null || decodedBitmap.Width <= 0 || decodedBitmap.Height <= 0)
            {
                throw new InvalidImageUploadException("ไม่สามารถอ่านข้อมูลรูปภาพได้");
            }

            var origin = codec.EncodedOrigin;
            using var exifOriented = ApplyExifOrientation(decodedBitmap, origin);

            var normalizedDeg = ((rotateDegrees % 360) + 360) % 360;
            normalizedDeg = normalizedDeg switch { 90 => 90, 180 => 180, 270 => 270, _ => 0 };

            using var rotated = normalizedDeg != 0
                ? ImageOrientationService.RotateBitmapClockwise(exifOriented, normalizedDeg)
                : exifOriented.Copy();

            using var transformed = flipHorizontal
                ? ImageOrientationService.FlipBitmapHorizontal(rotated)
                : rotated.Copy();

            var result = EncodeUprightBitmap(
                transformed,
                codec.EncodedFormat,
                rawBytes.Length,
                maxTargetBytes,
                normalizedDeg,
                "manual-transform",
                flipHorizontal,
                cancellationToken);

            return Task.FromResult(result);
        }

        private static ProcessedImageResult EncodeUprightBitmap(
            SKBitmap uprightBitmap,
            SKEncodedImageFormat encodedFormat,
            long originalLength,
            int maxTargetBytes,
            int rotateDeg,
            string orientationMethod,
            bool flipHorizontal,
            CancellationToken cancellationToken)
        {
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

            // If rotated/flipped from a small PNG and the adjusted PNG still fits <= maxTargetBytes, preserve PNG format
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
                        OriginalSizeBytes: originalLength,
                        FinalSizeBytes: pngBytes.Length,
                        WasCompressed: originalLength > maxTargetBytes,
                        Width: uprightBitmap.Width,
                        Height: uprightBitmap.Height,
                        AutoRotatedDegrees: rotateDeg,
                        OrientationMethod: orientationMethod,
                        WasAutoFlipped: flipHorizontal);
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
                            OriginalSizeBytes: originalLength,
                            FinalSizeBytes: candidate.Length,
                            WasCompressed: originalLength > maxTargetBytes,
                            Width: finalW,
                            Height: finalH,
                            AutoRotatedDegrees: rotateDeg,
                            OrientationMethod: orientationMethod,
                            WasAutoFlipped: flipHorizontal);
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
                OriginalSizeBytes: originalLength,
                FinalSizeBytes: bestBytes.Length,
                WasCompressed: originalLength > maxTargetBytes,
                Width: finalW,
                Height: finalH,
                AutoRotatedDegrees: rotateDeg,
                OrientationMethod: orientationMethod,
                WasAutoFlipped: flipHorizontal);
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
