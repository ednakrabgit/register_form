using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Logging;
using SkiaSharp;

namespace backend.Services
{
    public sealed record OrientationDetectionResult(
        int ClockwiseDegrees,
        string Method,
        double Confidence);

    public interface IImageOrientationService
    {
        Task<OrientationDetectionResult> DetectClockwiseRotationAsync(
            SKBitmap bitmap,
            CancellationToken cancellationToken = default);
    }

    public class ImageOrientationService : IImageOrientationService
    {
        private readonly ILogger<ImageOrientationService> _logger;
        private readonly Lazy<bool> _tesseractAvailable;
        private readonly Lazy<string> _ocrLanguages;

        private const int OsdMaxDimension = 1400;
        private const int OcrMaxDimension = 960;
        private const int ProcessTimeoutMs = 9000;

        // Strong positive keywords commonly present on Thai ID cards, agent licenses, and registration docs
        private static readonly string[] DocumentKeywords =
        {
            "บัตรประจำตัวประชาชน", "ประจำตัวประชาชน", "ประชาชน", "เลขประจำตัว",
            "เกิดวันที่", "วันออกบัตร", "วันหมดอายุ", "ศาสนา", "ที่อยู่",
            "จังหวัด", "อำเภอ", "ตำบล", "แขวง", "เขต", "กรุงเทพ",
            "นาย", "นาง", "นางสาว", "วิริยะ", "ประกันภัย", "ใบอนุญาต", "ตัวแทน", "นายหน้า",
            "thai national", "national id", "id card", "identification", "number",
            "date of birth", "date of issue", "date of expiry", "last name", "name",
            "religion", "address", "district", "province", "viriyah", "insurance"
        };

