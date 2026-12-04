using System;
using System.Collections.Generic;
using System.IdentityModel.Tokens.Jwt;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Xunit;
using backend.Common;
using backend.Controllers;
using backend.Models;

namespace backend.Tests
{
    public class AuthAndLoginIntegrationTests
    {
        private static JsonElement ToJsonElement(object? value)
        {
            var json = JsonSerializer.Serialize(value);
            return JsonDocument.Parse(json).RootElement;
        }

        // =====================================================================
        // 1. PasswordSecurityHelper — PBKDF2-HMAC-SHA512 Unit Tests
        // =====================================================================
        [Fact]
        public void PasswordSecurityHelper_HashesWithUniqueSaltAndVerifiesCorrectly()
        {
            var h1 = PasswordSecurityHelper.HashPassword("Secret@2026");
            var h2 = PasswordSecurityHelper.HashPassword("Secret@2026");

            Assert.True(PasswordSecurityHelper.IsHashed(h1));
            Assert.StartsWith("$pbkdf2-sha512$100000$", h1);
            Assert.NotEqual(h1, h2); // Random salt each time

            Assert.True(PasswordSecurityHelper.VerifyPassword(h1, "Secret@2026", out bool needsRehash));
            Assert.False(needsRehash);
            Assert.False(PasswordSecurityHelper.VerifyPassword(h1, "WrongPassword"));
        }

        [Fact]
        public void PasswordSecurityHelper_LegacyPlaintext_VerifiesAndFlagsRehash()
        {
            Assert.False(PasswordSecurityHelper.IsHashed("legacy123"));
            Assert.True(PasswordSecurityHelper.VerifyPassword("legacy123", "legacy123", out bool needsRehash));
            Assert.True(needsRehash);
            Assert.False(PasswordSecurityHelper.VerifyPassword("legacy123", "wrong"));
        }

        // =====================================================================
        // 2. AuthController.Login — Real SQLite In-Memory Integration Tests
        // =====================================================================
        [Fact]
        public async Task Login_ByUsernameEmailAndDashedNationId_SucceedsAndReturnsValidJwt()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var config = TestDbFactory.CreateTestConfiguration();

            db.Users.Add(new User
            {
                Username = "agent_user1",
                Email = "Agent.User1@Viriyah.co.th",
                NationId = "1100500123456",
                PasswordHash = PasswordSecurityHelper.HashPassword("Pass@1234"),
                FullName = "นายทดสอบ ระบบ",
                Role = "Admin",
                IsActive = true,
                CreatedAt = DateTime.UtcNow
            });
            await db.SaveChangesAsync();

            var controller = new AuthController(db, config);

            // Login by Username
            var resUser = await controller.Login(new AuthController.LoginRequest { Username = "agent_user1", Password = "Pass@1234" });
            var okUser = Assert.IsType<OkObjectResult>(resUser);
            var payload = ToJsonElement(okUser.Value);
            var tokenStr = payload.GetProperty("token").GetString();
            Assert.False(string.IsNullOrWhiteSpace(tokenStr));

            var jwt = new JwtSecurityTokenHandler().ReadJwtToken(tokenStr);
            Assert.Contains(jwt.Claims, c => c.Value == "agent_user1");

            // Login by Email (case-insensitive)
            var resEmail = await controller.Login(new AuthController.LoginRequest { Username = "agent.user1@viriyah.co.th", Password = "Pass@1234" });
            Assert.IsType<OkObjectResult>(resEmail);

            // Login by NationId with dashes
            var resId = await controller.Login(new AuthController.LoginRequest { Username = "1-1005-00123-45-6", Password = "Pass@1234" });
            Assert.IsType<OkObjectResult>(resId);
        }

        [Fact]
        public async Task Login_LegacyPlaintextPassword_AutoRehashesToPbkdf2Sha512()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var config = TestDbFactory.CreateTestConfiguration();

            db.Users.Add(new User
            {
                Username = "legacy_admin",
                PasswordHash = "oldPlainPass",
                FullName = "Legacy Admin",
                Role = "Admin",
                IsActive = true
            });
            await db.SaveChangesAsync();

            var controller = new AuthController(db, config);
            var res = await controller.Login(new AuthController.LoginRequest { Username = "legacy_admin", Password = "oldPlainPass" });
            Assert.IsType<OkObjectResult>(res);

