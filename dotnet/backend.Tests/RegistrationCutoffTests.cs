using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;
using Xunit;
using backend.Controllers;
using backend.Models;
using backend.Repositories;
using backend.Services;

namespace backend.Tests
{
    public class RegistrationCutoffTests
    {
        private sealed class StubWebHostEnvironment : IWebHostEnvironment
        {
            public string EnvironmentName { get; set; } = "Production";
            public string ApplicationName { get; set; } = "backend";
            public string WebRootPath { get; set; } = "";
            public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
            public string ContentRootPath { get; set; } = "";
            public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
        }

        private static readonly JsonSerializerOptions CamelJsonOptions = new()
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase
        };

        private static JsonElement ToJsonElement(object? value)
        {
            var json = JsonSerializer.Serialize(value, CamelJsonOptions);
            return JsonDocument.Parse(json).RootElement;
        }

        private static RegistrationController CreateRegistrationController(IRegisterRepository repo)
        {
            return new RegistrationController(repo)
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new DefaultHttpContext()
                }
            };
        }

        private static Register BuildRegistrationDto(
            string nationId,
            int courseId,
            int? trainingDateId = null,
            string? selectedSubjects = null)
        {
            return new Register
            {
                NationalId = nationId,
                TitleTh = "นาย",
                FirstNameTh = "ทดสอบ",
                LastNameTh = $"ผู้สมัคร{nationId[^3..]}",
                Phone = "0812345678",
                Email = $"cutoff{nationId[^4..]}@viriyah.co.th",
                CourseType = courseId.ToString(),
                TrainingDate = trainingDateId?.ToString(),
                SelectedSubjects = selectedSubjects,
                PdpaConsent = "true",
                ConsentVersion = "v1.0"
            };
        }

        [Fact]
        public async Task DefaultAdvanceDays_Is30_AndConfigControllerValidatesAndUpdatesValue()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var cfgController = new ConfigController(db, new StubWebHostEnvironment())
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new DefaultHttpContext
                    {
                        User = new System.Security.Claims.ClaimsPrincipal(
                            new System.Security.Claims.ClaimsIdentity(new[]
                            {
                                new System.Security.Claims.Claim(System.Security.Claims.ClaimTypes.Name, "admin1"),
                                new System.Security.Claims.Claim(System.Security.Claims.ClaimTypes.Role, "Admin")
                            }, "TestAuth"))
                    }
                }
            };

            // 1. Default without explicit DB row is 30
            Assert.Equal(30, await RegistrationCutoffHelper.GetAdvanceDaysAsync(db));

            // GetAllConfigs seeds RENEW_COURSE_EXPIRY_DAYS_ADVANCE = "30"
            var allRes = Assert.IsType<OkObjectResult>(await cfgController.GetAllConfigs());
            var allJson = ToJsonElement(allRes.Value);
            var advItem = allJson.EnumerateArray().First(x => x.GetProperty("key").GetString() == RegistrationCutoffHelper.ConfigKey);
            Assert.Equal("30", advItem.GetProperty("value").GetString());
            Assert.Equal("30", advItem.GetProperty("defaultValue").GetString());

            // system-info returns registrationAdvanceDays = 30
            var infoRes = Assert.IsType<OkObjectResult>(await cfgController.GetSystemInfo());
            Assert.Equal(30, ToJsonElement(infoRes.Value).GetProperty("registrationAdvanceDays").GetInt32());

            // 2. Reject invalid values: -1, "abc", 400
            foreach (var badVal in new[] { "-1", "abc", "400", "" })
            {
                var badRes = await cfgController.UpdateConfigs(new Dictionary<string, string>
                {
                    [RegistrationCutoffHelper.ConfigKey] = badVal
                });
                var badObj = Assert.IsType<BadRequestObjectResult>(badRes);
                Assert.Equal(400, badObj.StatusCode);
            }

            // 3. Valid update to 14 then 0
            Assert.IsType<OkObjectResult>(await cfgController.UpdateConfigs(new Dictionary<string, string>
            {
                [RegistrationCutoffHelper.ConfigKey] = "14"
            }));
            Assert.Equal(14, await RegistrationCutoffHelper.GetAdvanceDaysAsync(db));
            var info14 = Assert.IsType<OkObjectResult>(await cfgController.GetSystemInfo());
            Assert.Equal(14, ToJsonElement(info14.Value).GetProperty("registrationAdvanceDays").GetInt32());

            Assert.IsType<OkObjectResult>(await cfgController.UpdateConfigs(new Dictionary<string, string>
            {
                [RegistrationCutoffHelper.ConfigKey] = "0"
            }));
            Assert.Equal(0, await RegistrationCutoffHelper.GetAdvanceDaysAsync(db));
            var info0 = Assert.IsType<OkObjectResult>(await cfgController.GetSystemInfo());
            Assert.Equal(0, ToJsonElement(info0.Value).GetProperty("registrationAdvanceDays").GetInt32());
        }

        [Fact]
        public async Task CourseListingEndpoints_FilterAndFlagClosedRounds_ForBothBasicAndRenew4()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var today = RegistrationCutoffHelper.GetBangkokToday();

            db.RenewPillars.Add(new MstRenewPillar { Id = 1, Name = "Pillar 1", DisplayOrder = 1 });
            db.RenewCourses.Add(new MstRenewCourse { Id = 101, Name = "วิชาทดสอบ Cutoff", DefaultPillarId = 1, DisplayOrder = 1 });

            // Dates relative to Bangkok today (default X = 30):
            // id 1: today + 30 => OPEN (boundary inclusive)
            // id 2: today + 29 => CLOSED (upcoming but < 30 days)
            // id 3: today - 1  => CLOSED (past)
            db.RenewDates.AddRange(
                new MstRenewDate { Id = 1, CourseDateDisplay = "เปิดพอดี 30 วัน", CourseDate = today.AddDays(30), DisplayOrder = 1 },
                new MstRenewDate { Id = 2, CourseDateDisplay = "ปิดแล้ว 29 วัน", CourseDate = today.AddDays(29), DisplayOrder = 2 },
                new MstRenewDate { Id = 3, CourseDateDisplay = "ผ่านมาแล้ว", CourseDate = today.AddDays(-1), DisplayOrder = 3 }
            );

            db.RenewBasics.AddRange(
                new MstRenewBasic { Id = 1, CourseName = "หลักสูตรเปิด 30 วัน", AgentType = "agent", DateId = 1 },
                new MstRenewBasic { Id = 2, CourseName = "หลักสูตรปิด 29 วัน", AgentType = "agent", DateId = 2 },
                new MstRenewBasic { Id = 3, CourseName = "หลักสูตรผ่านมาแล้ว", AgentType = "agent", DateId = 3 },
                new MstRenewBasic { Id = 9, CourseName = "ขอต่ออายุ 4+", AgentType = "agent", DateId = null }
            );

            db.RenewOthers.AddRange(
                new MstRenewOther { Id = 11, PillarId = 1, DateId = 1, SubjectId = 101, DisplayOrder = 1 },
                new MstRenewOther { Id = 12, PillarId = 1, DateId = 2, SubjectId = 101, DisplayOrder = 2 },
                new MstRenewOther { Id = 13, PillarId = 1, DateId = 3, SubjectId = 101, DisplayOrder = 3 }
            );
            await db.SaveChangesAsync();

            var md = new MasterDataController(db);
            var rb = new RenewBasicController(db);
            var rd = new RenewDataController(db);

            // 1. MasterDataController.GetRenewCourses default (all=false, includeClosedUpcoming=false)
            var basicDefault = ToJsonElement(Assert.IsType<OkObjectResult>(await md.GetRenewCourses("agent")).Value)
                .EnumerateArray().ToList();
            Assert.Equal(new[] { 1, 9 }, basicDefault.Select(x => x.GetProperty("id").GetInt32()).OrderBy(x => x).ToArray());
            Assert.False(basicDefault.First(x => x.GetProperty("id").GetInt32() == 1).GetProperty("isRegistrationClosed").GetBoolean());
            Assert.False(basicDefault.First(x => x.GetProperty("id").GetInt32() == 9).GetProperty("isRegistrationClosed").GetBoolean());

            // 2. MasterDataController.GetRenewCourses with includeClosedUpcoming=true (hides past, keeps upcoming closed flagged)
            var basicUpcoming = ToJsonElement(Assert.IsType<OkObjectResult>(await md.GetRenewCourses("agent", includeClosedUpcoming: true)).Value)
                .EnumerateArray().ToList();
            Assert.Equal(new[] { 1, 2, 9 }, basicUpcoming.Select(x => x.GetProperty("id").GetInt32()).OrderBy(x => x).ToArray());
            Assert.False(basicUpcoming.First(x => x.GetProperty("id").GetInt32() == 1).GetProperty("isRegistrationClosed").GetBoolean());
            Assert.True(basicUpcoming.First(x => x.GetProperty("id").GetInt32() == 2).GetProperty("isRegistrationClosed").GetBoolean());
            Assert.Equal(30, basicUpcoming.First(x => x.GetProperty("id").GetInt32() == 2).GetProperty("advanceDays").GetInt32());

            // 3. MasterDataController.GetRenewCourses with all=true (returns all including past)
            var basicAll = ToJsonElement(Assert.IsType<OkObjectResult>(await md.GetRenewCourses("agent", all: true)).Value)
                .EnumerateArray().ToList();
            Assert.Equal(4, basicAll.Count);
            Assert.True(basicAll.First(x => x.GetProperty("id").GetInt32() == 3).GetProperty("isRegistrationClosed").GetBoolean());

            // 4. MasterDataController.GetRenewOtherCourses
            var otherDefault = ToJsonElement(Assert.IsType<OkObjectResult>(await md.GetRenewOtherCourses()).Value)
                .EnumerateArray().ToList();
            Assert.Single(otherDefault);
            Assert.Equal(11, otherDefault[0].GetProperty("id").GetInt32());
            Assert.False(otherDefault[0].GetProperty("isRegistrationClosed").GetBoolean());

            var otherUpcoming = ToJsonElement(Assert.IsType<OkObjectResult>(await md.GetRenewOtherCourses(includeClosedUpcoming: true)).Value)
                .EnumerateArray().ToList();
            Assert.Equal(new[] { 11, 12 }, otherUpcoming.Select(x => x.GetProperty("id").GetInt32()).OrderBy(x => x).ToArray());
            Assert.True(otherUpcoming.First(x => x.GetProperty("id").GetInt32() == 12).GetProperty("isRegistrationClosed").GetBoolean());

            // 5. RenewBasicController.GetAll
            var rbDefault = ToJsonElement(Assert.IsType<OkObjectResult>(await rb.GetAll()).Value)
                .EnumerateArray().ToList();
            Assert.Equal(new[] { 1, 9 }, rbDefault.Select(x => x.GetProperty("id").GetInt32()).OrderBy(x => x).ToArray());

            // 6. RenewDataController.GetRenewDates
            var rdDefault = ToJsonElement(Assert.IsType<OkObjectResult>(await rd.GetRenewDates()).Value)
                .EnumerateArray().ToList();
            Assert.Single(rdDefault);
            Assert.Equal(1, rdDefault[0].GetProperty("id").GetInt32());
        }

        [Fact]
        public async Task RegistrationController_RejectsClosedBasicAndRenew4Rounds_AndAllowsAfterLoweringX()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var today = RegistrationCutoffHelper.GetBangkokToday();

            db.RenewPillars.Add(new MstRenewPillar { Id = 1, Name = "Pillar 1", DisplayOrder = 1 });
            db.RenewCourses.Add(new MstRenewCourse { Id = 201, Name = "วิชาเลือก Cutoff", DefaultPillarId = 1, DisplayOrder = 1 });

            db.RenewDates.AddRange(
                new MstRenewDate { Id = 10, CourseDateDisplay = "อีก 29 วัน", CourseDate = today.AddDays(29), DisplayOrder = 1 },
                new MstRenewDate { Id = 11, CourseDateDisplay = "อีก 30 วัน", CourseDate = today.AddDays(30), DisplayOrder = 2 },
                new MstRenewDate { Id = 12, CourseDateDisplay = "อีก 10 วัน", CourseDate = today.AddDays(10), DisplayOrder = 3 }
            );

            db.RenewBasics.AddRange(
                new MstRenewBasic { Id = 2, CourseName = "ขอต่อตัวแทน 1 (29 วัน)", AgentType = "agent", DateId = 10 },
                new MstRenewBasic { Id = 3, CourseName = "ขอต่อตัวแทน 2 (30 วัน)", AgentType = "agent", DateId = 11 },
                new MstRenewBasic { Id = 9, CourseName = "ขอต่ออายุ 4+", AgentType = "agent", DateId = null }
            );

            db.RenewOthers.AddRange(
                new MstRenewOther { Id = 50, PillarId = 1, DateId = 10, SubjectId = 201, DisplayOrder = 1 },
                new MstRenewOther { Id = 51, PillarId = 1, DateId = 11, SubjectId = 201, DisplayOrder = 2 },
                new MstRenewOther { Id = 52, PillarId = 1, DateId = 12, SubjectId = 201, DisplayOrder = 3 }
            );
            await db.SaveChangesAsync();

            var repo = new RegisterRepository(db);
            var controller = CreateRegistrationController(repo);

            // Under default 30 days:
            // 1. Basic course 29 days away -> 400 REGISTRATION_CLOSED
            var basicFail = Assert.IsType<BadRequestObjectResult>(
                await controller.Create(BuildRegistrationDto("1100500900001", courseId: 2, trainingDateId: 10)));
            Assert.Equal(400, basicFail.StatusCode);
            var basicFailJson = ToJsonElement(basicFail.Value);
            Assert.Equal("REGISTRATION_CLOSED", basicFailJson.GetProperty("code").GetString());
            Assert.Equal(30, basicFailJson.GetProperty("advanceDays").GetInt32());

            // 2. Renew 4+ subject 29 days away -> 400 REGISTRATION_CLOSED
            var renew4Fail = Assert.IsType<BadRequestObjectResult>(
                await controller.Create(BuildRegistrationDto("1100500900002", courseId: 9, selectedSubjects: "50")));
            Assert.Equal(400, renew4Fail.StatusCode);
            Assert.Equal("REGISTRATION_CLOSED", ToJsonElement(renew4Fail.Value).GetProperty("code").GetString());

            // 3. Basic course exactly 30 days away -> 201 Created
            var basicOk = Assert.IsType<CreatedAtActionResult>(
                await controller.Create(BuildRegistrationDto("1100500900003", courseId: 3, trainingDateId: 11)));
            Assert.Equal(201, basicOk.StatusCode);

            // 4. Renew 4+ subject exactly 30 days away -> 201 Created
            var renew4Ok = Assert.IsType<CreatedAtActionResult>(
                await controller.Create(BuildRegistrationDto("1100500900004", courseId: 9, selectedSubjects: "51")));
            Assert.Equal(201, renew4Ok.StatusCode);

            // Lower X to 7 days via SysConfigs: round 10 days away becomes OPEN
            db.SysConfigs.Add(new SysConfig
            {
                Key = RegistrationCutoffHelper.ConfigKey,
                Value = "7",
                Group = "schedule",
                DefaultValue = "30"
            });
            await db.SaveChangesAsync();

            var renew4AfterLowering = Assert.IsType<CreatedAtActionResult>(
                await controller.Create(BuildRegistrationDto("1100500900005", courseId: 9, selectedSubjects: "52")));
            Assert.Equal(201, renew4AfterLowering.StatusCode);
        }

        [Fact]
        public async Task DefaultActiveWindow_FollowsJan15OrToday_AndClosesXDaysBeforeCourseDate_CappedAtDec31()
        {
            // 1. Adding a 2027 course before Jan 15, 2027 (today = 2026-12-09, courseDate = 2027-06-15, X = 30)
            var (start1, end1) = RegistrationCutoffHelper.GetDefaultActiveWindow(
                new DateTime(2027, 6, 15),
                advanceDays: 30,
                referenceToday: new DateTime(2026, 12, 9));
            Assert.Equal(new DateTime(2027, 1, 15, 0, 0, 0), start1);
            Assert.Equal(new DateTime(2027, 5, 16, 23, 59, 0), end1);

            // 2. Adding a 2026 course after Jan 15, 2026 (today = 2026-03-10, courseDate = 2026-06-15, X = 30)
            var (start2, end2) = RegistrationCutoffHelper.GetDefaultActiveWindow(
                new DateTime(2026, 6, 15),
                advanceDays: 30,
                referenceToday: new DateTime(2026, 3, 10));
            Assert.Equal(new DateTime(2026, 3, 10, 0, 0, 0), start2);
            Assert.Equal(new DateTime(2026, 5, 16, 23, 59, 0), end2);

            // 3. Late-December course with X = 0 capped at Dec 31, 2026 23:59
            var (start3, end3) = RegistrationCutoffHelper.GetDefaultActiveWindow(
                new DateTime(2026, 12, 31),
                advanceDays: 0,
                referenceToday: new DateTime(2026, 12, 9));
            Assert.Equal(new DateTime(2026, 12, 9, 0, 0, 0), start3);
            Assert.Equal(new DateTime(2026, 12, 31, 23, 59, 0), end3);

            // 4. CreateRenewDate populates default StartActiveDatetime and EndActiveDatetime when omitted
            using var factory = new TestDbFactory();
            var db = factory.Context;
            db.SysConfigs.Add(new SysConfig
            {
                Key = RegistrationCutoffHelper.ConfigKey,
                Value = "14",
                Group = "schedule",
                DefaultValue = "30"
            });
            await db.SaveChangesAsync();

            var renewCtrl = new RenewDataController(db)
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new DefaultHttpContext
                    {
                        User = new System.Security.Claims.ClaimsPrincipal(
                            new System.Security.Claims.ClaimsIdentity(new[]
                            {
                                new System.Security.Claims.Claim(System.Security.Claims.ClaimTypes.Name, "admin1"),
                                new System.Security.Claims.Claim(System.Security.Claims.ClaimTypes.Role, "Admin")
                            }, "TestAuth"))
                    }
                }
            };

            var futureDate = RegistrationCutoffHelper.GetBangkokToday().AddDays(60);
            var (expectedStart, expectedEnd) = RegistrationCutoffHelper.GetDefaultActiveWindow(futureDate, 14);
            var createRes = Assert.IsType<OkObjectResult>(await renewCtrl.CreateRenewDate(new MstRenewDate
            {
                CourseDateDisplay = "ทดสอบอัตโนมัติ",
                CourseDate = futureDate,
                Status = "active",
                DisplayOrder = 1,
                IsActiveBackend = true,
                IsActiveFrontend = true
            }));
            Assert.Equal(200, createRes.StatusCode);

            var saved = await db.RenewDates.FirstAsync(d => d.CourseDateDisplay == "ทดสอบอัตโนมัติ");
            Assert.Equal(expectedStart, saved.StartActiveDatetime);
            Assert.Equal(expectedEnd, saved.EndActiveDatetime);
        }
    }
}
