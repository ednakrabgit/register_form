using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Xunit;
using backend.Controllers;
using backend.Data;
using backend.Models;
using backend.Repositories;
using backend.Services;

namespace backend.Tests
{
    public class ConsentAndSeatQuotaTests
    {
        private static JsonElement ToJsonElement(object? value)
        {
            var json = JsonSerializer.Serialize(value);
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
            int courseId = 1,
            int? trainingDateId = null,
            string? selectedSubjects = null,
            string? pdpaConsent = "true",
            string? consentVersion = null)
        {
            return new Register
            {
                NationalId = nationId,
                TitleTh = "นาย",
                FirstNameTh = "ทดสอบ",
                LastNameTh = $"ผู้สมัคร{nationId[^3..]}",
                Phone = "0812345678",
                Email = $"test{nationId[^4..]}@viriyah.co.th",
                CourseType = courseId.ToString(),
                TrainingDate = trainingDateId?.ToString(),
                SelectedSubjects = selectedSubjects,
                PdpaConsent = pdpaConsent,
                ConsentVersion = consentVersion
            };
        }

        // =====================================================================
        // 1. PDPA ConsentVersion Tests
        // =====================================================================
        [Fact]
        public async Task RegisterAndGetPerson_TracksConsentVersionAndDetectsPolicyBump()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.RenewBasics.Add(new MstRenewBasic
            {
                Id = 1,
                CourseName = "ขอต่ออายุตัวแทน 1",
                MaxSeats = 0,
                WaitlistEnabled = false
            });
            await db.SaveChangesAsync();

            var repo = new RegisterRepository(db);
            var regController = CreateRegistrationController(repo);
            var dto = BuildRegistrationDto("1100500111111", courseId: 1, consentVersion: "v1.0");

            var createResult = await regController.Create(dto);
            var created = Assert.IsType<CreatedAtActionResult>(createResult);
            Assert.Equal(201, created.StatusCode);

            var savedReg = await db.PersonRegistrations.FirstOrDefaultAsync(r => r.NationId == "1100500111111");
            Assert.NotNull(savedReg);
            Assert.Equal("v1.0", savedReg!.ConsentVersion);
            Assert.NotNull(savedReg.ConsentAcceptedAt);

            // PersonController.GetPerson does not invoke OicApiService
            var personController = new PersonController(db, null!);

            // Active SysConfig seeded by AppDbContext is v1.0 => requiresReconsent should be false
            var resV1 = Assert.IsType<OkObjectResult>(await personController.GetPerson("1100500111111"));
            var jsonV1 = ToJsonElement(resV1.Value);
            Assert.Equal("v1.0", jsonV1.GetProperty("agreedConsentVersion").GetString());
            Assert.Equal("v1.0", jsonV1.GetProperty("currentConsentVersion").GetString());
            Assert.False(jsonV1.GetProperty("requiresReconsent").GetBoolean());

            // Bump PDPA_CONSENT_VERSION in SysConfigs to v2.0 => requiresReconsent becomes true automatically
            var cfg = await db.SysConfigs.FirstAsync(c => c.Key == "PDPA_CONSENT_VERSION");
            cfg.Value = "v2.0";
            await db.SaveChangesAsync();

            var resV2 = Assert.IsType<OkObjectResult>(await personController.GetPerson("1100500111111"));
            var jsonV2 = ToJsonElement(resV2.Value);
            Assert.Equal("v1.0", jsonV2.GetProperty("agreedConsentVersion").GetString());
            Assert.Equal("v2.0", jsonV2.GetProperty("currentConsentVersion").GetString());
            Assert.True(jsonV2.GetProperty("requiresReconsent").GetBoolean());
        }

        [Fact]
        public async Task RegistrationController_RejectsMissingPdpaConsentWithBadRequest()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var repo = new RegisterRepository(db);
            var controller = CreateRegistrationController(repo);

