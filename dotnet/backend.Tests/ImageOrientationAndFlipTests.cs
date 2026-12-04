using System.IO;
using System.Threading;
using System.Threading.Tasks;
using backend.Services;
using SkiaSharp;
using Xunit;

namespace backend.Tests
{
    public class ImageOrientationAndFlipTests
    {
        private sealed class StubOrientationService : IImageOrientationService
        {
            public string? LastDocumentType { get; private set; }
            public OrientationDetectionResult ResultToReturn { get; set; } = new(0, "none", 0, false);

            public Task<OrientationDetectionResult> DetectClockwiseRotationAsync(
                SKBitmap bitmap,
                string? documentType = null,
                CancellationToken cancellationToken = default)
            {
                LastDocumentType = documentType;
                return Task.FromResult(ResultToReturn);
            }
        }

        private static byte[] CreateAsymmetricTestJpeg(int width = 120, int height = 80)
        {
            using var bitmap = new SKBitmap(width, height, SKColorType.Rgba8888, SKAlphaType.Opaque);
            using var canvas = new SKCanvas(bitmap);
            canvas.Clear(SKColors.White);

            // Red marker on the LEFT side (x: 0..40) and Blue marker on the RIGHT side (x: 80..120)
            using var redPaint = new SKPaint { Color = SKColors.Red, Style = SKPaintStyle.Fill };
            canvas.DrawRect(0, 0, width / 3f, height, redPaint);

            using var bluePaint = new SKPaint { Color = SKColors.Blue, Style = SKPaintStyle.Fill };
            canvas.DrawRect(width * 2f / 3f, 0, width / 3f, height, bluePaint);

            canvas.Flush();
            using var img = SKImage.FromBitmap(bitmap);
            using var data = img.Encode(SKEncodedImageFormat.Jpeg, 92);
            return data.ToArray();
        }

        [Fact]
        public void FlipBitmapHorizontal_SwapsLeftAndRightPixels()
        {
            using var bitmap = new SKBitmap(40, 20, SKColorType.Rgba8888, SKAlphaType.Opaque);
            using (var canvas = new SKCanvas(bitmap))
            {
                canvas.Clear(SKColors.White);
                using var red = new SKPaint { Color = SKColors.Red };
                canvas.DrawRect(0, 0, 10, 20, red);
            }

            using var flipped = ImageOrientationService.FlipBitmapHorizontal(bitmap);
            var leftPixel = flipped.GetPixel(3, 10);
            var rightPixel = flipped.GetPixel(36, 10);

            Assert.True(rightPixel.Red > 200 && rightPixel.Blue < 50);
            Assert.True(leftPixel.Red > 200 && leftPixel.Green > 200 && leftPixel.Blue > 200);
        }

        [Fact]
        public void NormalizeThaiForOcr_NormalizesDecomposedSaraAmToNfc()
        {
            // "บัตรประจําตัวประชาชน" with NIKHAHIT (\u0E4D) + SARA AA (\u0E32)
            var decomposed = "บัตรประจ\u0E4D\u0E32ตัวประชาชน";
            var normalized = ImageOrientationService.NormalizeThaiForOcr(decomposed);

            Assert.Equal("บัตรประจำตัวประชาชน", normalized);
        }

        [Fact]
        public async Task ValidateAndNormalizeAsync_AppliesHorizontalFlip_EvenWhenUnderMaxBytes()
        {
            var stub = new StubOrientationService
            {
                ResultToReturn = new OrientationDetectionResult(0, "ocr-flip", 88.5, FlipHorizontal: true)
            };
            var svc = new ImageProcessingService(stub);
            var jpegBytes = CreateAsymmetricTestJpeg(120, 80);
            Assert.True(jpegBytes.Length < ImageProcessingService.DefaultMaxTargetBytes);

            using var ms = new MemoryStream(jpegBytes);
            var result = await svc.ValidateAndNormalizeAsync(
                ms,
                "selfie_mirrored.jpg",
                ImageProcessingService.DefaultMaxTargetBytes,
                "IDCardFace");

            Assert.Equal("IDCardFace", stub.LastDocumentType);
            Assert.True(result.WasAutoFlipped);
            Assert.Equal("ocr-flip", result.OrientationMethod);
            Assert.False(result.WasAutoRotated);

            using var decoded = SKBitmap.Decode(result.Bytes);
            Assert.NotNull(decoded);
            // Left was Red before flip -> Right should now be Red and Left should now be Blue
            var leftAfter = decoded.GetPixel(15, 40);
            var rightAfter = decoded.GetPixel(105, 40);
            Assert.True(leftAfter.Blue > 180 && leftAfter.Red < 80);
            Assert.True(rightAfter.Red > 180 && rightAfter.Blue < 80);
        }

        [Fact]
        public async Task ValidateAndNormalizeAsync_PassesDocumentType_AndTransformRotatesDimensions()
        {
            var stub = new StubOrientationService
            {
                ResultToReturn = new OrientationDetectionResult(0, "none", 0, FlipHorizontal: false)
            };
            var svc = new ImageProcessingService(stub);
            var jpegBytes = CreateAsymmetricTestJpeg(120, 80);

            using var ms = new MemoryStream(jpegBytes);
            var profileRes = await svc.ValidateAndNormalizeAsync(
                ms,
                "profile.jpg",
                ImageProcessingService.DefaultMaxTargetBytes,
                "Profile");

            Assert.Equal("Profile", stub.LastDocumentType);
            Assert.False(profileRes.WasAutoFlipped);

            var rotatedRes = await svc.TransformAndNormalizeAsync(jpegBytes, rotateDegrees: 90, flipHorizontal: true);
            Assert.Equal(80, rotatedRes.Width);
            Assert.Equal(120, rotatedRes.Height);
            Assert.True(rotatedRes.WasAutoFlipped);
            Assert.Equal(90, rotatedRes.AutoRotatedDegrees);
        }
    }
}
