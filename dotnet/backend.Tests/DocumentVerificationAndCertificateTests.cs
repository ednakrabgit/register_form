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

namespace backend.Tests
{
    public class DocumentVerificationAndCertificateTests
    {
        private static JsonElement ToJsonElement(object? value)
        {
            var json = JsonSerializer.Serialize(value);
            return JsonDocument.Parse(json).RootElement;
        }

        private static ControllerContext BuildContext(string role, string? nationId = null, string? allowedBranches = null, string username = "admin1")
        {
            var claims = new List<Claim>
            {
                new Claim(ClaimTypes.Name, username),
                new Claim(ClaimTypes.Role, role)
            };
            if (!string.IsNullOrEmpty(nationId)) claims.Add(new Claim("NationId", nationId));
            if (!string.IsNullOrEmpty(allowedBranches)) claims.Add(new Claim("AllowedBranchIds", allowedBranches));

            return new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(claims, "TestAuth"))
                }
            };
        }

        [Fact]
        public async Task DocumentQueue_FiltersMasterDegreeAndMissingDocs_AndEnforcesBranchScope()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.AgentBranches.AddRange(
                new MstAgentBranch { Id = 1, Name = "สาขากรุงเทพ", RegionId = 1 },
                new MstAgentBranch { Id = 2, Name = "สาขาเชียงใหม่", RegionId = 2 }
            );

            // Person A (Branch 1): claims MasterDegree, uploaded Profile only (missing IDCardFace, IDCard, MasterDegreeDoc)
            db.Persons.Add(new Person { NationId = "1100500900001", TitleTh = "นาย", FirstNameTh = "เอ", LastNameTh = "สาขาหนึ่ง" });
            db.PersonAffiliations.Add(new PersonAffiliation { NationId = "1100500900001", BranchId = 1 });
            db.PersonRegistrations.Add(new PersonRegistration { NationId = "1100500900001", PdpaConsent = true, DeductionPrivilege = "MasterDegree", MasterDegreeStatus = "เคยยื่นเอกสาร" });
            db.PersonDocuments.Add(new PersonDocument { Id = 10, NationId = "1100500900001", DocumentType = "Profile", FilePath = "https://example.com/a.jpg", VerifyStatus = "Pending" });

            // Person B (Branch 2): no MasterDegree, all 3 docs uploaded, IDCard Rejected
            db.Persons.Add(new Person { NationId = "1100500900002", TitleTh = "นาง", FirstNameTh = "บี", LastNameTh = "สาขาสอง" });
            db.PersonAffiliations.Add(new PersonAffiliation { NationId = "1100500900002", BranchId = 2 });
            db.PersonRegistrations.Add(new PersonRegistration { NationId = "1100500900002", PdpaConsent = true });
            db.PersonDocuments.AddRange(
                new PersonDocument { Id = 11, NationId = "1100500900002", DocumentType = "Profile", FilePath = "https://example.com/b1.jpg", VerifyStatus = "Approved" },
                new PersonDocument { Id = 12, NationId = "1100500900002", DocumentType = "IDCardFace", FilePath = "https://example.com/b2.jpg", VerifyStatus = "Approved" },
                new PersonDocument { Id = 13, NationId = "1100500900002", DocumentType = "IDCard", FilePath = "https://example.com/b3.jpg", VerifyStatus = "Rejected", RejectReason = "ภาพไม่ชัด" }
            );
            await db.SaveChangesAsync();

            // Admin sees both Pending (doc 10) and Missing (person A)
            var adminCtrl = new DocumentVerificationController(db) { ControllerContext = BuildContext("Admin") };
            var pendingRes = Assert.IsType<OkObjectResult>(await adminCtrl.GetQueue(status: "Pending", masterDegreeOnly: true));
            var pendingJson = ToJsonElement(pendingRes.Value);
            Assert.Single(pendingJson.GetProperty("items").EnumerateArray());
            Assert.Equal(10, pendingJson.GetProperty("items")[0].GetProperty("documentId").GetInt32());

            var missingRes = Assert.IsType<OkObjectResult>(await adminCtrl.GetQueue(status: "missing"));
            var missingJson = ToJsonElement(missingRes.Value);
            var missingPerson = Assert.Single(missingJson.GetProperty("items").EnumerateArray());
            Assert.Equal("1100500900001", missingPerson.GetProperty("nationId").GetString());
            var missingTypes = missingPerson.GetProperty("missingDocTypes").EnumerateArray().Select(x => x.GetString()).ToList();
            Assert.Contains("เอกสารวุฒิ ป.โท / ลดหย่อนชั่วโมง", missingTypes);

            // Branch Manager (Branch 2 only) sees ONLY Branch 2 docs & cannot verify (canVerify=false)
            var bmCtrl = new DocumentVerificationController(db) { ControllerContext = BuildContext("branch.manager", allowedBranches: "2") };
            var bmAll = Assert.IsType<OkObjectResult>(await bmCtrl.GetQueue(status: "all"));
            var bmJson = ToJsonElement(bmAll.Value);
            Assert.False(bmJson.GetProperty("canVerify").GetBoolean());
            Assert.All(bmJson.GetProperty("items").EnumerateArray(), x => Assert.Equal("1100500900002", x.GetProperty("nationId").GetString()));

            // Applicant is forbidden (403)
            var appCtrl = new DocumentVerificationController(db) { ControllerContext = BuildContext("Applicant", nationId: "1100500900001") };
            var appRes = Assert.IsType<ObjectResult>(await appCtrl.GetQueue());
            Assert.Equal(403, appRes.StatusCode);
        }

        [Fact]
        public async Task VerifyDocument_RequiresReasonOnReject_UpdatesEntityAndAuditLog_AndBlocksUnauthorizedRoles()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.Persons.Add(new Person { NationId = "1100500911111" });
            db.PersonDocuments.Add(new PersonDocument { Id = 77, NationId = "1100500911111", DocumentType = "IDCard", FilePath = "https://example.com/id.jpg", VerifyStatus = "Pending" });
            await db.SaveChangesAsync();

            var viewerCtrl = new DocumentVerificationController(db) { ControllerContext = BuildContext("Viewer") };
            var forbidden = Assert.IsType<ObjectResult>(await viewerCtrl.VerifyDocument(77, new DocumentVerificationController.VerifyDocumentRequest { Status = "Approved" }));
            Assert.Equal(403, forbidden.StatusCode);

            var adminCtrl = new DocumentVerificationController(db) { ControllerContext = BuildContext("Admin", username: "verifier_admin") };

            // Reject without reason -> 400 BadRequest
            var badReject = await adminCtrl.VerifyDocument(77, new DocumentVerificationController.VerifyDocumentRequest { Status = "Rejected", RejectReason = "  " });
            Assert.IsType<BadRequestObjectResult>(badReject);

            // Reject with reason -> OK
            var okReject = Assert.IsType<OkObjectResult>(await adminCtrl.VerifyDocument(77, new DocumentVerificationController.VerifyDocumentRequest { Status = "Rejected", RejectReason = "แสงสะท้อน อ่านเลขบัตรไม่ได้" }));
            Assert.Equal("Rejected", ToJsonElement(okReject.Value).GetProperty("verifyStatus").GetString());

            // Approve afterwards -> clears RejectReason
            var okApprove = Assert.IsType<OkObjectResult>(await adminCtrl.VerifyDocument(77, new DocumentVerificationController.VerifyDocumentRequest { Status = "Approved" }));
            Assert.Equal("Approved", ToJsonElement(okApprove.Value).GetProperty("verifyStatus").GetString());

            var doc = await db.PersonDocuments.FirstAsync(d => d.Id == 77);
            Assert.Equal("Approved", doc.VerifyStatus);
            Assert.Null(doc.RejectReason);
            Assert.Equal("verifier_admin", doc.VerifiedBy);
            Assert.NotNull(doc.VerifiedAt);
            Assert.True(await db.RegistrationHistoriesNew.AnyAsync(h => h.NationId == "1100500911111" && h.EditedByType == "doc_verify"));
        }

        [Fact]
        public async Task CertificateController_GeneratesAndVerifiesSignedQrTokens_WithApplicantIsolation()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.RenewPillars.AddRange(
                new MstRenewPillar { Id = 1, Name = "Pillar 1", DisplayOrder = 1 },
                new MstRenewPillar { Id = 2, Name = "Pillar 2", DisplayOrder = 2 },
                new MstRenewPillar { Id = 3, Name = "Pillar 3", DisplayOrder = 3 }
            );
            db.RenewCourses.Add(new MstRenewCourse { Id = 1, Name = "การประกันภัยต่อ", DefaultPillarId = 1, DisplayOrder = 1 });
            db.Persons.Add(new Person { NationId = "1100500922222", TitleTh = "นาย", FirstNameTh = "สมศักดิ์", LastNameTh = "ใบรับรอง" });
            db.PersonLicenses.Add(new PersonLicense { NationId = "1100500922222", LicenseNo = "6602000123", CourseType = "ตัวแทน" });
            db.PersonCourses.Add(new PersonCourse { NationId = "1100500922222", CourseId = 9 });
            db.TrainingResults.Add(new TrnTrainingResult
            {
                Id = 888,
                NationId = "1100500922222",
                TrainingCourseCode = "ตนว4642037",
                TrainingCourseName = "ขอต่ออายุใบอนุญาตครั้งที่ 4",
                SubjectNames = "การประกันภัยต่อ",
                TrainingDateDisplay = "15 มีนาคม 2569",
                TrainingStatus = "ผ่าน",
                ScorePercent = "90%",
                StampDate = DateTime.UtcNow.AddDays(-1)
            });
            await db.SaveChangesAsync();

            // Other applicant rejected 403
            var otherAppCtrl = new CertificateController(db) { ControllerContext = BuildContext("Applicant", nationId: "9999999999999") };
            var forbidden = Assert.IsType<ObjectResult>(await otherAppCtrl.GetCertificateData("1100500922222"));
            Assert.Equal(403, forbidden.StatusCode);

            // Owner applicant succeeds
            var ownerCtrl = new CertificateController(db) { ControllerContext = BuildContext("Applicant", nationId: "1100500922222") };
            var dataRes = Assert.IsType<OkObjectResult>(await ownerCtrl.GetCertificateData("1100500922222"));
            var dataJson = ToJsonElement(dataRes.Value);
            var transcriptCode = dataJson.GetProperty("transcriptVerifyCode").GetString();
            var roundCertCode = dataJson.GetProperty("roundCertificates")[0].GetProperty("verifyCode").GetString();
            Assert.False(string.IsNullOrWhiteSpace(transcriptCode));
            Assert.False(string.IsNullOrWhiteSpace(roundCertCode));

            // Anonymous QR verification works for both transcript and round certificate
            var anonCtrl = new CertificateController(db) { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() } };
            var verifyTranscript = Assert.IsType<OkObjectResult>(await anonCtrl.VerifyCertificate(transcriptCode!));
            var vtJson = ToJsonElement(verifyTranscript.Value);
            Assert.True(vtJson.GetProperty("valid").GetBoolean());
            Assert.Equal("transcript_5y", vtJson.GetProperty("certificateType").GetString());
            Assert.Equal("XXXXXXX922222", vtJson.GetProperty("maskedNationId").GetString());

            var verifyRound = Assert.IsType<OkObjectResult>(await anonCtrl.VerifyCertificate(roundCertCode!));
            var vrJson = ToJsonElement(verifyRound.Value);
            Assert.True(vrJson.GetProperty("valid").GetBoolean());
            Assert.Equal("course_cert", vrJson.GetProperty("certificateType").GetString());
            Assert.Equal(888, vrJson.GetProperty("roundCertificate").GetProperty("stampId").GetInt32());

            // Invalid code returns 404
            Assert.IsType<NotFoundObjectResult>(await anonCtrl.VerifyCertificate("invalid-tampered-code"));
        }
    }
}
