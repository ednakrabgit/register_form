using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Xunit;
using backend.Controllers;
using backend.Models;
using backend.Repositories;
using backend.Services;

namespace backend.Tests
{
    public class Renew4RulesAndResetTests
    {
        private static JsonElement ToJsonElement(object? value)
        {
            var json = JsonSerializer.Serialize(value);
            return JsonDocument.Parse(json).RootElement;
        }

        private static void SeedStandardPillarsAndCourses(backend.Data.AppDbContext db)
        {
            db.RenewPillars.AddRange(
                new MstRenewPillar { Id = 1, Name = "Pillar 1", DisplayOrder = 1 },
                new MstRenewPillar { Id = 2, Name = "Pillar 2", DisplayOrder = 2 },
                new MstRenewPillar { Id = 3, Name = "Pillar 3", DisplayOrder = 3 },
                new MstRenewPillar { Id = 4, Name = "Non-OIC", DisplayOrder = 4 }
            );

            // Seed 10 OIC courses (5 in P1, 2 in P2, 3 in P3) + 1 Non-OIC course (P4) = 3h each for OIC
            for (int i = 1; i <= 5; i++)
                db.RenewCourses.Add(new MstRenewCourse { Id = i, Name = $"วิชาด้านเทคนิค {i}", DefaultPillarId = 1, DisplayOrder = i });
            for (int i = 6; i <= 7; i++)
                db.RenewCourses.Add(new MstRenewCourse { Id = i, Name = $"วิชาทักษะวิชาชีพ {i}", DefaultPillarId = 2, DisplayOrder = i });
            for (int i = 8; i <= 10; i++)
                db.RenewCourses.Add(new MstRenewCourse { Id = i, Name = $"วิชาจรรยาบรรณ {i}", DefaultPillarId = 3, DisplayOrder = i });

            db.RenewCourses.Add(new MstRenewCourse { Id = 40, Name = "หลักสูตรเสริม Non-OIC ความรู้ผลิตภัณฑ์ใหม่", DefaultPillarId = 4, DisplayOrder = 40 });

            db.RenewDates.Add(new MstRenewDate
            {
                Id = 501,
                CourseDateDisplay = "15 มีนาคม 2570",
                CourseDate = DateTime.Today.AddDays(90),
                MaxSeats = 0,
                WaitlistEnabled = false
            });

            db.RenewOthers.AddRange(
                new MstRenewOther { Id = 601, PillarId = 1, DateId = 501, SubjectId = 1, DisplayOrder = 1 },
                new MstRenewOther { Id = 602, PillarId = 1, DateId = 501, SubjectId = 2, DisplayOrder = 2 },
                new MstRenewOther { Id = 640, PillarId = 4, DateId = 501, SubjectId = 40, DisplayOrder = 3 }
            );
        }

