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
    public class ExportTrackingTests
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

            var http = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(claims, "TestAuth"))
            };
            http.Request.Headers["User-Agent"] = "xUnit-Test-Agent/1.0";
            http.Request.Headers["X-Forwarded-For"] = "203.0.113.10";

            return new ControllerContext { HttpContext = http };
        }

        [Fact]
        public async Task ExportData_AutomaticallyRecordsAuditLog_AndSupportsFinalizeWithOwnershipCheck()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.Persons.Add(new Person { NationId = "1100500888001", TitleTh = "นาย", FirstNameTh = "สมชาย", LastNameTh = "ทดสอบ" });
            db.PersonRegistrations.Add(new PersonRegistration { Id = 101, NationId = "1100500888001", PdpaConsent = true });
            db.PersonAffiliations.Add(new PersonAffiliation { NationId = "1100500888001", BranchId = 1 });
            db.AgentBranches.Add(new MstAgentBranch { Id = 1, Name = "สาขากรุงเทพ", RegionId = 1 });
            await db.SaveChangesAsync();

            var reportsCtrl = new ReportsController(db)
            {
                ControllerContext = BuildContext("Admin", "auditor_admin", userId: 10)
            };

            var res = await reportsCtrl.ExportData(new ReportsController.ExportRequest
            {
                CustomColumns = true,
                FileFormat = "xlsx",
                PresetName = "Weekly Agent Roster",
                SelectedColumnKeys = new List<string> { "nationalId", "firstName", "lastName" }
            });

            var okRes = Assert.IsType<OkObjectResult>(res);
            var rows = ToJsonElement(okRes.Value);
            Assert.Equal(1, rows.GetArrayLength());

            var headerVal = reportsCtrl.Response.Headers["X-Export-Audit-Id"].FirstOrDefault();
            Assert.True(int.TryParse(headerVal, out int auditId) && auditId > 0);

            var log = db.ExportAuditLogs.FirstOrDefault(l => l.Id == auditId);
            Assert.NotNull(log);
            Assert.Equal("auditor_admin", log!.ExporterUsername);
            Assert.Equal("export_data", log.ReportSource);
            Assert.Equal("custom", log.ColumnMode);
            Assert.Equal("xlsx", log.FileFormat);
            Assert.Equal(1, log.RowCount);
            Assert.Equal("Weekly Agent Roster", log.PresetName);
            Assert.Equal("203.0.113.10", log.IpAddress);

            // Non-owner branch manager cannot finalize someone else's audit log
            var otherMgrCtrl = new ExportTrackingController(db)
            {
                ControllerContext = BuildContext("branch.manager", "mgr_other", userId: 99, allowedBranches: "2")
            };
            var forbidFin = await otherMgrCtrl.FinalizeExportLog(auditId, new ExportTrackingController.FinalizeExportLogRequest
            {
                FileName = "tampered.xlsx",
                Status = "Failed"
            });
            var objForbid = Assert.IsType<ObjectResult>(forbidFin);
            Assert.Equal(403, objForbid.StatusCode);

            // Owner finalizes filename & format
            var ownerCtrl = new ExportTrackingController(db)
            {
                ControllerContext = BuildContext("Admin", "auditor_admin", userId: 10)
            };
            var okFin = await ownerCtrl.FinalizeExportLog(auditId, new ExportTrackingController.FinalizeExportLogRequest
            {
                FileName = "ExportData_20261204.zip",
                FileFormat = "zip_xlsx",
                RowCount = 1,
                Status = "Success"
            });
            Assert.IsType<OkObjectResult>(okFin);

            var updated = db.ExportAuditLogs.First(l => l.Id == auditId);
            Assert.Equal("ExportData_20261204.zip", updated.FileName);
            Assert.Equal("zip_xlsx", updated.FileFormat);
        }

        [Fact]
        public async Task GetExportLogs_EnforcesApplicantDenyAndBranchManagerSelfScope()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.ExportAuditLogs.AddRange(
                new ExportAuditLog
                {
                    UserId = 1,
                    ExporterUsername = "superadmin",
                    ExporterRole = "Superadmin",
                    ReportSource = "export_data",
                    FileFormat = "xlsx",
                    RowCount = 500,
                    Status = "Success",
                    ExportedAt = DateTime.UtcNow
                },
                new ExportAuditLog
                {
                    UserId = 25,
                    ExporterUsername = "bm_chiangmai",
                    ExporterRole = "branch.manager",
                    ReportSource = "branch_roster",
                    FileFormat = "csv",
                    RowCount = 42,
                    Status = "Success",
                    ExportedAt = DateTime.UtcNow
                }
            );
            await db.SaveChangesAsync();

            // Applicant -> 403
            var appCtrl = new ExportTrackingController(db)
            {
                ControllerContext = BuildContext("Applicant", "1100500888001", userId: 50)
            };
            var appRes = await appCtrl.GetExportLogs();
            var appObj = Assert.IsType<ObjectResult>(appRes);
            Assert.Equal(403, appObj.StatusCode);

            // Branch Manager -> sees ONLY own logs
            var bmCtrl = new ExportTrackingController(db)
            {
                ControllerContext = BuildContext("branch.manager", "bm_chiangmai", userId: 25, allowedBranches: "2")
            };
            var bmRes = Assert.IsType<OkObjectResult>(await bmCtrl.GetExportLogs());
            var bmJson = ToJsonElement(bmRes.Value);
            Assert.Equal(1, bmJson.GetProperty("totalCount").GetInt32());
            Assert.Equal("bm_chiangmai", bmJson.GetProperty("items")[0].GetProperty("exporterUsername").GetString());

            // Admin -> sees all logs with totals
            var admCtrl = new ExportTrackingController(db)
            {
                ControllerContext = BuildContext("Admin", "adm1", userId: 2)
            };
            var admRes = Assert.IsType<OkObjectResult>(await admCtrl.GetExportLogs());
            var admJson = ToJsonElement(admRes.Value);
            Assert.Equal(2, admJson.GetProperty("totalCount").GetInt32());
            Assert.Equal(542, admJson.GetProperty("summary").GetProperty("totalRowsExported").GetInt64());
        }

        [Fact]
        public async Task SavedReportPresets_CreateUseUpdateDelete_RespectsOwnershipAndSharing()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            var adminCtrl = new ExportTrackingController(db)
            {
                ControllerContext = BuildContext("Admin", "admin_head", userId: 5)
            };
            var bmCtrl = new ExportTrackingController(db)
            {
                ControllerContext = BuildContext("branch.manager", "bm_user", userId: 21, allowedBranches: "1")
            };

            // Branch manager tries to create preset with isShared=true -> forced to personal (isShared=false)
            var bmCreateRes = Assert.IsType<OkObjectResult>(await bmCtrl.CreatePreset(new ExportTrackingController.SavePresetRequest
            {
                Name = "Branch 1 Weekly",
                ReportSource = "export_data",
                IsShared = true,
                Config = ToJsonElement(new { exportType = "main", courseTypeFilter = "ตัวแทน" })
            }));
            var bmPresetJson = ToJsonElement(bmCreateRes.Value);
            Assert.False(bmPresetJson.GetProperty("isShared").GetBoolean());

            // Admin creates shared preset
            var admCreateRes = Assert.IsType<OkObjectResult>(await adminCtrl.CreatePreset(new ExportTrackingController.SavePresetRequest
            {
                Name = "Shared LMS Template",
                ReportSource = "export_data",
                IsShared = true,
                Config = ToJsonElement(new { exportType = "bulk_lms" })
            }));
            int sharedId = ToJsonElement(admCreateRes.Value).GetProperty("id").GetInt32();

            // Branch manager sees both own personal preset + admin's shared preset
            var listBmRes = Assert.IsType<OkObjectResult>(await bmCtrl.GetPresets("export_data"));
            var listBmJson = ToJsonElement(listBmRes.Value);
            Assert.Equal(2, listBmJson.GetProperty("items").GetArrayLength());

            // Branch manager can mark shared preset as used, but cannot delete it (403)
            Assert.IsType<OkObjectResult>(await bmCtrl.MarkPresetUsed(sharedId));
            Assert.Equal(1, db.SavedReportPresets.First(p => p.Id == sharedId).UseCount);

            var forbidDel = Assert.IsType<ObjectResult>(await bmCtrl.DeletePreset(sharedId));
            Assert.Equal(403, forbidDel.StatusCode);

            // Admin updates and deletes shared preset
            var updRes = Assert.IsType<OkObjectResult>(await adminCtrl.UpdatePreset(sharedId, new ExportTrackingController.SavePresetRequest
            {
                Name = "Shared LMS Template v2",
                IsShared = true
            }));
            Assert.Equal("Shared LMS Template v2", ToJsonElement(updRes.Value).GetProperty("name").GetString());

            Assert.IsType<OkObjectResult>(await adminCtrl.DeletePreset(sharedId));
            Assert.Null(db.SavedReportPresets.FirstOrDefault(p => p.Id == sharedId));
        }

        [Fact]
        public async Task BranchTraineesExport_RecordsBranchRosterAuditLog()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.AgentRegions.Add(new MstAgentRegion { Id = 1, Name = "ภาคกลาง" });
            db.AgentBranches.Add(new MstAgentBranch { Id = 3, Name = "สาขานนทบุรี", RegionId = 1 });
            db.Persons.Add(new Person { NationId = "1100500777111", TitleTh = "นาง", FirstNameTh = "สายฝน", LastNameTh = "ใจดี" });
            db.PersonAffiliations.Add(new PersonAffiliation { NationId = "1100500777111", BranchId = 3, RegionId = 1 });
            db.PersonRegistrations.Add(new PersonRegistration { Id = 202, NationId = "1100500777111", PdpaConsent = true });
            await db.SaveChangesAsync();

            var reportsCtrl = new ReportsController(db)
            {
                ControllerContext = BuildContext("Admin", "branch_exporter", userId: 8)
            };

            var res = await reportsCtrl.GetBranchTraineesExport(branchId: 3, format: "csv", presetName: "Nonthaburi Weekly");
            var okRes = Assert.IsType<OkObjectResult>(res);
            var json = ToJsonElement(okRes.Value);
            int logId = json.GetProperty("exportLogId").GetInt32();
            Assert.Equal(1, json.GetProperty("total").GetInt32());

            var log = db.ExportAuditLogs.FirstOrDefault(l => l.Id == logId);
            Assert.NotNull(log);
            Assert.Equal("branch_roster", log!.ReportSource);
            Assert.Equal("csv", log.FileFormat);
            Assert.Equal(1, log.RowCount);
            Assert.Equal("Nonthaburi Weekly", log.PresetName);
            Assert.Contains("สาขานนทบุรี", log.BranchScope ?? "");
        }
    }
}