            var dto = BuildRegistrationDto("1100500222222", pdpaConsent: "false");
            var result = await controller.Create(dto);
            var badRequest = Assert.IsType<BadRequestObjectResult>(result);
            Assert.Equal(400, badRequest.StatusCode);
        }

        // =====================================================================
        // 2. Seat Quota & Waitlist Engine Tests
        // =====================================================================
        [Fact]
        public async Task UnlimitedCourse_AllowsMultipleConfirmedEnrollments()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.RenewBasics.Add(new MstRenewBasic
            {
                Id = 2,
                CourseName = "ขอต่ออายุตัวแทน 2 (ไม่จำกัด)",
                MaxSeats = 0,
                WaitlistEnabled = false
            });
            await db.SaveChangesAsync();

            var repo = new RegisterRepository(db);
            for (int i = 1; i <= 5; i++)
            {
                var dto = BuildRegistrationDto($"110050030000{i}", courseId: 2);
                await repo.CreateAsync(dto);
                Assert.NotNull(dto.SeatAllocations);
                var alloc = Assert.Single(dto.SeatAllocations!);
                Assert.Equal("confirmed", alloc.SeatStatus);
                Assert.Null(alloc.WaitlistPosition);
                Assert.Equal(0, alloc.MaxSeats);
            }

            var statsMap = await SeatAllocationHelper.GetBasicCourseSeatStatsAsync(db);
            Assert.Equal(5, statsMap[2].EnrolledCount);
            Assert.Equal(0, statsMap[2].MaxSeats);
            Assert.Null(statsMap[2].RemainingSeats);
            Assert.False(statsMap[2].IsFull);
        }

        [Fact]
        public async Task BoundedBasicCourse_NoWaitlist_Returns409OnOverflowAndPreservesOwnSeatOnUpdate()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.RenewBasics.Add(new MstRenewBasic
            {
                Id = 3,
                CourseName = "ขอต่ออายุตัวแทน 3 (จำกัด 2 ที่นั่ง)",
                MaxSeats = 2,
                WaitlistEnabled = false
            });
            await db.SaveChangesAsync();

            var repo = new RegisterRepository(db);
            var controller = CreateRegistrationController(repo);

            // Applicant 1 & 2 succeed (201 Created)
            var r1 = Assert.IsType<CreatedAtActionResult>(await controller.Create(
                BuildRegistrationDto("1100500400001", courseId: 3)));
            var r2 = Assert.IsType<CreatedAtActionResult>(await controller.Create(
                BuildRegistrationDto("1100500400002", courseId: 3)));
            Assert.Equal(201, r1.StatusCode);
            Assert.Equal(201, r2.StatusCode);

            // Applicant 3 is rejected with HTTP 409 Conflict (SEAT_FULL)
            var r3 = await controller.Create(
                BuildRegistrationDto("1100500400003", courseId: 3));
            var conflict = Assert.IsType<ConflictObjectResult>(r3);
            Assert.Equal(409, conflict.StatusCode);
            var conflictJson = ToJsonElement(conflict.Value);
            Assert.Equal("SEAT_FULL", conflictJson.GetProperty("code").GetString());

            // Returning Applicant 1 updating their own registration when course is 2/2 still succeeds without double-counting
            var r1Update = Assert.IsType<CreatedAtActionResult>(await controller.Create(
                BuildRegistrationDto("1100500400001", courseId: 3)));
            Assert.Equal(201, r1Update.StatusCode);

            var confirmedCount = await db.PersonCourses.CountAsync(pc => pc.CourseId == 3 && pc.SeatStatus != "waitlist");
            Assert.Equal(2, confirmedCount);
        }

        [Fact]
        public async Task BoundedCourses_WithWaitlistEnabled_AssignsSequentialWaitlistPositionsAndReturnsLiveStats()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.RenewPillars.Add(new MstRenewPillar { Id = 1, Name = "หมวดหลัก 1", DisplayOrder = 1 });
            db.RenewCourses.Add(new MstRenewCourse { Id = 201, Name = "วิชาเลือก 1", DisplayOrder = 1 });
            db.RenewDates.Add(new MstRenewDate
            {
                Id = 301,
                CourseDateDisplay = "10 กุมภาพันธ์ 2570",
                CourseDate = DateTime.Today.AddDays(60),
                MaxSeats = 0,
                WaitlistEnabled = false
            });
            db.RenewBasics.Add(new MstRenewBasic
            {
                Id = 9,
                CourseName = "ขอต่ออายุครั้งที่ 4 เป็นต้นไป",
                MaxSeats = 0,
                WaitlistEnabled = false
            });
            db.RenewOthers.Add(new MstRenewOther
            {
                Id = 101,
                PillarId = 1,
                DateId = 301,
                SubjectId = 201,
                MaxSeats = 2,
                WaitlistEnabled = true
            });
            await db.SaveChangesAsync();

            var repo = new RegisterRepository(db);

            var d1 = BuildRegistrationDto("1100500500001", courseId: 9, selectedSubjects: "101");
            var d2 = BuildRegistrationDto("1100500500002", courseId: 9, selectedSubjects: "101");
            var d3 = BuildRegistrationDto("1100500500003", courseId: 9, selectedSubjects: "101");
            var d4 = BuildRegistrationDto("1100500500004", courseId: 9, selectedSubjects: "101");

            await repo.CreateAsync(d1);
            await repo.CreateAsync(d2);
            await repo.CreateAsync(d3);
            await repo.CreateAsync(d4);

            Assert.Equal("confirmed", d1.SeatAllocations!.Single().SeatStatus);
            Assert.Null(d1.SeatAllocations!.Single().WaitlistPosition);

            Assert.Equal("confirmed", d2.SeatAllocations!.Single().SeatStatus);
            Assert.Null(d2.SeatAllocations!.Single().WaitlistPosition);

            Assert.Equal("waitlist", d3.SeatAllocations!.Single().SeatStatus);
            Assert.Equal(1, d3.SeatAllocations!.Single().WaitlistPosition);

            Assert.Equal("waitlist", d4.SeatAllocations!.Single().SeatStatus);
            Assert.Equal(2, d4.SeatAllocations!.Single().WaitlistPosition);

            // Verify MasterDataController returns real-time remaining/waitlist stats
            var mdController = new MasterDataController(db);
            var subjectsRes = Assert.IsType<OkObjectResult>(await mdController.GetRenewOtherCourses());
            var arr = ToJsonElement(subjectsRes.Value);
            var sub = arr.EnumerateArray().First(x => x.GetProperty("id").GetInt32() == 101);
            Assert.Equal(2, sub.GetProperty("maxSeats").GetInt32());
            Assert.True(sub.GetProperty("waitlistEnabled").GetBoolean());
            Assert.Equal(2, sub.GetProperty("enrolledCount").GetInt32());
            Assert.Equal(2, sub.GetProperty("waitlistCount").GetInt32());
            Assert.Equal(0, sub.GetProperty("remainingSeats").GetInt32());
            Assert.True(sub.GetProperty("isFull").GetBoolean());
        }

        [Fact]
        public async Task BasicCourse_InheritsDateQuotaWhenCourseMaxSeatsIsZero()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.RenewDates.Add(new MstRenewDate
            {
                Id = 10,
                CourseDateDisplay = "รุ่นทดสอบ 10",
                CourseDate = RegistrationCutoffHelper.GetBangkokToday().AddDays(60),
                MaxSeats = 2,
                WaitlistEnabled = false
            });
            db.RenewBasics.Add(new MstRenewBasic
            {
                Id = 4,
                CourseName = "หลักสูตรอ้างอิงรุ่น 10",
                DateId = 10,
                MaxSeats = 0, // Inherits 2 seats from MstRenewDate 10
                WaitlistEnabled = false
            });
            await db.SaveChangesAsync();

            var repo = new RegisterRepository(db);
            await repo.CreateAsync(BuildRegistrationDto("1100500600001", courseId: 4, trainingDateId: 10));
            await repo.CreateAsync(BuildRegistrationDto("1100500600002", courseId: 4, trainingDateId: 10));

            await Assert.ThrowsAsync<SeatCapacityExceededException>(() =>
                repo.CreateAsync(BuildRegistrationDto("1100500600003", courseId: 4, trainingDateId: 10)));

            var statsMap = await SeatAllocationHelper.GetBasicCourseSeatStatsAsync(db);
            Assert.Equal(2, statsMap[4].MaxSeats);
            Assert.Equal(2, statsMap[4].EnrolledCount);
            Assert.Equal(0, statsMap[4].RemainingSeats);
            Assert.True(statsMap[4].IsFull);
        }

        [Fact]
        public async Task ConcurrentRegistrations_EnforceAtomicSeatQuotaWithoutOverbooking()
        {
            var tempDbPath = Path.Combine(Path.GetTempPath(), $"seat_concurrency_{Guid.NewGuid():N}.db");
            try
            {
                var options = new DbContextOptionsBuilder<AppDbContext>()
                    .UseSqlite($"Data Source={tempDbPath}")
                    .Options;

                using (var seedCtx = new AppDbContext(options))
                {
                    await seedCtx.Database.EnsureCreatedAsync();
                    seedCtx.RenewBasics.Add(new MstRenewBasic
                    {
                        Id = 50,
                        CourseName = "หลักสูตร Concurrent Quota 2 ที่นั่ง",
                        MaxSeats = 2,
                        WaitlistEnabled = false
                    });
                    await seedCtx.SaveChangesAsync();
                }

                // Launch 6 concurrent registration requests simultaneously on separate DbContext scopes
                var tasks = Enumerable.Range(1, 6).Select(async idx =>
                {
                    await using var ctx = new AppDbContext(options);
                    var repo = new RegisterRepository(ctx);
                    var controller = CreateRegistrationController(repo);
                    var result = await controller.Create(
                        BuildRegistrationDto($"110050070000{idx}", courseId: 50));
                    return result switch
                    {
                        CreatedAtActionResult c => c.StatusCode ?? 201,
                        ConflictObjectResult cf => cf.StatusCode ?? 409,
                        _ => 500
                    };
                }).ToArray();

                var statusCodes = await Task.WhenAll(tasks);

                Assert.Equal(2, statusCodes.Count(c => c == 201));
                Assert.Equal(4, statusCodes.Count(c => c == 409));

                await using var verifyCtx = new AppDbContext(options);
                var dbCount = await verifyCtx.PersonCourses.CountAsync(pc => pc.CourseId == 50);
                Assert.Equal(2, dbCount);
            }
            finally
            {
                try
                {
                    if (File.Exists(tempDbPath)) File.Delete(tempDbPath);
                }
                catch
                {
                    // Ignore SQLite file lock cleanup warnings on Windows
                }
            }
        }
    }
}