        private static readonly Regex RotateRegex = new(@"Rotate:\s*(\d+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex ConfidenceRegex = new(@"Orientation confidence:\s*([0-9]+(?:\.[0-9]+)?)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        public ImageOrientationService(ILogger<ImageOrientationService> logger)
        {
            _logger = logger;
            _tesseractAvailable = new Lazy<bool>(CheckTesseractAvailable);
            _ocrLanguages = new Lazy<string>(ResolveAvailableOcrLanguages);
        }

        public async Task<OrientationDetectionResult> DetectClockwiseRotationAsync(
            SKBitmap bitmap,
            CancellationToken cancellationToken = default)
        {
            if (bitmap == null || bitmap.Width < 32 || bitmap.Height < 32)
            {
                return new OrientationDetectionResult(0, "none", 0);
            }

            if (!_tesseractAvailable.Value)
            {
                return new OrientationDetectionResult(0, "none", 0);
            }

            try
            {
                // Stage 1: Fast Tesseract OSD (--psm 0) on high-contrast grayscale image
                var osdResult = await TryDetectViaOsdAsync(bitmap, cancellationToken);
                if (osdResult.HasValue && osdResult.Value.Confidence >= 4.5)
                {
                    _logger.LogInformation(
                        "Text orientation detected via OSD: rotate={Rotate} deg (confidence={Confidence:F2})",
                        osdResult.Value.RotateDegrees, osdResult.Value.Confidence);
                    return new OrientationDetectionResult(osdResult.Value.RotateDegrees, "ocr-osd", osdResult.Value.Confidence);
                }

                // Stage 2: 4-angle Thai+English text readability scoring (handles cropped Thai ID cards & low-confidence OSD)
                var textResult = await TryDetectViaFourAngleOcrAsync(bitmap, osdResult, cancellationToken);
                if (textResult.ClockwiseDegrees != 0)
                {
                    _logger.LogInformation(
                        "Text orientation detected via {Method}: rotate={Rotate} deg (score={Score:F2})",
                        textResult.Method, textResult.ClockwiseDegrees, textResult.Confidence);
                }
                return textResult;
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Text orientation detection skipped due to error");
                return new OrientationDetectionResult(0, "none", 0);
            }
        }

        private async Task<(int RotateDegrees, double Confidence)?> TryDetectViaOsdAsync(
            SKBitmap source,
            CancellationToken cancellationToken)
        {
            using var prepared = PrepareGrayscaleBitmap(source, OsdMaxDimension);
            var tmpPath = Path.Combine(Path.GetTempPath(), $"osd_{Guid.NewGuid():N}.png");
            try
            {
                SaveBitmapAsPng(prepared, tmpPath);
                var (exitCode, stdout, _) = await RunTesseractAsync(
                    $"\"{tmpPath}\" stdout --psm 0 -l osd",
                    cancellationToken);

                if (exitCode != 0 || string.IsNullOrWhiteSpace(stdout))
                {
                    return null;
                }

                var rotMatch = RotateRegex.Match(stdout);
                var confMatch = ConfidenceRegex.Match(stdout);
                if (!rotMatch.Success) return null;

                var rotateDeg = NormalizeDegrees(int.Parse(rotMatch.Groups[1].Value, CultureInfo.InvariantCulture));
                var confidence = confMatch.Success
                    ? double.Parse(confMatch.Groups[1].Value, CultureInfo.InvariantCulture)
                    : 0.0;

                return (rotateDeg, confidence);
            }
            finally
            {
                TryDeleteFile(tmpPath);
            }
        }

        private async Task<OrientationDetectionResult> TryDetectViaFourAngleOcrAsync(
            SKBitmap source,
            (int RotateDegrees, double Confidence)? osdHint,
            CancellationToken cancellationToken)
        {
            var langs = _ocrLanguages.Value;
            if (string.IsNullOrEmpty(langs))
            {
                if (osdHint.HasValue && osdHint.Value.Confidence >= 2.5)
                {
                    return new OrientationDetectionResult(osdHint.Value.RotateDegrees, "ocr-osd", osdHint.Value.Confidence);
                }
                return new OrientationDetectionResult(0, "none", 0);
            }

            using var baseGray = PrepareGrayscaleBitmap(source, OcrMaxDimension);
            int[] angles = { 0, 90, 180, 270 };
            var scores = new Dictionary<int, double>();

            foreach (var deg in angles)
            {
                cancellationToken.ThrowIfCancellationRequested();
                using var rotated = deg == 0 ? baseGray.Copy() : RotateBitmapClockwise(baseGray, deg);
                var score = await ScoreOrientationWithOcrAsync(rotated, langs, cancellationToken);

                // Give a modest bonus if OSD also agreed on this angle
                if (osdHint.HasValue && osdHint.Value.RotateDegrees == deg && osdHint.Value.Confidence >= 1.5)
                {
                    score += Math.Min(osdHint.Value.Confidence * 4.0, 20.0);
                }

                scores[deg] = score;
            }

            var score0 = scores[0];
            var best = scores.OrderByDescending(kv => kv.Value).First();

            _logger.LogInformation(
                "4-angle OCR orientation scores: 0°={S0:F1}, 90°={S90:F1}, 180°={S180:F1}, 270°={S270:F1} (OSD={Osd})",
                scores[0], scores[90], scores[180], scores[270],
                osdHint.HasValue ? $"{osdHint.Value.RotateDegrees}°@{osdHint.Value.Confidence:F2}" : "none");

            // Strict guard against false rotations (especially for textless portrait/profile photos)
            if (best.Key != 0 &&
                best.Value >= 18.0 &&
                best.Value >= score0 * 1.45 &&
                (best.Value - score0) >= 12.0)
            {
                return new OrientationDetectionResult(best.Key, "ocr-text", best.Value);
            }

            // If OSD had moderate confidence (>= 2.5) and OCR didn't strongly prefer 0°, trust OSD
            if (osdHint.HasValue &&
                osdHint.Value.RotateDegrees != 0 &&
                osdHint.Value.Confidence >= 2.5 &&
                score0 < 25.0 &&
                scores[osdHint.Value.RotateDegrees] >= score0)
            {
                return new OrientationDetectionResult(osdHint.Value.RotateDegrees, "ocr-osd", osdHint.Value.Confidence);
            }

            return new OrientationDetectionResult(0, "none", score0);
        }

        private async Task<double> ScoreOrientationWithOcrAsync(
            SKBitmap bitmap,
            string langs,
            CancellationToken cancellationToken)
        {
            var tmpPath = Path.Combine(Path.GetTempPath(), $"ocr_{Guid.NewGuid():N}.png");
            try
            {
                SaveBitmapAsPng(bitmap, tmpPath);
                var (exitCode, stdout, _) = await RunTesseractAsync(
                    $"\"{tmpPath}\" stdout -l {langs} --psm 6 tsv",
                    cancellationToken);

                if (exitCode != 0 || string.IsNullOrWhiteSpace(stdout))
                {
                    return 0.0;
                }

                double score = 0.0;
                var recognizedWords = new List<string>();
                var lines = stdout.Split('\n', StringSplitOptions.RemoveEmptyEntries);

                for (int i = 1; i < lines.Length; i++)
                {
                    var cols = lines[i].TrimEnd('\r').Split('\t');
                    if (cols.Length < 12) continue;

                    var text = cols[11].Trim();
                    if (string.IsNullOrEmpty(text)) continue;

                    if (!double.TryParse(cols[10], NumberStyles.Float, CultureInfo.InvariantCulture, out var conf))
                        continue;

                    if (conf < 45.0) continue;

                    int validChars = CountReadableChars(text);
                    if (validChars < 2) continue;

                    // Penalize tokens that are mostly punctuation/noise
                    double ratio = (double)validChars / text.Length;
                    if (ratio < 0.6) continue;

                    score += (conf / 100.0) * Math.Min(validChars, 12) * 1.6;
                    recognizedWords.Add(text);
                }

                if (recognizedWords.Count > 0)
                {
                    var joined = string.Join(" ", recognizedWords).ToLowerInvariant();
                    var joinedCompact = joined.Replace(" ", "");
                    foreach (var kw in DocumentKeywords)
                    {
                        var kwLower = kw.ToLowerInvariant();
                        if (joined.Contains(kwLower) || joinedCompact.Contains(kwLower.Replace(" ", "")))
                        {
                            score += 35.0;
                        }
                    }
                }

                return score;
            }
            finally
            {
                TryDeleteFile(tmpPath);
            }
        }

        private static int CountReadableChars(string text)
        {
            int count = 0;
            foreach (var ch in text)
            {
                if ((ch >= '\u0E01' && ch <= '\u0E5B') || // Thai letters, vowels, digits
                    (ch >= 'A' && ch <= 'Z') ||
                    (ch >= 'a' && ch <= 'z') ||
                    (ch >= '0' && ch <= '9'))
                {
                    count++;
                }
            }
            return count;
        }

        private static SKBitmap PrepareGrayscaleBitmap(SKBitmap source, int maxDimension)
        {
            int targetW = source.Width;
            int targetH = source.Height;
            int maxSide = Math.Max(targetW, targetH);
            if (maxSide > maxDimension)
            {
                double scale = (double)maxDimension / maxSide;
                targetW = Math.Max(1, (int)Math.Round(targetW * scale));
                targetH = Math.Max(1, (int)Math.Round(targetH * scale));
            }

            var info = new SKImageInfo(targetW, targetH, SKColorType.Rgba8888, SKAlphaType.Opaque);
            var target = new SKBitmap(info);
            using var canvas = new SKCanvas(target);
            canvas.Clear(SKColors.White);

            // Convert to grayscale with mild contrast boost for crisp OCR
            float[] grayContrastMatrix =
            {
                0.359f, 0.704f, 0.137f, 0f, -0.10f,
                0.359f, 0.704f, 0.137f, 0f, -0.10f,
                0.359f, 0.704f, 0.137f, 0f, -0.10f,
                0f,     0f,     0f,     1f,  0f
            };
            using var paint = new SKPaint
            {
                ColorFilter = SKColorFilter.CreateColorMatrix(grayContrastMatrix)
            };
            using var srcImg = SKImage.FromBitmap(source);
            var sampling = new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear);
            canvas.DrawImage(srcImg, new SKRect(0, 0, targetW, targetH), sampling, paint);
            canvas.Flush();
            return target;
        }

