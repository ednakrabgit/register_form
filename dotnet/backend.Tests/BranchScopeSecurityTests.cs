using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using ClosedXML.Excel;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.FileProviders;
using Xunit;
using backend.Common;
using backend.Controllers;
using backend.Models;
using backend.Repositories;
using backend.Services;

namespace backend.Tests
{
    public class BranchScopeSecurityTests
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

        private static readonly JsonSerializerOptions CamelJson = new()
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase
        };

        private static JsonElement ToJsonElement(object? value)
        {
            var json = JsonSerializer.Serialize(value, CamelJson);
            return JsonDocument.Parse(json).RootElement;
        }

        private static ControllerContext BuildContext(string role, int userId = 0, string username = "user1", string? allowedBranches = null, string? nationId = null)
        {
            var claims = new List<Claim>
            {
                new(ClaimTypes.Name, username),
                new(ClaimTypes.Role, role)
            };
            if (userId > 0) claims.Add(new(ClaimTypes.NameIdentifier, userId.ToString()));
            if (!string.IsNullOrEmpty(allowedBranches)) claims.Add(new("AllowedBranchIds", allowedBranches));
            if (!string.IsNullOrEmpty(nationId)) claims.Add(new("NationId", nationId));

            return new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(claims, "TestAuth"))
                }
            };
        }

        private static void SeedTwoBranches(backend.Data.AppDbContext db)
        {
            db.AgentRegions.Add(new MstAgentRegion { Id = 1, Name = "ภาค 1" });
            db.AgentBranches.AddRange(
                new MstAgentBranch { Id = 11, Name = "พัทยา", RegionId = 1 },
                new MstAgentBranch { Id = 12, Name = "ชลบุรี", RegionId = 1 }
            );

            db.Persons.AddRange(
                new Person { NationId = "1100500111111", TitleTh = "นาย", FirstNameTh = "สมชาย", LastNameTh = "พัทยา", EmailAlt = "p11@viriyah.co.th", PhoneOtp = "0811111111" },
                new Person { NationId = "1100500222222", TitleTh = "นาง", FirstNameTh = "สมหญิง", LastNameTh = "ชลบุรี", EmailAlt = "p12@viriyah.co.th", PhoneOtp = "0822222222" }
            );

            db.PersonAffiliations.AddRange(
                new PersonAffiliation { NationId = "1100500111111", BranchId = 11, BrokerType = "agent" },
                new PersonAffiliation { NationId = "1100500222222", BranchId = 12, BrokerType = "agent" }
            );

            db.PersonRegistrations.AddRange(
                new PersonRegistration { Id = 101, NationId = "1100500111111", PdpaConsent = true },
                new PersonRegistration { Id = 102, NationId = "1100500222222", PdpaConsent = true }
            );

            db.Registers.AddRange(
                new Register { Id = 201, NationalId = "1100500111111", FirstNameTh = "สมชาย", LastNameTh = "พัทยา", Phone = "0811111111", Email = "p11@viriyah.co.th" },
                new Register { Id = 202, NationalId = "1100500222222", FirstNameTh = "สมหญิง", LastNameTh = "ชลบุรี", Phone = "0822222222", Email = "p12@viriyah.co.th" }
            );
            db.SaveChanges();
        }

        [Fact]
        public async Task BranchScopeHelper_EnforcesBranchScopeForNonSuperadminWithBranches_AndChecksDbRbac()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            var roleBm = new Role { Id = 7, RoleCode = "branch.manager", RoleName = "BM" };
            var roleAdmin = new Role { Id = 2, RoleCode = "Admin", RoleName = "Admin" };
            db.Roles.AddRange(roleBm, roleAdmin);
            db.RolePermissions.AddRange(
                new RolePermission { RoleId = 7, MenuKey = "trainees", CanView = true, CanEdit = true },
                new RolePermission { RoleId = 7, MenuKey = "document_queue", CanView = true, CanEdit = false }
            );

            var scopedAdmin = new User { Id = 50, Username = "admin_b11", PasswordHash = "x", Role = "Admin", AllowedBranchIds = "11", IsActive = true };
            var superadmin = new User { Id = 1, Username = "sa", PasswordHash = "x", Role = "Superadmin", AllowedBranchIds = "11", IsActive = true };
            db.Users.AddRange(scopedAdmin, superadmin);
            await db.SaveChangesAsync();

            var adminHttp = BuildContext("Admin", userId: 50, username: "admin_b11").HttpContext;
            var adminCtx = BranchScopeHelper.GetCallerContext(adminHttp, db);
            Assert.True(adminCtx.IsBranchScoped);
            Assert.Equal(new HashSet<int> { 11 }, adminCtx.AllowedBranchIds);

            var saHttp = BuildContext("Superadmin", userId: 1, username: "sa").HttpContext;
            var saCtx = BranchScopeHelper.GetCallerContext(saHttp, db);
            Assert.False(saCtx.IsBranchScoped);

            var bmCtx = new CallerContextInfo { Role = "branch.manager", AllowedBranchIds = new HashSet<int> { 11 }, IsBranchScoped = true };
            Assert.True(await BranchScopeHelper.HasMenuPermissionAsync(db, bmCtx, "trainees", requireEdit: true));
            Assert.True(await BranchScopeHelper.HasMenuPermissionAsync(db, bmCtx, "document_queue", requireEdit: false));
            Assert.False(await BranchScopeHelper.HasMenuPermissionAsync(db, bmCtx, "document_queue", requireEdit: true));
            Assert.False(await BranchScopeHelper.HasMenuPermissionAsync(db, bmCtx, "users", requireEdit: false));
            Assert.True(await BranchScopeHelper.HasMenuPermissionAsync(db, saCtx, "document_queue", requireEdit: true));
        }

        [Fact]
        public async Task AdminController_RespectsRbacEdit_AndBlocksCrossBranchEditMoveOrDelete()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            SeedTwoBranches(db);

            db.Roles.Add(new Role { Id = 7, RoleCode = "branch.manager", RoleName = "BM" });
            db.RolePermissions.Add(new RolePermission { RoleId = 7, MenuKey = "trainees", CanView = true, CanEdit = true });
            db.Users.Add(new User { Id = 70, Username = "bm11", PasswordHash = "x", Role = "branch.manager", AllowedBranchIds = "11", IsActive = true });
            await db.SaveChangesAsync();

            var adminCtrl = new AdminController(new RegisterRepository(db))
            {
                ControllerContext = BuildContext("branch.manager", userId: 70, username: "bm11", allowedBranches: "11")
            };

            // 1. Editing trainee in Branch 12 -> 403
            var crossEdit = await adminCtrl.UpdateTraineeFull("1100500222222", new Person
            {
                NationId = "1100500222222",
                FirstNameTh = "แอบแก้",
                EmailAlt = "p12@viriyah.co.th"
            }, db);
            Assert.Equal(403, Assert.IsType<ObjectResult>(crossEdit).StatusCode);

            // 2. Trying to move own Branch 11 trainee to Branch 12 -> 403
            var crossMove = await adminCtrl.UpdateTraineeFull("1100500111111", new Person
            {
                NationId = "1100500111111",
                FirstNameTh = "สมชาย",
                EmailAlt = "p11@viriyah.co.th",
                Affiliations = new List<PersonAffiliation> { new() { BranchId = 12, BrokerType = "agent" } }
            }, db);
            Assert.Equal(403, Assert.IsType<ObjectResult>(crossMove).StatusCode);

            // 3. Editing trainee in own Branch 11 when RBAC trainees.CanEdit=true -> 200 OK
            var ownEdit = await adminCtrl.UpdateTraineeFull("1100500111111", new Person
            {
                NationId = "1100500111111",
                TitleTh = "นาย",
                FirstNameTh = "สมชายอัปเดต",
                LastNameTh = "พัทยา",
                EmailAlt = "p11@viriyah.co.th",
                PhoneOtp = "0811111111",
                Affiliations = new List<PersonAffiliation> { new() { BranchId = 11, BrokerType = "agent" } }
            }, db);
            Assert.IsType<OkObjectResult>(ownEdit);

            // 4. Deleting Register 202 (Branch 12) -> 403
            var crossDelete = await adminCtrl.DeleteTrainee(202, db);
            Assert.Equal(403, Assert.IsType<ObjectResult>(crossDelete).StatusCode);
        }

        [Fact]
        public async Task DocumentVerification_EnforcesRbacCanEdit_AndBranchScope()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            SeedTwoBranches(db);

            db.PersonDocuments.AddRange(
                new PersonDocument { Id = 1, NationId = "1100500111111", DocumentType = "IDCard", FilePath = "https://example.com/1.jpg", VerifyStatus = "Pending" },
                new PersonDocument { Id = 2, NationId = "1100500222222", DocumentType = "IDCard", FilePath = "https://example.com/2.jpg", VerifyStatus = "Pending" }
            );
            db.Roles.Add(new Role { Id = 7, RoleCode = "branch.manager", RoleName = "BM" });
            var perm = new RolePermission { RoleId = 7, MenuKey = "document_queue", CanView = true, CanEdit = true };
            db.RolePermissions.Add(perm);
            db.Users.Add(new User { Id = 71, Username = "bm_doc", PasswordHash = "x", Role = "branch.manager", AllowedBranchIds = "11", IsActive = true });
            await db.SaveChangesAsync();

            var docCtrl = new DocumentVerificationController(db)
            {
                ControllerContext = BuildContext("branch.manager", userId: 71, username: "bm_doc", allowedBranches: "11")
            };

            // When CanEdit=true: GetQueue.canVerify=true, verify own branch -> OK, other branch -> 403
            var qOk = Assert.IsType<OkObjectResult>(await docCtrl.GetQueue(status: "all"));
            Assert.True(ToJsonElement(qOk.Value).GetProperty("canVerify").GetBoolean());

            var ownVerify = await docCtrl.VerifyDocument(1, new DocumentVerificationController.VerifyDocumentRequest { Status = "Approved" });
            Assert.IsType<OkObjectResult>(ownVerify);

            var otherVerify = await docCtrl.VerifyDocument(2, new DocumentVerificationController.VerifyDocumentRequest { Status = "Approved" });
            Assert.Equal(403, Assert.IsType<ObjectResult>(otherVerify).StatusCode);

            // Turn off CanEdit -> 403 even on own branch
            perm.CanEdit = false;
            await db.SaveChangesAsync();
            var noPermVerify = await docCtrl.VerifyDocument(1, new DocumentVerificationController.VerifyDocumentRequest { Status = "Pending" });
            Assert.Equal(403, Assert.IsType<ObjectResult>(noPermVerify).StatusCode);
        }

        [Fact]
        public async Task DataToolsController_EnforcesBranchScopeAcrossReadAndMutations()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            SeedTwoBranches(db);

            db.Persons.First(p => p.NationId == "1100500222222").FirstNameTh = "สมชาย"; // intentional duplicate name with branch 11
            db.TrainingResults.AddRange(
                new TrnTrainingResult { Id = 301, NationId = "1100500111111", TrainingStatus = "ผ่าน 1/2 วิชา", TrainingCourseCode = "A4" },
                new TrnTrainingResult { Id = 302, NationId = "1100500222222", TrainingStatus = "ผ่าน 1/2 วิชา", TrainingCourseCode = "A4" }
            );
            db.Roles.Add(new Role { Id = 7, RoleCode = "branch.manager", RoleName = "BM" });
            db.RolePermissions.Add(new RolePermission { RoleId = 7, MenuKey = "data_tools", CanView = true, CanEdit = true });
            db.Users.Add(new User { Id = 72, Username = "bm_dt", PasswordHash = "x", Role = "branch.manager", AllowedBranchIds = "11", IsActive = true });
            await db.SaveChangesAsync();

            var ctrl = new DataToolsController(db)
            {
                ControllerContext = BuildContext("branch.manager", userId: 72, username: "bm_dt", allowedBranches: "11")
            };

            // Partial passes returns only branch 11
            var ppRes = Assert.IsType<OkObjectResult>(await ctrl.GetPartialPasses(status: "all"));
            var items = ToJsonElement(ppRes.Value).GetProperty("items");
            Assert.Single(items.EnumerateArray());
            Assert.Equal("1100500111111", items[0].GetProperty("nationId").GetString());

            // Resolve branch 12 row -> 403
            var res403 = await ctrl.ResolvePartialPass(302, new DataToolsController.ResolvePartialPassRequest { Action = "mark_failed" });
            Assert.Equal(403, Assert.IsType<ObjectResult>(res403).StatusCode);

            // QuickFix branch 12 person -> 403
            var qf403 = await ctrl.QuickFixPerson("1100500222222", new DataToolsController.QuickFixPersonRequest { PhoneOtp = "0899999999" });
            Assert.Equal(403, Assert.IsType<ObjectResult>(qf403).StatusCode);

            // Merge cross-branch -> 403
            var merge403 = await ctrl.MergePersons(new DataToolsController.MergePersonsRequest
            {
                PrimaryNationId = "1100500111111",
                DuplicateNationId = "1100500222222"
            });
            Assert.Equal(403, Assert.IsType<ObjectResult>(merge403).StatusCode);

            // ScanDuplicates never exposes branch 12 person
            var dupRes = Assert.IsType<OkObjectResult>(await ctrl.ScanDuplicates("name"));
            Assert.Equal(0, ToJsonElement(dupRes.Value).GetProperty("summary").GetProperty("duplicateNameGroups").GetInt32());
        }

        [Fact]
        public async Task UsersController_EnforcesMenuRbacAndBranchScope()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            SeedTwoBranches(db);

            db.Roles.Add(new Role { Id = 7, RoleCode = "branch.manager", RoleName = "BM" });
            var usersPerm = new RolePermission { RoleId = 7, MenuKey = "users", CanView = true, CanEdit = false };
            db.RolePermissions.Add(usersPerm);

            var bm11 = new User { Id = 80, Username = "bm_u11", PasswordHash = "x", Role = "branch.manager", AllowedBranchIds = "11", IsActive = true };
            var app11 = new User { Id = 81, Username = "app11", PasswordHash = "x", Role = "Applicant", NationId = "1100500111111", IsActive = true };
            var app12 = new User { Id = 82, Username = "app12", PasswordHash = "x", Role = "Applicant", NationId = "1100500222222", IsActive = true };
            db.Users.AddRange(bm11, app11, app12);
            await db.SaveChangesAsync();

            var ctrl = new UsersController(db)
            {
                ControllerContext = BuildContext("branch.manager", userId: 80, username: "bm_u11", allowedBranches: "11")
            };

            // GetUsers filters out branch 12 applicant
            var listRes = Assert.IsType<OkObjectResult>(await ctrl.GetUsers(null, null, null));
            var listUsernames = ToJsonElement(listRes.Value).EnumerateArray().Select(x => x.GetProperty("username").GetString()).ToList();
            Assert.Contains("bm_u11", listUsernames);
            Assert.Contains("app11", listUsernames);
            Assert.DoesNotContain("app12", listUsernames);

            // GetUser for branch 12 -> 403
            Assert.Equal(403, Assert.IsType<ObjectResult>(await ctrl.GetUser(82)).StatusCode);

            // Without users.CanEdit -> ChangePassword on own-branch Applicant returns 403
            Assert.Equal(403, Assert.IsType<ObjectResult>(await ctrl.ChangePassword(81, new UsersController.ChangePasswordDto { NewPassword = "newpass" })).StatusCode);

            // Grant users.CanEdit=true
            usersPerm.CanEdit = true;
            await db.SaveChangesAsync();

            // Cannot assign branch 12 when creating user
            var create403 = await ctrl.CreateUser(new UsersController.CreateUserDto
            {
                Username = "new_app_12",
                Password = "password123",
                Role = "Applicant",
                AllowedBranchIds = new List<int> { 12 }
            });
            Assert.Equal(403, Assert.IsType<ObjectResult>(create403).StatusCode);

            // Can change password for own-branch Applicant
            Assert.IsType<OkObjectResult>(await ctrl.ChangePassword(81, new UsersController.ChangePasswordDto { NewPassword = "newpass1" }));
        }

        [Fact]
        public async Task AuditLog_Person_Enquiry_Config_SystemLog_Attendance_And_TrainingStamp_EnforceBranchScopeAndRbac()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            SeedTwoBranches(db);

            db.Roles.Add(new Role { Id = 7, RoleCode = "branch.manager", RoleName = "BM" });
            db.RolePermissions.AddRange(
                new RolePermission { RoleId = 7, MenuKey = "audit_logs", CanView = true, CanEdit = false },
                new RolePermission { RoleId = 7, MenuKey = "attendance", CanView = true, CanEdit = true },
                new RolePermission { RoleId = 7, MenuKey = "training_import", CanView = true, CanEdit = true },
                new RolePermission { RoleId = 7, MenuKey = "config", CanView = false, CanEdit = false },
                new RolePermission { RoleId = 7, MenuKey = "system_logs", CanView = false, CanEdit = false }
            );
            db.Users.Add(new User { Id = 90, Username = "bm_90", PasswordHash = "x", Role = "branch.manager", AllowedBranchIds = "11", IsActive = true });
            db.RegisterHistories.AddRange(
                new RegisterHistory { Id = 1, RegisterId = 201, CreatedBy = "a1", EditedByType = "admin", CreatedAt = DateTime.UtcNow },
                new RegisterHistory { Id = 2, RegisterId = 202, CreatedBy = "a2", EditedByType = "admin", CreatedAt = DateTime.UtcNow }
            );
            await db.SaveChangesAsync();

            var bmContext = BuildContext("branch.manager", userId: 90, username: "bm_90", allowedBranches: "11");

            // 1. AuditLogController scopes GetAll & blocks GetByRegisterId(202)
            var auditCtrl = new AuditLogController(new RegisterHistoryRepository(db)) { ControllerContext = bmContext };
            var auditAll = Assert.IsType<OkObjectResult>(await auditCtrl.GetAll(db));
            var regIds = ToJsonElement(auditAll.Value).EnumerateArray().Select(x => x.GetProperty("registerId").GetInt32()).ToList();
            Assert.Single(regIds);
            Assert.Equal(201, regIds[0]);
            Assert.Equal(403, Assert.IsType<ObjectResult>(await auditCtrl.GetByRegisterId(202, db)).StatusCode);

            // 2. PersonController blocks Branch 12
            var personCtrl = new PersonController(db, null!) { ControllerContext = bmContext };
            Assert.Equal(403, Assert.IsType<ObjectResult>(await personCtrl.GetPerson("1100500222222")).StatusCode);
            Assert.Equal(403, Assert.IsType<ObjectResult>(await personCtrl.GetTrainingHoursSummary("1100500222222")).StatusCode);

            // 3. EnquiryController blocks Branch 12
            var enqCtrl = new EnquiryController(db) { ControllerContext = bmContext };
            Assert.Equal(403, Assert.IsType<ObjectResult>(await enqCtrl.GetByQuery(null, null, null, "1100500222222")).StatusCode);

            // 4. ConfigController & SystemLogController block branch-scoped users
            var cfgCtrl = new ConfigController(db, new StubWebHostEnvironment()) { ControllerContext = bmContext };
            Assert.Equal(403, Assert.IsType<ObjectResult>(await cfgCtrl.UpdateConfigs(new Dictionary<string, string> { ["SYSTEM_IS_ONLINE"] = "true" })).StatusCode);

            var sysLogCtrl = new SystemLogController { ControllerContext = bmContext };
            Assert.Equal(403, Assert.IsType<ObjectResult>(await sysLogCtrl.GetLogFiles(db)).StatusCode);

            // 5. AttendanceController CheckIn allowed on Branch 11, blocked on Branch 12
            var attCtrl = new AttendanceController(db) { ControllerContext = bmContext };
            Assert.IsType<OkObjectResult>(await attCtrl.CheckIn(new AttendanceController.CheckInRequest { CodeOrNationId = "1100500111111" }));
            Assert.Equal(403, Assert.IsType<ObjectResult>(await attCtrl.CheckIn(new AttendanceController.CheckInRequest { CodeOrNationId = "1100500222222" })).StatusCode);

            // 6. TrainingStampController Preview blocks uploaded Excel containing Branch 12 NationId
            using var wb = new XLWorkbook();
            var ws = wb.AddWorksheet("Sheet1");
            ws.Cell(3, 5).Value = "AG_LICENSE";
            ws.Cell(3, 6).Value = "AG_ID_CARD";
            ws.Cell(4, 5).Value = "6001000222";
            ws.Cell(4, 6).Value = "1100500222222";
            ws.Cell(4, 12).Value = "อนุมัติ";
            using var ms = new System.IO.MemoryStream();
            wb.SaveAs(ms);
            ms.Position = 0;
            IFormFile excelFile = new FormFile(ms, 0, ms.Length, "file", "test.xlsx");

            var stampCtrl = new TrainingStampController(new TrainingImportService(db), db) { ControllerContext = bmContext };
            var stampRes = await stampCtrl.Preview(excelFile);
            Assert.Equal(403, Assert.IsType<ObjectResult>(stampRes).StatusCode);
        }
    }
}
