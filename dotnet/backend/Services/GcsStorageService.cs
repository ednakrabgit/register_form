using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Google.Cloud.Storage.V1;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace backend.Services
{
    public interface IGcsStorageService
    {
        string BucketName { get; }
        string PublicBaseUrl { get; }
        Task<(string ObjectName, string PublicUrl)> UploadDocumentAsync(
            string nationId,
            string documentType,
            Stream content,
            string contentType,
            string? originalFileName = null,
            CancellationToken cancellationToken = default);
        Task<(byte[] Data, string ContentType)?> DownloadObjectAsync(
            string objectName,
            CancellationToken cancellationToken = default);
        Task DeleteObjectAsync(
            string objectName,
            CancellationToken cancellationToken = default);
        string BuildPublicUrl(string objectName);
        bool TryExtractObjectName(string? pathOrUrl, out string objectName);
    }

    public class GcsStorageService : IGcsStorageService
    {
        private readonly ILogger<GcsStorageService> _logger;
        private readonly string _keyPrefix;
        private readonly Lazy<Task<StorageClient>> _clientLazy;

        public string BucketName { get; }
        public string PublicBaseUrl { get; }

        public GcsStorageService(IConfiguration configuration, ILogger<GcsStorageService> logger)
        {
            _logger = logger;
            BucketName = configuration["GcsStorage:BucketName"]
                ?? Environment.GetEnvironmentVariable("GCS_BUCKET_NAME")
                ?? "iptc-register";

            var configuredPublicBase = configuration["GcsStorage:PublicBaseUrl"]
                ?? Environment.GetEnvironmentVariable("GCS_PUBLIC_BASE_URL");
            PublicBaseUrl = string.IsNullOrWhiteSpace(configuredPublicBase)
                ? $"https://storage.googleapis.com/{BucketName}"
                : configuredPublicBase.TrimEnd('/');

            _keyPrefix = (configuration["GcsStorage:KeyPrefix"] ?? "uploads").Trim('/');

            _clientLazy = new Lazy<Task<StorageClient>>(async () =>
            {
                _logger.LogInformation("Initializing Google Cloud Storage client for bucket {BucketName}", BucketName);
                return await StorageClient.CreateAsync();
            });
        }

        private Task<StorageClient> GetClientAsync() => _clientLazy.Value;

        public async Task<(string ObjectName, string PublicUrl)> UploadDocumentAsync(
            string nationId,
            string documentType,
            Stream content,
            string contentType,
            string? originalFileName = null,
            CancellationToken cancellationToken = default)
        {
            var client = await GetClientAsync();
            var safeNationId = SanitizeSegment(nationId);
            var safeDocType = SanitizeSegment(documentType);
            var ext = ResolveExtension(contentType, originalFileName);
            var uniqueToken = Guid.NewGuid().ToString("N");

            var bangkokNow = GetBangkokNow();
            var yearFolder = bangkokNow.ToString("yyyy", CultureInfo.InvariantCulture);
            var monthFolder = bangkokNow.ToString("MM", CultureInfo.InvariantCulture);
            var fileName = $"{safeNationId}_{safeDocType}_{uniqueToken}{ext}";

            var objectName = string.IsNullOrEmpty(_keyPrefix)
                ? $"{yearFolder}/{monthFolder}/{fileName}"
                : $"{_keyPrefix}/{yearFolder}/{monthFolder}/{fileName}";

            var normalizedContentType = string.IsNullOrWhiteSpace(contentType)
                ? "image/jpeg"
                : contentType;

            if (content.CanSeek)
            {
                content.Position = 0;
            }

            var gcsObject = new Google.Apis.Storage.v1.Data.Object
            {
                Bucket = BucketName,
                Name = objectName,
                ContentType = normalizedContentType,
                CacheControl = "public, max-age=31536000"
            };

            await client.UploadObjectAsync(gcsObject, content, cancellationToken: cancellationToken);

            var publicUrl = BuildPublicUrl(objectName);
            _logger.LogInformation("Uploaded document {DocumentType} for {NationId} to gs://{Bucket}/{ObjectName}",
                safeDocType, safeNationId, BucketName, objectName);

            return (objectName, publicUrl);
        }

        public async Task<(byte[] Data, string ContentType)?> DownloadObjectAsync(
            string objectName,
            CancellationToken cancellationToken = default)
        {
            try
            {
                var client = await GetClientAsync();
                var meta = await client.GetObjectAsync(BucketName, objectName, cancellationToken: cancellationToken);
                using var ms = new MemoryStream();
                await client.DownloadObjectAsync(BucketName, objectName, ms, cancellationToken: cancellationToken);
                var ct = string.IsNullOrWhiteSpace(meta?.ContentType) ? "image/jpeg" : meta.ContentType;
                return (ms.ToArray(), ct);
            }
            catch (Google.GoogleApiException ex) when (ex.HttpStatusCode == System.Net.HttpStatusCode.NotFound)
            {
                return null;
            }
        }

        public async Task DeleteObjectAsync(string objectName, CancellationToken cancellationToken = default)
        {
            if (string.IsNullOrWhiteSpace(objectName)) return;
            try
            {
                var client = await GetClientAsync();
                await client.DeleteObjectAsync(BucketName, objectName, cancellationToken: cancellationToken);
                _logger.LogInformation("Deleted previous GCS object gs://{Bucket}/{ObjectName}", BucketName, objectName);
            }
            catch (Google.GoogleApiException ex) when (ex.HttpStatusCode == System.Net.HttpStatusCode.NotFound)
            {
                // Already deleted; ignore
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to delete previous GCS object gs://{Bucket}/{ObjectName}", BucketName, objectName);
            }
        }

        public string BuildPublicUrl(string objectName)
        {
            var encodedSegments = objectName
                .Split('/', StringSplitOptions.RemoveEmptyEntries)
                .Select(Uri.EscapeDataString);
            return $"{PublicBaseUrl}/{string.Join("/", encodedSegments)}";
        }

        public bool TryExtractObjectName(string? pathOrUrl, out string objectName)
        {
            objectName = string.Empty;
            if (string.IsNullOrWhiteSpace(pathOrUrl)) return false;

            var trimmed = pathOrUrl.Trim();
            var gsPrefix = $"gs://{BucketName}/";
            if (trimmed.StartsWith(gsPrefix, StringComparison.OrdinalIgnoreCase))
            {
                objectName = trimmed.Substring(gsPrefix.Length).TrimStart('/');
                return !string.IsNullOrEmpty(objectName);
            }

            var publicPrefix = $"{PublicBaseUrl}/";
            if (trimmed.StartsWith(publicPrefix, StringComparison.OrdinalIgnoreCase))
            {
                var rawPath = trimmed.Substring(publicPrefix.Length);
                var qIdx = rawPath.IndexOf('?');
                if (qIdx >= 0) rawPath = rawPath.Substring(0, qIdx);
                objectName = Uri.UnescapeDataString(rawPath).TrimStart('/');
                return !string.IsNullOrEmpty(objectName);
            }

            var googleStoragePrefix = $"https://storage.googleapis.com/{BucketName}/";
            if (trimmed.StartsWith(googleStoragePrefix, StringComparison.OrdinalIgnoreCase))
            {
                var rawPath = trimmed.Substring(googleStoragePrefix.Length);
                var qIdx = rawPath.IndexOf('?');
                if (qIdx >= 0) rawPath = rawPath.Substring(0, qIdx);
                objectName = Uri.UnescapeDataString(rawPath).TrimStart('/');
                return !string.IsNullOrEmpty(objectName);
            }

            return false;
        }

        private static DateTime GetBangkokNow()
        {
            try
            {
                var tz = TimeZoneInfo.FindSystemTimeZoneById("Asia/Bangkok");
                return TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, tz);
            }
            catch
            {
                return DateTime.UtcNow.AddHours(7);
            }
        }

        private static string SanitizeSegment(string value)
        {
            var cleaned = new string((value ?? string.Empty)
                .Where(c => char.IsLetterOrDigit(c) || c == '-' || c == '_')
                .ToArray());
            return string.IsNullOrEmpty(cleaned) ? "unknown" : cleaned;
        }

        private static string ResolveExtension(string? contentType, string? originalFileName)
        {
            var ct = (contentType ?? string.Empty).ToLowerInvariant();
            if (ct.Contains("png")) return ".png";
            if (ct.Contains("gif")) return ".gif";
            if (ct.Contains("webp")) return ".webp";
            if (ct.Contains("jpeg") || ct.Contains("jpg")) return ".jpg";

            var ext = Path.GetExtension(originalFileName ?? string.Empty).ToLowerInvariant();
            if (ext is ".jpg" or ".jpeg" or ".png" or ".gif" or ".webp")
                return ext == ".jpeg" ? ".jpg" : ext;

            return ".jpg";
        }
    }
}