        public static SKBitmap RotateBitmapClockwise(SKBitmap bitmap, int clockwiseDegrees)
        {
            var deg = NormalizeDegrees(clockwiseDegrees);
            if (deg == 0) return bitmap.Copy();

            bool swap = deg == 90 || deg == 270;
            int newW = swap ? bitmap.Height : bitmap.Width;
            int newH = swap ? bitmap.Width : bitmap.Height;

            var rotated = new SKBitmap(newW, newH, bitmap.ColorType, bitmap.AlphaType);
            using var canvas = new SKCanvas(rotated);
            canvas.Clear(SKColors.White);

            switch (deg)
            {
                case 90:
                    canvas.Translate(newW, 0);
                    canvas.RotateDegrees(90);
                    break;
                case 180:
                    canvas.Translate(newW, newH);
                    canvas.RotateDegrees(180);
                    break;
                case 270:
                    canvas.Translate(0, newH);
                    canvas.RotateDegrees(270);
                    break;
            }

            using var srcImg = SKImage.FromBitmap(bitmap);
            var sampling = new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.None);
            canvas.DrawImage(srcImg, new SKRect(0, 0, bitmap.Width, bitmap.Height), sampling);
            canvas.Flush();
            return rotated;
        }

        private static int NormalizeDegrees(int deg)
        {
            var mod = ((deg % 360) + 360) % 360;
            return mod switch
            {
                90 => 90,
                180 => 180,
                270 => 270,
                _ => 0
            };
        }