        private static ControllerContext BuildUserContext(string role, string? nationId = null, string username = "tester")
        {
            var claims = new List<Claim>
            {
                new Claim(ClaimTypes.Name, username),
                new Claim(ClaimTypes.Role, role)
            };
            if (!string.IsNullOrEmpty(nationId))
                claims.Add(new Claim("NationId", nationId));

            return new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(claims, "TestAuth"))
                }
            };
        }

        [Fact]
        public async Task NonRenew4Trainee_HasIsRenew4False_WhileRenew4ShowsCorrectAgentBrokerAndDiscountTargets()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            SeedStandardPillarsAndCourses(db);

            // 1. Renew 2 Agent (CourseId = 3) -> IsRenew4 MUST be false
            db.Persons.Add(new Person { NationId = "1100500800001", FirstNameTh = "สมชาย", LastNameTh = "ต่อ2" });
            db.PersonCourses.Add(new PersonCourse { NationId = "1100500800001", CourseId = 3, CourseDateId = 501 });

            // 2. Renew 4 Agent (CourseId = 9), no discount -> TargetHours = 30
            db.Persons.Add(new Person { NationId = "1100500800002", FirstNameTh = "ตัวแทน", LastNameTh = "ปกติ" });
            db.PersonCourses.Add(new PersonCourse { NationId = "1100500800002", CourseId = 9, RenewOtherId = 601 });
            db.PersonRegistrations.Add(new PersonRegistration { NationId = "1100500800002", PdpaConsent = true });

            // 3. Renew 4 Agent + Discount -> TargetHours = 15
            db.Persons.Add(new Person { NationId = "1100500800003", FirstNameTh = "ตัวแทน", LastNameTh = "ส่วนลด" });
            db.PersonCourses.Add(new PersonCourse { NationId = "1100500800003", CourseId = 9, RenewOtherId = 601 });
            db.PersonRegistrations.Add(new PersonRegistration { NationId = "1100500800003", PdpaConsent = true, DeductionPrivilege = "MasterDegree", MasterDegreeStatus = "เคยยื่นเอกสาร" });

            // 4. Renew 4 Broker (CourseId = 10), no discount -> TargetHours = 50
            db.Persons.Add(new Person { NationId = "1100500800004", FirstNameTh = "นายหน้า", LastNameTh = "ปกติ" });
            db.PersonCourses.Add(new PersonCourse { NationId = "1100500800004", CourseId = 10, RenewOtherId = 601 });
            db.PersonRegistrations.Add(new PersonRegistration { NationId = "1100500800004", PdpaConsent = true });

            // 5. Renew 4 Broker + Discount -> TargetHours = 25
            db.Persons.Add(new Person { NationId = "1100500800005", FirstNameTh = "นายหน้า", LastNameTh = "ส่วนลด" });
            db.PersonCourses.Add(new PersonCourse { NationId = "1100500800005", CourseId = 10, RenewOtherId = 601 });
            db.PersonRegistrations.Add(new PersonRegistration { NationId = "1100500800005", PdpaConsent = true, DeductionPrivilege = "สำเร็จการศึกษาตั้งแต่ระดับปริญญาโทขึ้นไป" });

            await db.SaveChangesAsync();

            var s1 = await TrainingHoursHelper.BuildSummaryAsync(db, "1100500800001");
            Assert.False(s1.IsRenew4);

            var s2 = await TrainingHoursHelper.BuildSummaryAsync(db, "1100500800002");
            Assert.True(s2.IsRenew4);
            Assert.Equal("agent", s2.AgentType);
            Assert.Equal(30.0, s2.BaseTargetHours);
            Assert.False(s2.HasHourDiscount);
            Assert.Equal(30.0, s2.TargetHours);

            var s3 = await TrainingHoursHelper.BuildSummaryAsync(db, "1100500800003");
            Assert.True(s3.IsRenew4);
            Assert.Equal("agent", s3.AgentType);
            Assert.True(s3.HasHourDiscount);
            Assert.Equal(15.0, s3.TargetHours);

            var s4 = await TrainingHoursHelper.BuildSummaryAsync(db, "1100500800004");
            Assert.True(s4.IsRenew4);
            Assert.Equal("broker", s4.AgentType);
            Assert.Equal(50.0, s4.BaseTargetHours);
            Assert.False(s4.HasHourDiscount);
            Assert.Equal(50.0, s4.TargetHours);

            var s5 = await TrainingHoursHelper.BuildSummaryAsync(db, "1100500800005");
            Assert.True(s5.IsRenew4);
            Assert.Equal("broker", s5.AgentType);
            Assert.True(s5.HasHourDiscount);
            Assert.Equal(25.0, s5.TargetHours);
        }

        [Fact]
        public async Task PillarMinimumsAndNonOic_EnforceP1Min9_P3Min6_AndExcludeNonOicFromHours()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            SeedStandardPillarsAndCourses(db);

            // Agent with 50% discount => TargetHours = 15h
            // Pass 5 subjects in Pillar 1 (15h total!) + 0h in Pillar 3 + Non-OIC repeated twice
            var nid = "1100500811111";
            db.Persons.Add(new Person { NationId = nid });
            db.PersonCourses.Add(new PersonCourse { NationId = nid, CourseId = 9, RenewOtherId = 601 });
            db.PersonRegistrations.Add(new PersonRegistration { NationId = nid, PdpaConsent = true, DeductionPrivilege = "MasterDegree" });
            db.PersonTrainings5y.AddRange(
                new PersonTraining5y { NationId = nid, CourseId = 1 },
                new PersonTraining5y { NationId = nid, CourseId = 2 },
                new PersonTraining5y { NationId = nid, CourseId = 3 },
                new PersonTraining5y { NationId = nid, CourseId = 4 },
                new PersonTraining5y { NationId = nid, CourseId = 5 }
            );
            // Two Non-OIC passed stamps
            db.TrainingResults.AddRange(
                new TrnTrainingResult { NationId = nid, TrainingCourseName = "หลักสูตรเสริม Non-OIC ความรู้ผลิตภัณฑ์ใหม่", SubjectNames = "หลักสูตรเสริม Non-OIC ความรู้ผลิตภัณฑ์ใหม่", TrainingStatus = "ผ่าน", TrainingDateDisplay = "10 ม.ค. 2569", StampDate = DateTime.UtcNow.AddDays(-10) },
                new TrnTrainingResult { NationId = nid, TrainingCourseName = "หลักสูตรเสริม Non-OIC ความรู้ผลิตภัณฑ์ใหม่", SubjectNames = "หลักสูตรเสริม Non-OIC ความรู้ผลิตภัณฑ์ใหม่", TrainingStatus = "ผ่าน", TrainingDateDisplay = "20 ก.พ. 2569", StampDate = DateTime.UtcNow.AddDays(-2) }
            );
            await db.SaveChangesAsync();

            var sIncomplete = await TrainingHoursHelper.BuildSummaryAsync(db, nid);
            Assert.Equal(15.0, sIncomplete.TargetHours);
            Assert.Equal(15.0, sIncomplete.TotalHours); // Non-OIC 0h excluded cleanly!
            Assert.True(sIncomplete.IsTotalHoursMet);
            Assert.False(sIncomplete.ArePillarMinimumsMet);
            Assert.False(sIncomplete.IsCompleted); // Because Pillar 3 = 0 < 6h

            var p1 = sIncomplete.Pillars.Single(p => p.PillarId == 1);
            var p2 = sIncomplete.Pillars.Single(p => p.PillarId == 2);
            var p3 = sIncomplete.Pillars.Single(p => p.PillarId == 3);
            Assert.Equal(9.0, p1.MinHours);
            Assert.True(p1.IsMinMet);
            Assert.Equal(0.0, p2.MinHours);
            Assert.True(p2.IsMinMet);
            Assert.Equal(6.0, p3.MinHours);
            Assert.False(p3.IsMinMet);
            Assert.Equal(6.0, p3.MinRemainingHours);
            Assert.DoesNotContain(sIncomplete.Pillars, p => p.PillarId == 4);

            // Check Non-OIC history count = 2 times!
            Assert.Equal(2, sIncomplete.NonOicSummary.TotalAttendedTimes);
            Assert.Equal(1, sIncomplete.NonOicSummary.DistinctCoursesCount);
            Assert.Equal(2, sIncomplete.NonOicSummary.AttendedCourses.Single().AttendedCount);

            // Now add 2 subjects in Pillar 3 (6h) -> ArePillarMinimumsMet & IsCompleted become TRUE!
            db.PersonTrainings5y.AddRange(
                new PersonTraining5y { NationId = nid, CourseId = 8 },
                new PersonTraining5y { NationId = nid, CourseId = 9 }
            );
            await db.SaveChangesAsync();

            var sComplete = await TrainingHoursHelper.BuildSummaryAsync(db, nid);
            Assert.True(sComplete.IsTotalHoursMet);
            Assert.True(sComplete.ArePillarMinimumsMet);
            Assert.True(sComplete.IsCompleted);
        }

        [Fact]
        public async Task RegistrationAndReset5yCycle_BlocksDuplicatePassedOic_AllowsNonOic_AndResetsCleanly()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            SeedStandardPillarsAndCourses(db);

            var nid = "1100500822222";
            db.Persons.Add(new Person { NationId = nid, FirstNameTh = "ทดสอบ", LastNameTh = "รีเซ็ต" });
            // Already passed Subject 1 (Pillar 1 OIC) & Non-OIC Subject 40 via stamped results
            db.TrainingResults.AddRange(
                new TrnTrainingResult
                {
                    NationId = nid,
                    TrainingCourseName = "วิชาด้านเทคนิค 1",
                    SubjectNames = "วิชาด้านเทคนิค 1",
                    TrainingStatus = "ผ่าน",
                    StampDate = DateTime.UtcNow.AddDays(-5)
                },
                new TrnTrainingResult
                {
                    NationId = nid,
                    TrainingCourseName = "หลักสูตรเสริม Non-OIC ความรู้ผลิตภัณฑ์ใหม่",
                    SubjectNames = "หลักสูตรเสริม Non-OIC ความรู้ผลิตภัณฑ์ใหม่",
                    TrainingStatus = "ผ่าน",
                    StampDate = DateTime.UtcNow.AddDays(-3)
                }
            );
            await db.SaveChangesAsync();

            // MasterDataController should flag Subject 601 (OIC passed) as isAlreadyPassed=true, Non-OIC 640 as isNonOic=true & isAlreadyPassed=false
            var mdController = new MasterDataController(db);
            var mdRes = Assert.IsType<OkObjectResult>(await mdController.GetRenewOtherCourses(all: true, nationId: nid));
            var mdArr = ToJsonElement(mdRes.Value).EnumerateArray().ToList();
            var oicOpt = mdArr.First(x => x.GetProperty("id").GetInt32() == 601);
            var nonOicOpt = mdArr.First(x => x.GetProperty("id").GetInt32() == 640);
            Assert.False(oicOpt.GetProperty("isNonOic").GetBoolean());
            Assert.True(oicOpt.GetProperty("isAlreadyPassed").GetBoolean());
            Assert.True(nonOicOpt.GetProperty("isNonOic").GetBoolean());
            Assert.False(nonOicOpt.GetProperty("isAlreadyPassed").GetBoolean());
            Assert.Equal(1, nonOicOpt.GetProperty("attendedCount").GetInt32());

            var repo = new RegisterRepository(db);
            var regController = new RegistrationController(repo)
            {
                ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
            };

            // 1. Registering already-passed OIC subject (601 -> SubjectId 1) returns 400 BadRequest (DUPLICATE_PASSED_SUBJECT)
            var dupRes = await regController.Create(new Register
            {
                NationalId = nid,
                TitleTh = "นาย",
                FirstNameTh = "ทดสอบ",
                LastNameTh = "รีเซ็ต",
                Phone = "0812345678",
                Email = "reset@viriyah.co.th",
                CourseType = "9",
                SelectedSubjects = "601",
                PdpaConsent = "true"
            });
            var badReq = Assert.IsType<BadRequestObjectResult>(dupRes);
            Assert.Equal(400, badReq.StatusCode);
            Assert.Equal("DUPLICATE_PASSED_SUBJECT", ToJsonElement(badReq.Value).GetProperty("code").GetString());

            // 2. Registering Non-OIC subject (640 -> SubjectId 40) again succeeds unlimited times (201 Created)
            var nonOicRes = await regController.Create(new Register
            {
                NationalId = nid,
                TitleTh = "นาย",
                FirstNameTh = "ทดสอบ",
                LastNameTh = "รีเซ็ต",
                Phone = "0812345678",
                Email = "reset@viriyah.co.th",
                CourseType = "9",
                SelectedSubjects = "640",
                PdpaConsent = "true"
            });
            Assert.IsType<CreatedAtActionResult>(nonOicRes);

            // 3. Reset 5y cycle: reject wrong applicant or Viewer, allow Self-Applicant & Admin
            var personCtrlOther = new PersonController(db, null!) { ControllerContext = BuildUserContext("Applicant", "9999999999999") };
            var forbiddenOther = Assert.IsType<ObjectResult>(await personCtrlOther.Reset5yCycle(nid));
            Assert.Equal(403, forbiddenOther.StatusCode);

            var personCtrlViewer = new PersonController(db, null!) { ControllerContext = BuildUserContext("Viewer") };
            var forbiddenViewer = Assert.IsType<ObjectResult>(await personCtrlViewer.Reset5yCycle(nid));
            Assert.Equal(403, forbiddenViewer.StatusCode);

            var personCtrlSelf = new PersonController(db, null!) { ControllerContext = BuildUserContext("Applicant", nid, nid) };
            var resetOk = Assert.IsType<OkObjectResult>(await personCtrlSelf.Reset5yCycle(nid));
            var resetSummary = ToJsonElement(resetOk.Value).GetProperty("trainingHoursSummary");
            Assert.Equal(0.0, resetSummary.GetProperty("TotalHours").GetDouble());
            Assert.Equal(0, resetSummary.GetProperty("TotalPassedSubjects").GetInt32());
            // Non-OIC attendance history stays preserved across OIC 5-year reset!
            Assert.Equal(1, resetSummary.GetProperty("NonOicSummary").GetProperty("TotalAttendedTimes").GetInt32());

            // 4. Audit log recorded + Person now allowed to register Subject 601 for the NEW 5-year cycle!
            Assert.True(await db.RegistrationHistoriesNew.AnyAsync(h => h.NationId == nid && h.EditedByType == "applicant_reset_5y"));

            var newCycleReg = await regController.Create(new Register
            {
                NationalId = nid,
                TitleTh = "นาย",
                FirstNameTh = "ทดสอบ",
                LastNameTh = "รีเซ็ต",
                Phone = "0812345678",
                Email = "reset@viriyah.co.th",
                CourseType = "9",
                SelectedSubjects = "601",
                PdpaConsent = "true"
            });
            Assert.IsType<CreatedAtActionResult>(newCycleReg);

            // Admin can also trigger reset
            var personCtrlAdmin = new PersonController(db, null!) { ControllerContext = BuildUserContext("Admin", username: "admin1") };
            Assert.IsType<OkObjectResult>(await personCtrlAdmin.Reset5yCycle(nid));
        }
    }
}
