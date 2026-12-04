using System;
using System.Linq;
using System.Net;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace backend.Common
{
    public static class RateLimitPolicies
    {
        public const string Login = "login-sliding";
        public const string ForgotPassword = "forgot-password-sliding";
        public const string Enquiry = "enquiry-sliding";
        public const string Upload = "upload-sliding";
    }

    /// <summary>
    /// Centralized ASP.NET Core Sliding Window RateLimiter configuration and proxy-aware Client IP resolution.
    /// </summary>
    public static class RateLimitHelper
    {
        /// <summary>
        /// Resolves the real client IP address safely behind Nginx / Cloud Run reverse proxies.
        /// Uses X-Real-IP / first X-Forwarded-For entry when the direct connection comes from loopback or private proxy.
        /// </summary>
        public static string ResolveClientIp(HttpContext context)
        {
            if (context == null) return "unknown";

            var remoteIp = context.Connection.RemoteIpAddress;
            bool isFromTrustedProxy = remoteIp == null || IsLoopbackOrPrivate(remoteIp);

            if (isFromTrustedProxy)
            {
                // Prefer Nginx X-Real-IP if valid IP
                var xRealIp = context.Request.Headers["X-Real-IP"].FirstOrDefault()?.Trim();
                if (!string.IsNullOrEmpty(xRealIp) && IPAddress.TryParse(xRealIp, out var parsedReal))
                {
                    return parsedReal.IsIPv4MappedToIPv6 ? parsedReal.MapToIPv4().ToString() : parsedReal.ToString();
                }

                // Fallback to leftmost valid IP in X-Forwarded-For
                var xff = context.Request.Headers["X-Forwarded-For"].FirstOrDefault();
                if (!string.IsNullOrWhiteSpace(xff))
                {
                    var first = xff.Split(',', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.Trim();
                    if (!string.IsNullOrEmpty(first) && IPAddress.TryParse(first, out var parsedXff))
                    {
                        return parsedXff.IsIPv4MappedToIPv6 ? parsedXff.MapToIPv4().ToString() : parsedXff.ToString();
                    }
                }
            }

            if (remoteIp != null)
            {
                return remoteIp.IsIPv4MappedToIPv6 ? remoteIp.MapToIPv4().ToString() : remoteIp.ToString();
            }

            return "unknown";
        }

        private static bool IsLoopbackOrPrivate(IPAddress ip)
        {
            if (IPAddress.IsLoopback(ip)) return true;
            if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
            if (ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork)
            {
                var bytes = ip.GetAddressBytes();
                // 10.0.0.0/8, 172.16.0.0/12 (Docker bridge), 192.168.0.0/16
                if (bytes[0] == 10) return true;
                if (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) return true;
                if (bytes[0] == 192 && bytes[1] == 168) return true;
            }
            return false;
        }

        public static RateLimitPartition<string> CreateSlidingWindowPartition(
            HttpContext context,
            string policyName,
            int permitLimit,
            int windowSeconds = 60,
            int segmentsPerWindow = 4)
        {
            var clientIp = ResolveClientIp(context);
            var partitionKey = $"{policyName}:{clientIp}";
            return RateLimitPartition.GetSlidingWindowLimiter(partitionKey, _ => new SlidingWindowRateLimiterOptions
            {
                PermitLimit = permitLimit,
                Window = TimeSpan.FromSeconds(windowSeconds),
                SegmentsPerWindow = segmentsPerWindow,
                QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
                QueueLimit = 0,
                AutoReplenishment = true
            });
        }

        public static IServiceCollection AddViriyahRateLimiting(this IServiceCollection services, IConfiguration? configuration = null)
        {
            int loginLimit = configuration?.GetValue<int?>("RateLimiting:LoginPerMinute") ?? 10;
            int forgotLimit = configuration?.GetValue<int?>("RateLimiting:ForgotPasswordPerMinute") ?? 5;
            int enquiryLimit = configuration?.GetValue<int?>("RateLimiting:EnquiryPerMinute") ?? 10;
            int uploadLimit = configuration?.GetValue<int?>("RateLimiting:UploadPerMinute") ?? 10;
            int windowSec = configuration?.GetValue<int?>("RateLimiting:WindowSeconds") ?? 60;
            int segments = configuration?.GetValue<int?>("RateLimiting:SegmentsPerWindow") ?? 4;

            services.AddRateLimiter(options =>
            {
                options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

                options.AddPolicy(RateLimitPolicies.Login, httpContext =>
                    CreateSlidingWindowPartition(httpContext, RateLimitPolicies.Login, loginLimit, windowSec, segments));

                options.AddPolicy(RateLimitPolicies.ForgotPassword, httpContext =>
                    CreateSlidingWindowPartition(httpContext, RateLimitPolicies.ForgotPassword, forgotLimit, windowSec, segments));

                options.AddPolicy(RateLimitPolicies.Enquiry, httpContext =>
                    CreateSlidingWindowPartition(httpContext, RateLimitPolicies.Enquiry, enquiryLimit, windowSec, segments));

                options.AddPolicy(RateLimitPolicies.Upload, httpContext =>
                    CreateSlidingWindowPartition(httpContext, RateLimitPolicies.Upload, uploadLimit, windowSec, segments));

                options.OnRejected = async (context, cancellationToken) =>
                {
                    var retryAfterSec = 60;
                    if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
                    {
                        retryAfterSec = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds));
                    }

                    context.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
                    context.HttpContext.Response.Headers["Retry-After"] = retryAfterSec.ToString();
                    context.HttpContext.Response.ContentType = "application/json; charset=utf-8";

                    var clientIp = ResolveClientIp(context.HttpContext);
                    Serilog.Log.Warning(
                        "Rate limit exceeded (429) for IP {ClientIp} on {Method} {Path} (Retry-After: {RetryAfter}s)",
                        clientIp,
                        context.HttpContext.Request.Method,
                        context.HttpContext.Request.Path,
                        retryAfterSec);

                    await context.HttpContext.Response.WriteAsJsonAsync(new
                    {
                        message = $"คุณทำรายการถี่เกินไป กรุณารอ {retryAfterSec} วินาทีแล้วลองใหม่อีกครั้ง",
                        retryAfterSeconds = retryAfterSec
                    }, cancellationToken);
                };
            });

            return services;
        }
    }
}
