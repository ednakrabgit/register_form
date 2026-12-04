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
        double Confidence,
        bool FlipHorizontal = false);

    public interface IImageOrientationService
    {
        Task<OrientationDetectionResult> DetectClockwiseRotationAsync(
            SKBitmap bitmap,
            string? documentType = null,
            CancellationToken cancellationToken = default);
    }

    public class ImageOrientationService : IImageOrientationService
    {
        private sealed record OcrScoreResult(double Score, int StrongKeywordHits, bool HasThaiIdNumber);

        private readonly ILogger<ImageOrientationService> _logger;
        private readonly Lazy<bool> _tesseractAvailable;
        private readonly Lazy<string> _ocrLanguages;

        private const int OsdMaxDimension = 1400;
        private const int OcrMaxDimension = 960;
        private const int SparseOcrMaxDimension = 2400;
        private const int ProcessTimeoutMs = 9000;

        // Multi-char unambiguous terms present on Thai ID cards, agent licenses, and registration docs
        private static readonly string[] StrongDocumentKeywords =
        {
            "บัตรประจำตัวประชาชน", "ประจำตัวประชาชน", "ประชาชน", "เลขประจำตัว",
            "ชื่อตัวและชื่อสกุล", "เกิดวันที่", "วันออกบัตร", "วันหมดอายุ", "ศาสนา", "ที่อยู่",
            "จังหวัด", "อำเภอ", "ตำบล", "กรุงเทพ", "วิริยะ", "ประกันภัย",
            "ใบอนุญาต", "ตัวแทน", "นายหน้า", "ปริญญา", "มหาบัณฑิต",
            "thai national", "national id", "id card", "identification",
            "date of birth", "date of issue", "date of expiry", "last name",
            "religion", "address", "district", "province", "viriyah", "insurance",
            "certificate", "university"
        };

        private static readonly Regex RotateRegex = new(@"Rotate:\s*(\d+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex ConfidenceRegex = new(@"Orientation confidence:\s*([0-9]+(?:\.[0-9]+)?)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex ThaiNationalIdRegex = new(@"\b\d[\s-]?\d{4}[\s-]?\d{5}[\s-]?\d{2}[\s-]?\d\b", RegexOptions.Compiled);
        private static readonly Regex YearDateRegex = new(@"\b(19\d{2}|20\d{2}|25\d{2})\b", RegexOptions.Compiled);

        public ImageOrientationService(ILogger<ImageOrientationService> logger)
        {
            _logger = logger;
            _tesseractAvailable = new Lazy<bool>(CheckTesseractAvailable);
            _ocrLanguages = new Lazy<string>(ResolveAvailableOcrLanguages);
        }

        public async Task<OrientationDetectionResult> DetectClockwiseRotationAsync(
            SKBitmap bitmap,
            string? documentType = null,
            CancellationToken cancellationToken = default)
        {
            if (bitmap == null || bitmap.Width < 32 || bitmap.Height < 32)
            {
                return new OrientationDetectionResult(0, "none", 0, false);
            }

            if (!_tesseractAvailable.Value)
            {
                return new OrientationDetectionResult(0, "none", 0, false);
            }

            try
            {
                var isProfile = string.Equals(documentType, "Profile", StringComparison.OrdinalIgnoreCase);
                var isIdCardFace = string.Equals(documentType, "IDCardFace", StringComparison.OrdinalIgnoreCase);
                var langs = _ocrLanguages.Value;

                if (string.IsNullOrEmpty(langs))
                {
                    var osdOnly = await TryDetectViaOsdAsync(bitmap, cancellationToken);
                    if (osdOnly.HasValue && osdOnly.Value.Confidence >= 4.5)
                    {
                        return new OrientationDetectionResult(osdOnly.Value.RotateDegrees, "ocr-osd", osdOnly.Value.Confidence, false);
                    }
                    return new OrientationDetectionResult(0, "none", 0, false);
                }

                // Stage 0: Fast-path upright 0° check using --psm 3 (auto segmentation finds small ID cards inside selfies)
                int stageMaxDim = isIdCardFace ? SparseOcrMaxDimension : OsdMaxDimension;
                using var normalGray = PrepareGrayscaleBitmap(bitmap, stageMaxDim);
                var normal0 = await ScoreOrientationWithOcrAsync(normalGray, langs, 3, cancellationToken);

                if (HasSemanticAnchor(normal0) && normal0.Score >= 55.0)
                {
                    _logger.LogInformation(
                        "Upright orientation confirmed via fast-path --psm 3 ({DocType}): score={Score:F1}, kw={Kw}, hasId={HasId}",
                        documentType ?? "generic", normal0.Score, normal0.StrongKeywordHits, normal0.HasThaiIdNumber);
                    return new OrientationDetectionResult(0, "none", normal0.Score, false);
                }

                // Stage 1: Fast-path 0° mirror check (skipped for portrait "Profile" photos)
                OcrScoreResult? flipped0 = null;
                if (!isProfile)
                {
                    using var flippedGray = FlipBitmapHorizontal(normalGray);
                    flipped0 = await ScoreOrientationWithOcrAsync(flippedGray, langs, 3, cancellationToken);

                    if (isIdCardFace && Math.Max(normal0.Score, flipped0.Score) < 15.0)
                    {
                        var norm11 = await ScoreOrientationWithOcrAsync(normalGray, langs, 11, cancellationToken);
                        var flip11 = await ScoreOrientationWithOcrAsync(flippedGray, langs, 11, cancellationToken);
                        if (Math.Max(norm11.Score, flip11.Score) > Math.Max(normal0.Score, flipped0.Score))
                        {
                            normal0 = norm11;
                            flipped0 = flip11;
                        }
                    }

                    _logger.LogInformation(
                        "Mirror OCR check 0° ({DocType}): normal={NS:F1} (kw={NK},id={NI}), flipped={FS:F1} (kw={FK},id={FI})",
                        documentType ?? "generic",
                        normal0.Score, normal0.StrongKeywordHits, normal0.HasThaiIdNumber,
                        flipped0.Score, flipped0.StrongKeywordHits, flipped0.HasThaiIdNumber);

                    if (ShouldFlipHorizontal(normal0, flipped0))
                    {
                        _logger.LogInformation(
                            "Horizontal mirror detected via ocr-flip: flipHorizontal=true (normal={Normal:F1}, flipped={Flipped:F1})",
                            normal0.Score, flipped0.Score);
                        return new OrientationDetectionResult(0, "ocr-flip", flipped0.Score, true);
                    }
                }

                // Stage 2: Rotation check (OSD first, then 4-angle --psm 6 strictly enforcing horizontal text lines)
                var osdResult = await TryDetectViaOsdAsync(bitmap, cancellationToken);
                OrientationDetectionResult rotResult;
                if (osdResult.HasValue && osdResult.Value.Confidence >= 4.5)
                {
                    rotResult = new OrientationDetectionResult(osdResult.Value.RotateDegrees, "ocr-osd", osdResult.Value.Confidence, false);
                }
                else
                {
                    rotResult = await TryDetectRotationWithBaseAsync(bitmap, osdResult, langs, cancellationToken);
                }

                if (rotResult.ClockwiseDegrees != 0)
                {
                    _logger.LogInformation(
                        "Text orientation detected via {Method}: rotate={Rotate} deg (score={Score:F2})",
                        rotResult.Method, rotResult.ClockwiseDegrees, rotResult.Confidence);

                    if (!isProfile)
                    {
                        using var rotBitmap = RotateBitmapClockwise(bitmap, rotResult.ClockwiseDegrees);
                        using var rotNormalGray = PrepareGrayscaleBitmap(rotBitmap, stageMaxDim);
                        using var rotFlippedGray = FlipBitmapHorizontal(rotNormalGray);

                        var rotNormalScore = await ScoreOrientationWithOcrAsync(rotNormalGray, langs, 3, cancellationToken);
                        var rotFlippedScore = await ScoreOrientationWithOcrAsync(rotFlippedGray, langs, 3, cancellationToken);

                        if (ShouldFlipHorizontal(rotNormalScore, rotFlippedScore))
                        {
                            var combinedMethod = rotResult.Method != "none" ? $"{rotResult.Method}+flip" : "ocr-flip";
                            _logger.LogInformation(
                                "Rotation + mirror detected via {Method}: rotate={Rotate} deg, flipHorizontal=true (normal={Normal:F1}, flipped={Flipped:F1})",
                                combinedMethod, rotResult.ClockwiseDegrees, rotNormalScore.Score, rotFlippedScore.Score);
                            return new OrientationDetectionResult(rotResult.ClockwiseDegrees, combinedMethod, rotFlippedScore.Score, true);
                        }
                    }

                    return rotResult;
                }

                // Stage 3: Edge case - image is BOTH rotated (90/180/270) AND horizontally mirrored
                if (!isProfile && Math.Max(normal0.Score, flipped0?.Score ?? 0.0) < 18.0)
                {
                    using var baseSmall = PrepareGrayscaleBitmap(bitmap, OcrMaxDimension);
                    int[] altAngles = { 90, 180, 270 };
                    int bestAltDeg = 0;
                    OcrScoreResult? bestAltRes = null;

                    foreach (var deg in altAngles)
                    {
                        cancellationToken.ThrowIfCancellationRequested();
                        using var rotSmall = RotateBitmapClockwise(baseSmall, deg);
                        using var rotFlippedSmall = FlipBitmapHorizontal(rotSmall);
                        var altRes = await ScoreOrientationWithOcrAsync(rotFlippedSmall, langs, 6, cancellationToken);
                        if (bestAltRes == null || altRes.Score > bestAltRes.Score)
                        {
                            bestAltRes = altRes;
                            bestAltDeg = deg;
                        }
                    }

                    if (bestAltDeg != 0 &&
                        bestAltRes != null &&
                        (bestAltRes.StrongKeywordHits >= 2 || (bestAltRes.StrongKeywordHits >= 1 && bestAltRes.HasThaiIdNumber)) &&
                        bestAltRes.Score >= 70.0)
                    {
                        _logger.LogInformation(
                            "Combined rotation+mirror detected via ocr-text+flip: rotate={Rotate} deg, flipHorizontal=true (score={Score:F1}, kw={Kw}, id={Id})",
                            bestAltDeg, bestAltRes.Score, bestAltRes.StrongKeywordHits, bestAltRes.HasThaiIdNumber);
                        return new OrientationDetectionResult(bestAltDeg, "ocr-text+flip", bestAltRes.Score, true);
                    }
                }

                return new OrientationDetectionResult(0, "none", normal0.Score, false);
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Text orientation detection skipped due to error");
                return new OrientationDetectionResult(0, "none", 0, false);
            }
        }

        private static bool HasSemanticAnchor(OcrScoreResult res) =>
            res.StrongKeywordHits >= 1 || res.HasThaiIdNumber;

        private static bool ShouldFlipHorizontal(OcrScoreResult normal, OcrScoreResult flipped)
        {
            if (!HasSemanticAnchor(flipped)) return false;

            bool anchorDominates = (!HasSemanticAnchor(normal)) ||
                (flipped.StrongKeywordHits >= normal.StrongKeywordHits + 2 && flipped.Score >= normal.Score * 2.0);
            if (!anchorDominates) return false;

            return flipped.Score >= 35.0 &&
                   flipped.Score >= normal.Score * 1.55 &&
                   (flipped.Score - normal.Score) >= 25.0;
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

        private async Task<OrientationDetectionResult> TryDetectRotationWithBaseAsync(
            SKBitmap source,
            (int RotateDegrees, double Confidence)? osdHint,
            string langs,
            CancellationToken cancellationToken)
        {
            using var baseGray = PrepareGrayscaleBitmap(source, OcrMaxDimension);
            int[] angles = { 0, 90, 180, 270 };
            var results = new Dictionary<int, OcrScoreResult>();

            foreach (var deg in angles)
            {
                cancellationToken.ThrowIfCancellationRequested();
                using var rotated = deg == 0 ? baseGray.Copy() : RotateBitmapClockwise(baseGray, deg);
                var res = await ScoreOrientationWithOcrAsync(rotated, langs, 6, cancellationToken);
                if (osdHint.HasValue && osdHint.Value.RotateDegrees == deg && osdHint.Value.Confidence >= 1.5)
                {
                    res = res with { Score = res.Score + Math.Min(osdHint.Value.Confidence * 4.0, 20.0) };
                }
                results[deg] = res;
            }

            var score0 = results[0].Score;
            var best = results.OrderByDescending(kv => kv.Value.Score).First();

            _logger.LogInformation(
                "4-angle --psm 6 OCR orientation scores: 0°={S0:F1}, 90°={S90:F1}, 180°={S180:F1}, 270°={S270:F1} (OSD={Osd})",
                results[0].Score, results[90].Score, results[180].Score, results[270].Score,
                osdHint.HasValue ? $"{osdHint.Value.RotateDegrees}°@{osdHint.Value.Confidence:F2}" : "none");

            if (best.Key != 0 &&
                best.Value.Score >= 35.0 &&
                best.Value.Score >= score0 * 1.55 &&
                (best.Value.Score - score0) >= 22.0 &&
                HasSemanticAnchor(best.Value))
            {
                return new OrientationDetectionResult(best.Key, "ocr-text", best.Value.Score, false);
            }

            if (osdHint.HasValue &&
                osdHint.Value.RotateDegrees != 0 &&
                osdHint.Value.Confidence >= 2.5 &&
                score0 < 25.0 &&
                results[osdHint.Value.RotateDegrees].Score >= score0)
            {
                return new OrientationDetectionResult(osdHint.Value.RotateDegrees, "ocr-osd", osdHint.Value.Confidence, false);
            }

            return new OrientationDetectionResult(0, "none", score0, false);
        }

        private async Task<OcrScoreResult> ScoreOrientationWithOcrAsync(
            SKBitmap bitmap,
            string langs,
            int psm,
            CancellationToken cancellationToken)
        {
            var tmpPath = Path.Combine(Path.GetTempPath(), $"ocr_{Guid.NewGuid():N}.png");
            try
            {
                SaveBitmapAsPng(bitmap, tmpPath);
                var (exitCode, stdout, _) = await RunTesseractAsync(
                    $"\"{tmpPath}\" stdout -l {langs} --psm {psm} tsv",
                    cancellationToken);

                if (exitCode != 0 || string.IsNullOrWhiteSpace(stdout))
                {
                    return new OcrScoreResult(0.0, 0, false);
                }

                double score = 0.0;
                var recognizedWords = new List<string>();
                var lines = stdout.Split('\n', StringSplitOptions.RemoveEmptyEntries);

                for (int i = 1; i < lines.Length; i++)
                {
                    var cols = lines[i].TrimEnd('\r').Split('\t');
                    if (cols.Length < 12) continue;

                    var text = NormalizeThaiForOcr(cols[11].Trim());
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

                int keywordHits = 0;
                bool hasThaiId = false;

                if (recognizedWords.Count > 0)
                {
                    var joined = NormalizeThaiForOcr(string.Join(" ", recognizedWords)).ToLowerInvariant();
                    var joinedCompact = joined.Replace(" ", "");
                    foreach (var kw in StrongDocumentKeywords)
                    {
                        var kwLower = NormalizeThaiForOcr(kw).ToLowerInvariant();
                        if (joined.Contains(kwLower) || joinedCompact.Contains(kwLower.Replace(" ", "")))
                        {
                            keywordHits++;
                            score += 35.0;
                        }
                    }

                    if (ThaiNationalIdRegex.IsMatch(joined))
                    {
                        hasThaiId = true;
                        score += 45.0;
                    }

                    if (YearDateRegex.IsMatch(joined))
                    {
                        score += 12.0;
                    }
                }

                return new OcrScoreResult(score, keywordHits, hasThaiId);
            }
            finally
            {
                TryDeleteFile(tmpPath);
            }
        }

        public static string NormalizeThaiForOcr(string? text)
        {
            if (string.IsNullOrEmpty(text)) return string.Empty;
            var normalized = text.Normalize(NormalizationForm.FormC);
            // Tesseract often emits Thai SARA AM as NIKHAHIT (\u0E4D) + SARA AA (\u0E32)
            return normalized.Replace("\u0E4D\u0E32", "\u0E33");
        }

        public static SKBitmap FlipBitmapHorizontal(SKBitmap bitmap)
        {
            var flipped = new SKBitmap(bitmap.Width, bitmap.Height, bitmap.ColorType, bitmap.AlphaType);
            using var canvas = new SKCanvas(flipped);
            canvas.Clear(SKColors.White);
            canvas.Translate(bitmap.Width, 0);
            canvas.Scale(-1, 1);
            using var srcImg = SKImage.FromBitmap(bitmap);
            var sampling = new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.None);
            canvas.DrawImage(srcImg, new SKRect(0, 0, bitmap.Width, bitmap.Height), sampling);
            canvas.Flush();
            return flipped;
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
