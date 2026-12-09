using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using ClosedXML.Excel;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Xunit;
using backend.Controllers;
using backend.Models;
using backend.Services;

namespace backend.Tests
{
    public class BranchRadarAndOicBatchTests
    {
        private static JsonElement ToJsonElement(object? value)
        {
            var json = JsonSerializer.Serialize(value, new JsonSerializerOptions
            {
                PropertyNamingPolicy = JsonNamingPolicy.CamelCase
            });
            return JsonDocument.Parse(json).RootElement;
        }

        private static ControllerContext BuildContext(string role, string username = "admin1", int? userId = null, string? allowedBranches = null)
        {
            var claims = new List<Claim>
            {
                new Claim(ClaimTypes.Name, username),
                new Claim(ClaimTypes.Role, role)
            };
            if (userId.HasValue) claims.Add(new Claim(ClaimTypes.NameIdentifier, userId.Value.ToString()));
            if (!string.IsNullOrEmpty(allowedBranches)) claims.Add(new Claim("AllowedBranchIds", allowedBranches));

            return new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(claims, "TestAuth"))
                }
            };
        }

        private static DateTime BangkokToday()
        {
            try
            {
                var tz = TimeZoneInfo.FindSystemTimeZoneById("Asia/Bangkok");
                return TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, tz).Date;
            }
            catch
            {
                return DateTime.UtcNow.AddHours(7).Date;
            }
        }

        [Fact]
        public async Task Calendar_ComputesSeatStatusAndBranchCountsAccurately()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var today = BangkokToday();
            int y = today.Year;

            db.AgentRegions.Add(new MstAgentRegion { Id = 1, Name = "ภาคกลาง" });
            db.AgentBranches.Add(new MstAgentBranch { Id = 10, Name = "สาขา 10", RegionId = 1 });
            db.Users.Add(new User
            {
                Id = 50,
                Username = "bm10",
                PasswordHash = "x",
                Role = "branch.manager",
                AllowedBranchIds = "10",
                IsActive = true
            });

            db.RenewDates.Add(new MstRenewDate
            {
                Id = 1,
                CourseDate = new DateTime(y, 5, 20),
                CourseDateDisplay = $"20 พฤษภาคม {y + 543}",
                Status = "active",
                MaxSeats = 2,
                WaitlistEnabled = true
            });
            db.RenewDates.Add(new MstRenewDate
            {
                Id = 2,
                CourseDate = new DateTime(y, 8, 15),
                CourseDateDisplay = $"15 สิงหาคม {y + 543}",
                Status = "active",
                MaxSeats = 0,
                WaitlistEnabled = false
            });

            db.RenewPillars.Add(new MstRenewPillar { Id = 1, Name = "Pillar 1", DisplayOrder = 1 });
            db.RenewCourses.Add(new MstRenewCourse { Id = 101, Name = "ประกันภัยรถยนต์", DefaultPillarId = 1 });

            db.RenewBasics.Add(new MstRenewBasic
            {
                Id = 5,
                CourseName = "ขอรับใบอนุญาตตัวแทน",
                DateId = 1,
                AgentType = "agent",
                Status = "active",
                MaxSeats = 2,
                WaitlistEnabled = true
            });
            db.RenewOthers.Add(new MstRenewOther
            {
                Id = 201,
                PillarId = 1,
                DateId = 2,
                SubjectId = 101,
                Status = "active",
                MaxSeats = 0
            });

            db.Persons.AddRange(
                new Person { NationId = "1000000000001", FirstNameTh = "A" },
                new Person { NationId = "1000000000002", FirstNameTh = "B" },
                new Person { NationId = "1000000000003", FirstNameTh = "C" }
            );
            db.PersonAffiliations.AddRange(
                new PersonAffiliation { NationId = "1000000000001", BranchId = 10 },
                new PersonAffiliation { NationId = "1000000000002", BranchId = 20 },
                new PersonAffiliation { NationId = "1000000000003", BranchId = 10 }
            );
            db.PersonCourses.AddRange(
                new PersonCourse { NationId = "1000000000001", CourseId = 5, CourseDateId = 1, SeatStatus = "confirmed" },
                new PersonCourse { NationId = "1000000000002", CourseId = 5, CourseDateId = 1, SeatStatus = "confirmed" },
                new PersonCourse { NationId = "1000000000003", CourseId = 5, CourseDateId = 1, SeatStatus = "waitlist", WaitlistPosition = 1 }
            );
            await db.SaveChangesAsync();

            var ctrl = new BranchRadarController(db)
            {
                ControllerContext = BuildContext("branch.manager", "bm10", userId: 50, allowedBranches: "10")
            };

            var res = Assert.IsType<OkObjectResult>(await ctrl.GetCalendar(year: y));
            var json = ToJsonElement(res.Value);

            Assert.Equal(2, json.GetProperty("summary").GetProperty("totalSessions").GetInt32());
            Assert.Equal(1, json.GetProperty("summary").GetProperty("fullSessions").GetInt32());
            Assert.Equal(1, json.GetProperty("summary").GetProperty("unlimitedSessions").GetInt32());

            var sessions = json.GetProperty("sessions").EnumerateArray().ToList();
            var basicSession = sessions.Single(s => s.GetProperty("sessionType").GetString() == "basic");
            Assert.Equal("full", basicSession.GetProperty("seatStatus").GetString());
            Assert.Equal(2, basicSession.GetProperty("enrolledCount").GetInt32());
            Assert.Equal(1, basicSession.GetProperty("waitlistCount").GetInt32());
            Assert.Equal(2, basicSession.GetProperty("branchRegisteredCount").GetInt32()); // 001 and 003 belong to branch 10
        }

        [Fact]
        public async Task ExpiryRadar_RespectsBranchScope_UrgencyTiers_AndRenew4Hours()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var today = BangkokToday();

            db.AgentRegions.Add(new MstAgentRegion { Id = 1, Name = "ภาคกลาง" });
            db.AgentBranches.AddRange(
                new MstAgentBranch { Id = 10, Name = "สาขา 10", RegionId = 1 },
                new MstAgentBranch { Id = 20, Name = "สาขา 20", RegionId = 1 }
            );
            db.Users.Add(new User
            {
                Id = 60,
                Username = "bm10",
                PasswordHash = "x",
                Role = "branch.manager",
                AllowedBranchIds = "10",
                IsActive = true
            });

            db.RenewPillars.Add(new MstRenewPillar { Id = 1, Name = "Pillar 1", DisplayOrder = 1 });
            db.RenewCourses.Add(new MstRenewCourse { Id = 301, Name = "วิเคราะห์ภัยรถยนต์", DefaultPillarId = 1 });
            db.CourseCurriculums.Add(new MstCourseCurriculum
            {
                Id = 700,
                CourseType = "renew",
                CourseId = 301,
                TrainingCourseCode = "B4P1_01",
                CurriculumCode = "ตนว4642037",
                Status = "active"
            });
            db.CourseSubDetails.Add(new MstCourseSubDetail
            {
                Id = 701,
                CurriculumId = 700,
                OicCourseCode = "ตนว4164203701",
                SubCourseName = "วิเคราะห์ภัยรถยนต์",
                Hours = 3m
            });

            db.Persons.AddRange(
                new Person { NationId = "1111111111111", TitleTh = "นาย", FirstNameTh = "กมล", LastNameTh = "สาขา10" },
                new Person { NationId = "2222222222222", TitleTh = "นาง", FirstNameTh = "สมศรี", LastNameTh = "สาขา20" }
            );
            db.PersonAffiliations.AddRange(
                new PersonAffiliation { NationId = "1111111111111", BranchId = 10, RegionId = 1 },
                new PersonAffiliation { NationId = "2222222222222", BranchId = 20, RegionId = 1 }
            );
            db.PersonLicenses.AddRange(
                new PersonLicense { NationId = "1111111111111", LicenseNo = "6404001", LicenseExpiryDate = today.AddDays(20), CourseType = "ต่ออายุครั้งที่ 4" },
                new PersonLicense { NationId = "2222222222222", LicenseNo = "6404002", LicenseExpiryDate = today.AddDays(15), CourseType = "ต่ออายุครั้งที่ 4" }
            );
            db.TrainingResults.Add(new TrnTrainingResult
            {
                NationId = "1111111111111",
                TrainingCourseCode = "B4P1_01",
                TrainingCourseName = "ต่อ 4",
                TrainingStatus = "ผ่าน",
                StampDate = today.AddDays(-5)
            });
            await db.SaveChangesAsync();

            var ctrl = new BranchRadarController(db)
            {
                ControllerContext = BuildContext("branch.manager", "bm10", userId: 60, allowedBranches: "10")
            };

            var res = Assert.IsType<OkObjectResult>(await ctrl.GetExpiryRadar(windowDays: 90));
            var json = ToJsonElement(res.Value);

            Assert.Equal(1, json.GetProperty("summary").GetProperty("totalAtRisk").GetInt32());
            Assert.Equal(1, json.GetProperty("summary").GetProperty("urgent30Count").GetInt32());
            Assert.Equal(1, json.GetProperty("summary").GetProperty("incompleteRenew4Count").GetInt32());

            var items = json.GetProperty("items").EnumerateArray().ToList();
            Assert.Single(items);
            Assert.Equal("1111111111111", items[0].GetProperty("nationId").GetString());
            Assert.Equal("urgent_30", items[0].GetProperty("urgencyTier").GetString());
            Assert.Equal(3.0, items[0].GetProperty("passedHours").GetDouble());
            Assert.Equal(50.0, items[0].GetProperty("targetHours").GetDouble());
            Assert.False(items[0].GetProperty("isRenew4Complete").GetBoolean());
        }

        [Fact]
        public async Task OicBatch_ExportAndReconcile_ClassifiesBucketsAndLogsAudit()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var today = BangkokToday();

            db.AgentBranches.Add(new MstAgentBranch { Id = 1, Name = "สาขาหลัก", RegionId = 1 });
            db.CourseCurriculums.Add(new MstCourseCurriculum
            {
                Id = 800,
                CourseType = "renew",
                CourseId = 401,
                TrainingCourseCode = "A4P1_01",
                AnnouncementCode = "NLGA-2564",
                CurriculumCode = "ตว4642011",
                CourseShortName = "ตว4",
                Status = "active"
            });
            db.CourseSubDetails.Add(new MstCourseSubDetail
            {
                Id = 801,
                CurriculumId = 800,
                OicCourseCode = "ตว4164201101",
                SubCourseName = "สินไหมทดแทน",
                Hours = 3m
            });

            db.Persons.AddRange(
                new Person { NationId = "1100100010001", TitleTh = "นาย", FirstNameTh = "สมชาย", LastNameTh = "ตรงกัน" },
                new Person { NationId = "1100100010002", TitleTh = "นาง", FirstNameTh = "สมหญิง", LastNameTh = "ตกหล่น" },
                new Person { NationId = "1100100010003", TitleTh = "นาย", FirstNameTh = "วิชัย", LastNameTh = "ใบอนุญาตผิด" }
            );
            db.PersonAffiliations.AddRange(
                new PersonAffiliation { NationId = "1100100010001", BranchId = 1 },
                new PersonAffiliation { NationId = "1100100010002", BranchId = 1 },
                new PersonAffiliation { NationId = "1100100010003", BranchId = 1 }
            );
            db.TrainingResults.AddRange(
                new TrnTrainingResult { NationId = "1100100010001", TrainingCourseCode = "A4P1_01", VerifiedLicenseNo = "LIC001", TrainingStatus = "ผ่าน", TrainingDateDisplay = "10/01/2569", StampDate = today },
                new TrnTrainingResult { NationId = "1100100010002", TrainingCourseCode = "A4P1_01", VerifiedLicenseNo = "LIC002", TrainingStatus = "ผ่าน", TrainingDateDisplay = "10/01/2569", StampDate = today },
                new TrnTrainingResult { NationId = "1100100010003", TrainingCourseCode = "A4P1_01", VerifiedLicenseNo = "LIC003", TrainingStatus = "ผ่าน", TrainingDateDisplay = "10/01/2569", StampDate = today }
            );
            await db.SaveChangesAsync();

            var ctrl = new OicBatchController(db)
            {
                ControllerContext = BuildContext("Admin", "oic_admin", userId: 2)
            };

            // 1. Export Excel & check OIC fields + ExportAuditLog
            var exportRes = Assert.IsType<FileContentResult>(await ctrl.ExportOicBatch(format: "xlsx"));
            Assert.Contains("spreadsheetml", exportRes.ContentType);

            using (var wb = new XLWorkbook(new MemoryStream(exportRes.FileContents)))
            {
                var ws = wb.Worksheet("OIC_eLicensing");
                Assert.Equal("1100100010001", ws.Cell(2, 2).GetString());
                Assert.Equal("NLGA-2564", ws.Cell(2, 8).GetString());
                Assert.Equal("ตว4642011", ws.Cell(2, 9).GetString());
            }
            Assert.Equal(1, await db.ExportAuditLogs.CountAsync(x => x.ReportSource == "oic_elicensing_export"));

            // 2. Reconcile CSV (1100100010001 matched, 1100100010003 license mismatch, 1100100019999 missingInLocal, 1100100010002 missingInOic)
            var csv = string.Join("\n", new[]
            {
                "เลขประจำตัวประชาชน,ชื่อ-นามสกุล,เลขที่ใบอนุญาต,รหัสหลักสูตร,ผลการอบรม,วันที่อบรม",
                "1100100010001,นาย สมชาย ตรงกัน,LIC001,ตว4642011,ผ่าน,10/01/2569",
                "1100100010003,นาย วิชัย ใบอนุญาตผิด,LIC999,ตว4642011,ผ่าน,10/01/2569",
                "1100100019999,นางสาว มานี มีในคปภ,LIC9999,ตว4642011,ผ่าน,10/01/2569"
            });
            var csvBytes = Encoding.UTF8.GetBytes(csv);
            IFormFile formFile = new FormFile(new MemoryStream(csvBytes), 0, csvBytes.Length, "file", "oic_confirm.csv");

            var recRes = Assert.IsType<OkObjectResult>(await ctrl.ReconcileWithOicFile(formFile));
            var recJson = ToJsonElement(recRes.Value);
            var sum = recJson.GetProperty("summary");

            Assert.Equal(1, sum.GetProperty("matchedCount").GetInt32());
            Assert.Equal(1, sum.GetProperty("missingInOicCount").GetInt32());
            Assert.Equal(1, sum.GetProperty("missingInLocalCount").GetInt32());
            Assert.Equal(1, sum.GetProperty("mismatchCount").GetInt32());

            // 3. Branch manager cannot upload OIC reconcile file
            var bmCtrl = new OicBatchController(db)
            {
                ControllerContext = BuildContext("branch.manager", "bm1", userId: 9, allowedBranches: "1")
            };
            var denied = Assert.IsType<ObjectResult>(await bmCtrl.ReconcileWithOicFile(formFile));
            Assert.Equal(403, denied.StatusCode);
        }

        [Fact]
        public async Task TrainingCalendarAndSeatAllocation_CountSameNameBasicDateAndDeduplicateStampedResults()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.RenewPillars.Add(new MstRenewPillar { Id = 1, Name = "Pillar 1", DisplayOrder = 1 });
            db.RenewCourses.Add(new MstRenewCourse { Id = 2, Name = "การจัดการสินไหมทดแทน Non-Motor", DefaultPillarId = 1, DisplayOrder = 1 });

            db.RenewDates.AddRange(
                new MstRenewDate { Id = 15, CourseDateDisplay = "17 มิถุนายน 2569", CourseDate = new DateTime(2026, 6, 17), Status = "active", DisplayOrder = 1, IsActiveBackend = true, IsActiveFrontend = true },
                new MstRenewDate { Id = 38, CourseDateDisplay = "15 ธันวาคม 2569", CourseDate = new DateTime(2026, 12, 15), Status = "active", DisplayOrder = 2, IsActiveBackend = true, IsActiveFrontend = true },
                new MstRenewDate { Id = 35, CourseDateDisplay = "6 ตุลาคม 2569", CourseDate = new DateTime(2026, 10, 6), Status = "active", DisplayOrder = 3, IsActiveBackend = true, IsActiveFrontend = true }
            );

            // Two basic rows with identical CourseName pointing to different dates
            db.RenewBasics.AddRange(
                new MstRenewBasic { Id = 5, CourseName = "ขอรับใบอนุญาตเป็นนายหน้าประกันวินาศภัย", DateId = 15, AgentType = "broker", Status = "active", IsActiveBackend = true, IsActiveFrontend = true },
                new MstRenewBasic { Id = 11, CourseName = "ขอรับใบอนุญาตเป็นนายหน้าประกันวินาศภัย", DateId = 38, AgentType = "broker", Status = "active", IsActiveBackend = true, IsActiveFrontend = true }
            );

            // Renew4+ round on Oct 6
            db.RenewOthers.Add(new MstRenewOther { Id = 59, PillarId = 1, DateId = 35, SubjectId = 2, Status = "active", DisplayOrder = 1, IsActiveBackend = true, IsActiveFrontend = true });

            db.Persons.AddRange(
                new Person { NationId = "1000000000001", FirstNameTh = "A", LastNameTh = "One" },
                new Person { NationId = "1000000000002", FirstNameTh = "B", LastNameTh = "Two" },
                new Person { NationId = "1000000000003", FirstNameTh = "C", LastNameTh = "Three" },
                new Person { NationId = "1000000000004", FirstNameTh = "D", LastNameTh = "Four" }
            );

            // PersonCourses saved with CourseId = 5, CourseDateId = 38 (matches basic_11 on Dec 15!)
            db.PersonCourses.AddRange(
                new PersonCourse { NationId = "1000000000001", CourseId = 5, CourseDateId = 38, SeatStatus = "confirmed" },
                new PersonCourse { NationId = "1000000000002", CourseId = 5, CourseDateId = 38, SeatStatus = "confirmed" },
                // One trainee present in BOTH PersonCourse (RenewOtherId=59) AND TrainingResults (should count ONCE!)
                new PersonCourse { NationId = "1000000000003", CourseId = 9, RenewOtherId = 59, SeatStatus = "confirmed" }
            );

            // Stamped TrainingResults on Oct 6 (1000000000003 overlaps with PersonCourse, 1000000000004 only stamped)
            db.TrainingResults.AddRange(
                new TrnTrainingResult
                {
                    NationId = "1000000000003",
                    TrainingCourseCode = "ตนว4642037",
                    TrainingCourseName = "ตนว.4_061069",
                    SubjectNames = "การจัดการสินไหมทดแทน Non-Motor",
                    TrainingDateDisplay = "06/10/2569",
                    TrainingStatus = "ผ่าน",
                    StampDate = new DateTime(2026, 10, 6)
                },
                new TrnTrainingResult
                {
                    NationId = "1000000000004",
                    TrainingCourseCode = "ตนว4642037",
                    TrainingCourseName = "ตนว.4_061069",
                    SubjectNames = "การจัดการสินไหมทดแทน Non-Motor",
                    TrainingDateDisplay = "06/10/2569",
                    TrainingStatus = "ผ่าน",
                    StampDate = new DateTime(2026, 10, 6)
                }
            );
            await db.SaveChangesAsync();

            var radarCtrl = new BranchRadarController(db) { ControllerContext = BuildContext("Admin", "admin1", userId: 1) };
            var calRes = Assert.IsType<OkObjectResult>(await radarCtrl.GetCalendar(year: 2026));
            var calJson = ToJsonElement(calRes.Value);
            var sessions = calJson.GetProperty("sessions").EnumerateArray().ToList();

            var decSession = sessions.First(s => s.GetProperty("sessionId").GetString() == "basic_11");
            Assert.Equal(2, decSession.GetProperty("enrolledCount").GetInt32());

            var junSession = sessions.First(s => s.GetProperty("sessionId").GetString() == "basic_5");
            Assert.Equal(0, junSession.GetProperty("enrolledCount").GetInt32());

            var octSession = sessions.First(s => s.GetProperty("sessionId").GetString() == "renew4_59");
            Assert.Equal(2, octSession.GetProperty("enrolledCount").GetInt32()); // Deduplicated: 003 + 004 = 2!

            var dateStats = await SeatAllocationHelper.GetRenewDateSeatStatsAsync(db);
            Assert.Equal(2, dateStats[38].EnrolledCount);
            Assert.Equal(2, dateStats[35].EnrolledCount);
        }

        [Fact]
        public async Task LmsTrainingResults_MapEndDateMinus6DaysToCourseStartDate()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.RenewPillars.Add(new MstRenewPillar { Id = 1, Name = "Pillar 1", DisplayOrder = 1 });
            db.RenewCourses.Add(new MstRenewCourse { Id = 1, Name = "การกำกับดูแลบริษัทประกันภัยตามระดับความเสี่ยง", DefaultPillarId = 1, DisplayOrder = 1 });
            db.RenewDates.AddRange(
                new MstRenewDate { Id = 1, CourseDateDisplay = "22 เมษายน 2569", CourseDate = new DateTime(2026, 4, 22), Status = "active", DisplayOrder = 1, IsActiveBackend = true, IsActiveFrontend = true },
                new MstRenewDate { Id = 99, CourseDateDisplay = "28 เมษายน 2569", CourseDate = new DateTime(2026, 4, 28), Status = "active", DisplayOrder = 2, IsActiveBackend = true, IsActiveFrontend = true }
            );
            db.RenewOthers.AddRange(
                new MstRenewOther { Id = 10, PillarId = 1, DateId = 1, SubjectId = 1, Status = "active", DisplayOrder = 1, IsActiveBackend = true, IsActiveFrontend = true },
                new MstRenewOther { Id = 11, PillarId = 1, DateId = 99, SubjectId = 1, Status = "active", DisplayOrder = 2, IsActiveBackend = true, IsActiveFrontend = true }
            );
            db.Persons.Add(new Person { NationId = "1000000000010", FirstNameTh = "LMS", LastNameTh = "Test" });
            db.TrainingResults.Add(new TrnTrainingResult
            {
                NationId = "1000000000010",
                TrainingCourseCode = "ตนว4642037",
                TrainingCourseName = "_ตว.4_LMS#A1_ตนว4164203701",
                SubjectNames = "การกำกับดูแลบริษัทประกันภัยตามระดับความเสี่ยง",
                TrainingDateDisplay = "28/04/2569", // Tuesday end date (+6d from Apr 22 Wednesday start!)
                TrainingStatus = "ผ่าน",
                StampDate = new DateTime(2026, 4, 28)
            });
            await db.SaveChangesAsync();

            var radarCtrl = new BranchRadarController(db) { ControllerContext = BuildContext("Admin", "admin1", userId: 1) };
            var calRes = Assert.IsType<OkObjectResult>(await radarCtrl.GetCalendar(year: 2026));
            var sessions = ToJsonElement(calRes.Value).GetProperty("sessions").EnumerateArray().ToList();

            var apr22 = sessions.First(s => s.GetProperty("sessionId").GetString() == "renew4_10");
            var apr28 = sessions.First(s => s.GetProperty("sessionId").GetString() == "renew4_11");
            Assert.Equal(1, apr22.GetProperty("enrolledCount").GetInt32());
            Assert.Equal(0, apr28.GetProperty("enrolledCount").GetInt32());

            var dateStats = await SeatAllocationHelper.GetRenewDateSeatStatsAsync(db);
            Assert.Equal(1, dateStats[1].EnrolledCount);
            Assert.Equal(0, dateStats[99].EnrolledCount);
        }

        [Fact]
        public async Task RenewDataController_RejectsDuplicateActiveMappingOnCreateAndUpdate()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.RenewPillars.Add(new MstRenewPillar { Id = 1, Name = "Pillar 1", DisplayOrder = 1 });
            db.RenewCourses.AddRange(
                new MstRenewCourse { Id = 1, Name = "Subject A", DefaultPillarId = 1, DisplayOrder = 1 },
                new MstRenewCourse { Id = 2, Name = "Subject B", DefaultPillarId = 1, DisplayOrder = 2 }
            );
            db.RenewDates.AddRange(
                new MstRenewDate { Id = 1, CourseDateDisplay = "13 พฤษภาคม 2569", CourseDate = new DateTime(2026, 5, 13), Status = "active" },
                new MstRenewDate { Id = 2, CourseDateDisplay = "20 พฤษภาคม 2569", CourseDate = new DateTime(2026, 5, 20), Status = "active" }
            );
            db.RenewOthers.AddRange(
                new MstRenewOther { Id = 10, PillarId = 1, DateId = 1, SubjectId = 1, Status = "active", DisplayOrder = 1 },
                new MstRenewOther { Id = 11, PillarId = 1, DateId = 2, SubjectId = 1, Status = "active", DisplayOrder = 2 },
                new MstRenewOther { Id = 12, PillarId = 1, DateId = 1, SubjectId = 2, Status = "inactive", DisplayOrder = 3 }
            );
            await db.SaveChangesAsync();

            var ctrl = new RenewDataController(db) { ControllerContext = BuildContext("Superadmin", "superadmin", userId: 1) };

            // 1. Create duplicate active (DateId=1, SubjectId=1) -> 409 Conflict
            var dupCreate = await ctrl.CreateRenewMapping(new MstRenewOther
            {
                PillarId = 1,
                DateId = 1,
                SubjectId = 1,
                Status = "active",
                DisplayOrder = 4
            });
            var conflictCreate = Assert.IsType<ConflictObjectResult>(dupCreate);
            Assert.Equal(409, conflictCreate.StatusCode);

            // 2. Create (DateId=1, SubjectId=2) is allowed because existing row Id=12 is inactive
            var allowedCreate = await ctrl.CreateRenewMapping(new MstRenewOther
            {
                PillarId = 1,
                DateId = 1,
                SubjectId = 2,
                Status = "active",
                DisplayOrder = 5
            });
            Assert.IsType<OkObjectResult>(allowedCreate);

            // 3. Update Id=11 from DateId=2 to DateId=1 with SubjectId=1 -> 409 Conflict
            var dupUpdate = await ctrl.UpdateRenewMapping(11, new MstRenewOther
            {
                PillarId = 1,
                DateId = 1,
                SubjectId = 1,
                Status = "active",
                DisplayOrder = 2
            });
            var conflictUpdate = Assert.IsType<ConflictObjectResult>(dupUpdate);
            Assert.Equal(409, conflictUpdate.StatusCode);
        }

        [Fact]
        public async Task SeatAllocationHelper_GetRenewOtherSeatStats_DeduplicatesDuplicatePersonCourseRows()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.RenewPillars.Add(new MstRenewPillar { Id = 1, Name = "Pillar 1", DisplayOrder = 1 });
            db.RenewCourses.Add(new MstRenewCourse { Id = 1, Name = "Subject A", DefaultPillarId = 1, DisplayOrder = 1 });
            db.RenewDates.Add(new MstRenewDate { Id = 1, CourseDateDisplay = "25 พฤศจิกายน 2569", CourseDate = new DateTime(2026, 11, 25), Status = "active" });
            db.RenewOthers.Add(new MstRenewOther { Id = 42, PillarId = 1, DateId = 1, SubjectId = 1, Status = "active" });
            db.Persons.AddRange(
                new Person { NationId = "1000000000101", FirstNameTh = "A", LastNameTh = "One" },
                new Person { NationId = "1000000000102", FirstNameTh = "B", LastNameTh = "Two" }
            );
            // Simulate legacy duplicate PersonCourse rows for the same (NationId, RenewOtherId)
            db.PersonCourses.AddRange(
                new PersonCourse { NationId = "1000000000101", CourseId = 9, RenewOtherId = 42, SeatStatus = "confirmed" },
                new PersonCourse { NationId = "1000000000101", CourseId = 9, RenewOtherId = 42, SeatStatus = "confirmed" },
                new PersonCourse { NationId = "1000000000102", CourseId = 9, RenewOtherId = 42, SeatStatus = "confirmed" }
            );
            await db.SaveChangesAsync();

            var stats = await SeatAllocationHelper.GetRenewOtherSeatStatsAsync(db);
            Assert.Equal(2, stats[42].EnrolledCount);
        }
    }
}
