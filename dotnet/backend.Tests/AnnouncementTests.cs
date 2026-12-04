using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Xunit;
using backend.Controllers;
using backend.Models;

namespace backend.Tests
{
    public class AnnouncementTests
    {
        private static JsonElement ToJsonElement(object? value)
        {
            var json = JsonSerializer.Serialize(value, new JsonSerializerOptions
            {
                PropertyNamingPolicy = JsonNamingPolicy.CamelCase
            });
            return JsonDocument.Parse(json).RootElement;
        }

        private static ControllerContext BuildContext(string role, string username = "admin1", string? allowedBranches = null)
        {
            var claims = new List<Claim>
            {
                new Claim(ClaimTypes.Name, username),
                new Claim(ClaimTypes.Role, role)
            };
            if (!string.IsNullOrEmpty(allowedBranches))
                claims.Add(new Claim("AllowedBranchIds", allowedBranches));

            return new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(claims, "TestAuth"))
                }
            };
        }

        [Fact]
        public async Task CreateAnnouncement_EnforcesAdminOnly_AndValidatesScheduleAndUrls()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            // Branch manager cannot create -> 403
            var bmCtrl = new AnnouncementController(db)
            {
                ControllerContext = BuildContext("branch.manager", "bm1", "1")
            };
            var bmRes = Assert.IsType<ObjectResult>(await bmCtrl.CreateAnnouncement(new AnnouncementController.UpsertAnnouncementRequest
            {
                Title = "Test",
                Message = "Blocked"
            }));
            Assert.Equal(403, bmRes.StatusCode);

            var admCtrl = new AnnouncementController(db)
            {
                ControllerContext = BuildContext("Admin", "super1")
            };

            // Unsafe javascript: URL -> 400
            Assert.IsType<BadRequestObjectResult>(await admCtrl.CreateAnnouncement(new AnnouncementController.UpsertAnnouncementRequest
            {
                Title = "XSS Attempt",
                Message = "Bad URL",
                LinkUrl = "javascript:alert(1)"
            }));

            // EndAt before StartAt -> 400
            Assert.IsType<BadRequestObjectResult>(await admCtrl.CreateAnnouncement(new AnnouncementController.UpsertAnnouncementRequest
            {
                Title = "Bad Window",
                Message = "Invalid dates",
                StartAt = DateTime.UtcNow.AddDays(5),
                EndAt = DateTime.UtcNow.AddDays(1)
            }));

            // Valid Urgent creation -> 200
            var okRes = Assert.IsType<OkObjectResult>(await admCtrl.CreateAnnouncement(new AnnouncementController.UpsertAnnouncementRequest
            {
                Title = "Zoom Link Update",
                Message = "กรุณาเข้าห้องอบรมเวลา 09:00 น.",
                Severity = "urgent",
                Audiences = new List<string> { "public", "applicant" },
                LinkUrl = "https://zoom.us/j/123456789",
                LinkLabel = "เข้า Zoom",
                IsDismissible = false
            }));

            var json = ToJsonElement(okRes.Value);
            Assert.Equal("Urgent", json.GetProperty("severity").GetString());
            Assert.Equal("Active", json.GetProperty("runtimeStatus").GetString());
            Assert.False(json.GetProperty("isDismissible").GetBoolean());
        }

        [Fact]
        public async Task GetActiveAnnouncements_FiltersByWindowAudienceAndSeverityOrder()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var now = DateTime.UtcNow;

            db.SystemAnnouncements.AddRange(
                new SystemAnnouncement
                {
                    Title = "Info For Branch Managers",
                    Message = "ตรวจเอกสารก่อนวันศุกร์",
                    Severity = "Info",
                    TargetAudience = "branch_manager",
                    StartAt = now.AddHours(-1),
                    EndAt = now.AddHours(5),
                    IsActive = true,
                    UpdatedAt = now
                },
                new SystemAnnouncement
                {
                    Title = "Urgent Public Notice",
                    Message = "เลื่อนรอบอบรมวันที่ 10",
                    Severity = "Urgent",
                    TargetAudience = "public,applicant",
                    StartAt = now.AddHours(-2),
                    EndAt = now.AddHours(2),
                    IsActive = true,
                    UpdatedAt = now.AddMinutes(-10)
                },
                new SystemAnnouncement
                {
                    Title = "Future Scheduled",
                    Message = "ยังไม่ถึงเวลา",
                    Severity = "Warning",
                    TargetAudience = "public",
                    StartAt = now.AddDays(2),
                    IsActive = true
                },
                new SystemAnnouncement
                {
                    Title = "Expired Notice",
                    Message = "หมดอายุแล้ว",
                    Severity = "Urgent",
                    TargetAudience = "public",
                    EndAt = now.AddHours(-1),
                    IsActive = true
                },
                new SystemAnnouncement
                {
                    Title = "Disabled Notice",
                    Message = "ปิดอยู่",
                    Severity = "Urgent",
                    TargetAudience = "branch_manager",
                    IsActive = false
                }
            );
            await db.SaveChangesAsync();

            var anonCtrl = new AnnouncementController(db);

            // Audience = public -> only Urgent Public Notice
            var pubRes = Assert.IsType<OkObjectResult>(await anonCtrl.GetActiveAnnouncements("public"));
            var pubJson = ToJsonElement(pubRes.Value);
            Assert.Equal(1, pubJson.GetArrayLength());
            Assert.Equal("Urgent Public Notice", pubJson[0].GetProperty("title").GetString());

            // Audience = branch_manager -> only Info For Branch Managers
            var bmRes = Assert.IsType<OkObjectResult>(await anonCtrl.GetActiveAnnouncements("branch_manager"));
            var bmJson = ToJsonElement(bmRes.Value);
            Assert.Equal(1, bmJson.GetArrayLength());
            Assert.Equal("Info For Branch Managers", bmJson[0].GetProperty("title").GetString());

            // All audiences -> sorted Urgent first then Info
            var allRes = Assert.IsType<OkObjectResult>(await anonCtrl.GetActiveAnnouncements(null));
            var allJson = ToJsonElement(allRes.Value);
            Assert.Equal(2, allJson.GetArrayLength());
            Assert.Equal("Urgent", allJson[0].GetProperty("severity").GetString());
            Assert.Equal("Info", allJson[1].GetProperty("severity").GetString());
        }

        [Fact]
        public async Task ToggleUpdateDeleteAnnouncement_UpdatesAndCleansUp()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var admCtrl = new AnnouncementController(db)
            {
                ControllerContext = BuildContext("Superadmin", "root")
            };

            var createRes = Assert.IsType<OkObjectResult>(await admCtrl.CreateAnnouncement(new AnnouncementController.UpsertAnnouncementRequest
            {
                Title = "OIC Criteria 2569",
                Message = "เกณฑ์ใหม่",
                Severity = "Warning",
                Audiences = new List<string> { "applicant" }
            }));
            int id = ToJsonElement(createRes.Value).GetProperty("id").GetInt32();

            // Toggle off -> Inactive
            var togRes = Assert.IsType<OkObjectResult>(await admCtrl.ToggleAnnouncement(id));
            var togJson = ToJsonElement(togRes.Value);
            Assert.False(togJson.GetProperty("isActive").GetBoolean());
            Assert.Equal("Inactive", togJson.GetProperty("runtimeStatus").GetString());

            // Update
            var updRes = Assert.IsType<OkObjectResult>(await admCtrl.UpdateAnnouncement(id, new AnnouncementController.UpsertAnnouncementRequest
            {
                Title = "OIC Criteria 2569 Updated",
                Message = "ปรับปรุงรายละเอียด",
                Severity = "Info",
                Audiences = new List<string> { "public", "branch_manager" },
                IsActive = true
            }));
            var updJson = ToJsonElement(updRes.Value);
            Assert.Equal("OIC Criteria 2569 Updated", updJson.GetProperty("title").GetString());
            Assert.Equal("Active", updJson.GetProperty("runtimeStatus").GetString());

            // Delete
            Assert.IsType<OkObjectResult>(await admCtrl.DeleteAnnouncement(id));
            Assert.Empty(db.SystemAnnouncements.ToList());
        }
    }
}