            var updated = await db.Users.AsNoTracking().FirstAsync(u => u.Username == "legacy_admin");
            Assert.True(PasswordSecurityHelper.IsHashed(updated.PasswordHash));
            Assert.True(PasswordSecurityHelper.VerifyPassword(updated.PasswordHash, "oldPlainPass"));
            Assert.NotNull(updated.LastLoginAt);
        }

        [Fact]
        public async Task Login_NewApplicantInPersonTable_AutoProvisionsAccountWithLast5DigitsPassword()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var config = TestDbFactory.CreateTestConfiguration();

            db.Persons.Add(new Person
            {
                NationId = "3100203398765",
                TitleTh = "นางสาว",
                FirstNameTh = "สมหญิง",
                LastNameTh = "ทดสอบ",
                EmailAlt = "somying@example.com",
                PhoneOtp = "0812345678"
            });
            await db.SaveChangesAsync();

            var controller = new AuthController(db, config);

            // Wrong password must fail
            var badRes = await controller.Login(new AuthController.LoginRequest { Username = "3100203398765", Password = "00000" });
            Assert.IsType<UnauthorizedObjectResult>(badRes);

            // Correct default password (last 5 digits: 98765) must auto-create Applicant account and succeed
            var okRes = await controller.Login(new AuthController.LoginRequest { Username = "3-1002-03398-76-5", Password = "98765" });
            Assert.IsType<OkObjectResult>(okRes);

            var createdUser = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.NationId == "3100203398765");
            Assert.NotNull(createdUser);
            Assert.Equal("Applicant", createdUser!.Role);
            Assert.True(PasswordSecurityHelper.IsHashed(createdUser.PasswordHash));
        }

        [Fact]
        public async Task Login_RejectsEmptyCredentialsWrongPasswordAndInactiveUser()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var config = TestDbFactory.CreateTestConfiguration();

            db.Users.Add(new User
            {
                Username = "disabled_user",
                PasswordHash = PasswordSecurityHelper.HashPassword("Pass@1234"),
                Role = "Viewer",
                IsActive = false
            });
            await db.SaveChangesAsync();

            var controller = new AuthController(db, config);

            var emptyRes = await controller.Login(new AuthController.LoginRequest { Username = "", Password = "" });
            Assert.IsType<BadRequestObjectResult>(emptyRes);

            var wrongRes = await controller.Login(new AuthController.LoginRequest { Username = "disabled_user", Password = "Wrong" });
            Assert.IsType<UnauthorizedObjectResult>(wrongRes);

            var inactiveRes = await controller.Login(new AuthController.LoginRequest { Username = "disabled_user", Password = "Pass@1234" });
            var inactiveObj = Assert.IsType<ObjectResult>(inactiveRes);
            Assert.Equal(403, inactiveObj.StatusCode);
        }

        // =====================================================================
        // 3. ReportsController — Branch Performance & 1-Click Export Isolation
        // =====================================================================
        [Fact]
        public async Task ReportsController_BranchPerformanceAndExport_EnforcesBranchManagerIsolation()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            var config = TestDbFactory.CreateTestConfiguration();

            // Seed 2 regions, 2 branches, 2 trainees (1 passed, 1 not passed)
            db.AgentRegions.AddRange(
                new MstAgentRegion { Id = 1, Name = "ภาค 1" },
                new MstAgentRegion { Id = 2, Name = "ภาค 2" }
            );
            db.AgentBranches.AddRange(
                new MstAgentBranch { Id = 10, Name = "เชียงใหม่", RegionId = 1, BranchCode = "101" },
                new MstAgentBranch { Id = 20, Name = "ขอนแก่น", RegionId = 2, BranchCode = "201" }
            );
            db.Persons.AddRange(
                new Person { NationId = "1000000000001", FirstNameTh = "สมชาย", LastNameTh = "เหนือ" },
                new Person { NationId = "2000000000002", FirstNameTh = "สมศรี", LastNameTh = "อีสาน" }
            );
            db.PersonAffiliations.AddRange(
                new PersonAffiliation { NationId = "1000000000001", RegionId = 1, BranchId = 10 },
                new PersonAffiliation { NationId = "2000000000002", RegionId = 2, BranchId = 20 }
            );
            db.TrainingResults.Add(new TrnTrainingResult
            {
                NationId = "1000000000001",
                TrainingStatus = "ผ่านครบทุกวิชา",
                TrainingCourseName = "ต่ออายุ 1"
            });

            var bmUser = new User
            {
                Username = "bm_cm",
                PasswordHash = PasswordSecurityHelper.HashPassword("BmPass@1"),
                Role = "branch.manager",
                AllowedBranchIds = "10",
                IsActive = true
            };
            db.Users.Add(bmUser);
            await db.SaveChangesAsync();

            // Login as branch.manager to get real JWT
            var authCtrl = new AuthController(db, config);
            var loginOk = Assert.IsType<OkObjectResult>(
                await authCtrl.Login(new AuthController.LoginRequest { Username = "bm_cm", Password = "BmPass@1" }));
            var bmToken = ToJsonElement(loginOk.Value).GetProperty("token").GetString()!;

            var reportsCtrl = new ReportsController(db)
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new DefaultHttpContext()
                }
            };
            reportsCtrl.HttpContext.Request.Headers["Authorization"] = $"Bearer {bmToken}";

            // 1) branch-performance must only expose branch 10 (เชียงใหม่)
            var perfRes = Assert.IsType<OkObjectResult>(await reportsCtrl.GetBranchPerformance("all"));
            var perfJson = ToJsonElement(perfRes.Value);
            Assert.True(perfJson.GetProperty("isBranchScoped").GetBoolean());
            Assert.Equal(1, perfJson.GetProperty("branches").GetArrayLength());
            Assert.Equal(10, perfJson.GetProperty("branches")[0].GetProperty("branchId").GetInt32());
            Assert.Equal(100.0, perfJson.GetProperty("branches")[0].GetProperty("passRate").GetDouble());

            // 2) 1-Click own export (no branchId) returns only branch 10 trainee
            var ownExportRes = Assert.IsType<OkObjectResult>(await reportsCtrl.GetBranchTraineesExport(null, null, "all", "all"));
            var ownJson = ToJsonElement(ownExportRes.Value);
            Assert.Equal(1, ownJson.GetProperty("total").GetInt32());
            Assert.Equal("1000000000001", ownJson.GetProperty("rows")[0].GetProperty("nationId").GetString());

            // 3) Requesting forbidden branch 20 MUST return HTTP 403 Forbidden
            var forbidRes = Assert.IsType<ObjectResult>(await reportsCtrl.GetBranchTraineesExport(20, null, "all", "all"));
            Assert.Equal(403, forbidRes.StatusCode);
        }
    }
}
