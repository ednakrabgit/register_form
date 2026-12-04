using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Xunit;
using backend.Common;
using backend.Controllers;

namespace backend.Tests
{
    public class RateLimitTests
    {
        [Fact]
        public void ResolveClientIp_BehindLoopbackNginx_PrefersXRealIpThenLeftmostXff()
        {
            // X-Real-IP from Nginx on 127.0.0.1
            var ctx1 = new DefaultHttpContext();
            ctx1.Connection.RemoteIpAddress = IPAddress.Loopback;
            ctx1.Request.Headers["X-Real-IP"] = "203.0.113.42";
            ctx1.Request.Headers["X-Forwarded-For"] = "198.51.100.1, 10.0.0.1";
            Assert.Equal("203.0.113.42", RateLimitHelper.ResolveClientIp(ctx1));

            // X-Forwarded-For leftmost IP when X-Real-IP absent (Docker bridge 172.18.0.2)
            var ctx2 = new DefaultHttpContext();
            ctx2.Connection.RemoteIpAddress = IPAddress.Parse("172.18.0.2");
            ctx2.Request.Headers["X-Forwarded-For"] = "198.51.100.99, 172.18.0.1";
            Assert.Equal("198.51.100.99", RateLimitHelper.ResolveClientIp(ctx2));
        }

        [Fact]
        public void ResolveClientIp_DirectPublicClient_IgnoresSpoofedForwardedHeaders()
        {
            var ctx = new DefaultHttpContext();
            ctx.Connection.RemoteIpAddress = IPAddress.Parse("198.51.100.7");
            ctx.Request.Headers["X-Real-IP"] = "1.2.3.4";
            ctx.Request.Headers["X-Forwarded-For"] = "5.6.7.8";

            Assert.Equal("198.51.100.7", RateLimitHelper.ResolveClientIp(ctx));
        }

        [Fact]
        public void ResolveClientIp_MapsIpv4MappedIpv6ToIpv4()
        {
            var ctx = new DefaultHttpContext();
            ctx.Connection.RemoteIpAddress = IPAddress.Parse("::ffff:203.0.113.5");
            Assert.Equal("203.0.113.5", RateLimitHelper.ResolveClientIp(ctx));
        }

        [Fact]
        public void SlidingWindowPartition_EnforcesLimitPerIpAndIsolatesOtherIps()
        {
            var limiter = PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
                RateLimitHelper.CreateSlidingWindowPartition(ctx, RateLimitPolicies.ForgotPassword, permitLimit: 5, windowSeconds: 60, segmentsPerWindow: 4));

            var ipA = new DefaultHttpContext();
            ipA.Connection.RemoteIpAddress = IPAddress.Loopback;
            ipA.Request.Headers["X-Real-IP"] = "203.0.113.10";

            var ipB = new DefaultHttpContext();
            ipB.Connection.RemoteIpAddress = IPAddress.Loopback;
            ipB.Request.Headers["X-Real-IP"] = "203.0.113.20";

            // First 5 requests from IP A must succeed
            for (int i = 0; i < 5; i++)
            {
                using var lease = limiter.AttemptAcquire(ipA);
                Assert.True(lease.IsAcquired, $"Request #{i + 1} from IP A should be allowed");
            }

            // 6th request from IP A must be rejected
            using (var rejected = limiter.AttemptAcquire(ipA))
            {
                Assert.False(rejected.IsAcquired);
                if (rejected.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
                {
                    Assert.True(retryAfter.TotalSeconds > 0);
                }
            }

            // IP B must NOT be affected by IP A's rate limit
            using (var leaseB = limiter.AttemptAcquire(ipB))
            {
                Assert.True(leaseB.IsAcquired);
            }
        }

        [Fact]
        public void Controllers_HaveExpectedEnableRateLimitingAttributes()
        {
            var loginAttr = typeof(AuthController)
                .GetMethod(nameof(AuthController.Login))!
                .GetCustomAttribute<EnableRateLimitingAttribute>();
            Assert.NotNull(loginAttr);
            Assert.Equal(RateLimitPolicies.Login, loginAttr!.PolicyName);

            var forgotAttr = typeof(AuthController)
                .GetMethod(nameof(AuthController.ForgotPassword))!
                .GetCustomAttribute<EnableRateLimitingAttribute>();
            Assert.NotNull(forgotAttr);
            Assert.Equal(RateLimitPolicies.ForgotPassword, forgotAttr!.PolicyName);

            var resetAttr = typeof(AuthController)
                .GetMethod(nameof(AuthController.ResetPassword))!
                .GetCustomAttribute<EnableRateLimitingAttribute>();
            Assert.NotNull(resetAttr);
            Assert.Equal(RateLimitPolicies.ForgotPassword, resetAttr!.PolicyName);

            var enquiryAttr = typeof(EnquiryController)
                .GetCustomAttribute<EnableRateLimitingAttribute>();
            Assert.NotNull(enquiryAttr);
            Assert.Equal(RateLimitPolicies.Enquiry, enquiryAttr!.PolicyName);

            var uploadAttr = typeof(UploadController)
                .GetCustomAttribute<EnableRateLimitingAttribute>();
            Assert.NotNull(uploadAttr);
            Assert.Equal(RateLimitPolicies.Upload, uploadAttr!.PolicyName);
        }
    }
}