        private static void SaveBitmapAsPng(SKBitmap bitmap, string path)
        {
            using var img = SKImage.FromBitmap(bitmap);
            using var data = img.Encode(SKEncodedImageFormat.Png, 100);
            using var fs = File.OpenWrite(path);
            data.SaveTo(fs);
        }

        private bool CheckTesseractAvailable()
        {
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = "tesseract",
                    Arguments = "--version",
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    UseShellExecute = false,
                    CreateNoWindow = true
                };
                using var proc = Process.Start(psi);
                if (proc == null) return false;
                proc.WaitForExit(3000);
                var ok = proc.ExitCode == 0;
                _logger.LogInformation("Tesseract OCR availability for auto-orientation: {Available}", ok);
                return ok;
            }
            catch
            {
                _logger.LogWarning("Tesseract OCR binary not found; text-based auto-orientation will be skipped");
                return false;
            }
        }

        private string ResolveAvailableOcrLanguages()
        {
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = "tesseract",
                    Arguments = "--list-langs",
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    UseShellExecute = false,
                    CreateNoWindow = true
                };
                using var proc = Process.Start(psi);
                if (proc == null) return string.Empty;
                var output = proc.StandardOutput.ReadToEnd() + "\n" + proc.StandardError.ReadToEnd();
                proc.WaitForExit(3000);

                var langs = output
                    .Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries)
                    .Select(l => l.Trim())
                    .ToHashSet(StringComparer.OrdinalIgnoreCase);

                var chosen = new List<string>();
                if (langs.Contains("tha")) chosen.Add("tha");
                if (langs.Contains("eng")) chosen.Add("eng");
                return string.Join("+", chosen);
            }
            catch
            {
                return "eng";
            }
        }

        private static async Task<(int ExitCode, string Stdout, string Stderr)> RunTesseractAsync(
            string arguments,
            CancellationToken cancellationToken)
        {
            var psi = new ProcessStartInfo
            {
                FileName = "tesseract",
                Arguments = arguments,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            psi.Environment["OMP_THREAD_LIMIT"] = "1";

            using var proc = Process.Start(psi);
            if (proc == null) return (-1, string.Empty, "Failed to start tesseract");

            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeoutCts.CancelAfter(ProcessTimeoutMs);

            var stdoutTask = proc.StandardOutput.ReadToEndAsync(timeoutCts.Token);
            var stderrTask = proc.StandardError.ReadToEndAsync(timeoutCts.Token);

            try
            {
                await proc.WaitForExitAsync(timeoutCts.Token);
                return (proc.ExitCode, await stdoutTask, await stderrTask);
            }
            catch (OperationCanceledException)
            {
                try { if (!proc.HasExited) proc.Kill(entireProcessTree: true); } catch { }
                return (-1, string.Empty, "Tesseract timed out");
            }
        }

        private static void TryDeleteFile(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); } catch { }
        }
    }
}
