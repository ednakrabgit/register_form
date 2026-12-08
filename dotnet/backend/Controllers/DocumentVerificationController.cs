using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using backend.Common;
using backend.Data;
using backend.Models;
using backend.Services;

namespace backend.Controllers
{
    [Route("api/documents")]
    [ApiController]
    [Authorize]
    public class DocumentVerificationController : ControllerBase
    {
        private readonly AppDbContext _context;

        public DocumentVerificationController(AppDbContext context)
        {
            _context = context;
        }

        public static string GetDocumentTypeLabel(string? docType)
        {
            if (string.IsNullOrWhiteSpace(docType)) return "เอกสารแนบ";
            return docType.Trim().ToLowerInvariant() switch
            {
                "profile" => "รูปถ่ายหน้าตรง",
                "idcardface" or "idcardwithface" => "รูปถ่ายถือบัตรประชาชน",
                "idcard" => "สำเนาบัตรประชาชน",
                "masterdegreedoc" or "masterdegree" => "เอกสารวุฒิ ป.โท / ลดหย่อนชั่วโมง",
                "licensedoc" or "license" => "สำเนาใบอนุญาตตัวแทน/นายหน้า",
                _ => docType.Trim()
            };
        }

        public class VerifyDocumentRequest
        {
            public string Status { get; set; } = "Approved"; // "Approved" | "Rejected" | "Pending"
            public string? RejectReason { get; set; }
        }

        [HttpGet("queue")]
        public async Task<IActionResult> GetQueue(
            [FromQuery] string? status = "Pending",
            [FromQuery] string? docType = null,
            [FromQuery] bool masterDegreeOnly = false,
            [FromQuery] bool missingOnly = false,
            [FromQuery] int? branchId = null,
            [FromQuery] string? search = null)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (string.IsNullOrWhiteSpace(caller.Role) ||
                string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงคิวตรวจสอบเอกสาร" });
            }

            HashSet<string>? allowedNationIds = null;
            if (caller.IsBranchScoped)
            {
                allowedNationIds = await BranchScopeHelper.GetAllowedNationIdsAsync(_context, caller.AllowedBranchIds);
            }

            var allBranches = await _context.AgentBranches.AsNoTracking().OrderBy(b => b.Name).ToListAsync();
            var branchDict = allBranches.ToDictionary(b => b.Id, b => b.Name);
            var branchByNorm = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            foreach (var b in allBranches)
            {
                var norm = BranchScopeHelper.NormalizeBranchName(b.Name);
                if (!string.IsNullOrEmpty(norm) && !branchByNorm.ContainsKey(norm))
                    branchByNorm[norm] = b.Id;
            }

            var titles = await _context.Titles.AsNoTracking().ToDictionaryAsync(t => t.Id.ToString(), t => t.Name ?? "");
            var persons = await _context.Persons.AsNoTracking()
                .Select(p => new { p.NationId, p.TitleTh, p.FirstNameTh, p.LastNameTh, p.PhoneOtp })
                .ToListAsync();
            if (allowedNationIds != null)
            {
                persons = persons.Where(p => p.NationId != null && allowedNationIds.Contains(p.NationId)).ToList();
            }

            var personDict = persons
                .Where(p => !string.IsNullOrEmpty(p.NationId))
                .ToDictionary(p => p.NationId!, p => p, StringComparer.Ordinal);

            var regs = await _context.PersonRegistrations.AsNoTracking()
                .OrderByDescending(r => r.Id)
                .Select(r => new { r.NationId, r.DeductionPrivilege, r.MasterDegreeStatus, r.start_time })
                .ToListAsync();
            var regByNation = regs
                .Where(r => !string.IsNullOrEmpty(r.NationId))
                .GroupBy(r => r.NationId!)
                .ToDictionary(g => g.Key, g => g.First(), StringComparer.Ordinal);

            var lics = await _context.PersonLicenses.AsNoTracking()
                .OrderByDescending(l => l.Id)
                .Select(l => new { l.NationId, l.LicenseNo, l.CourseType })
                .ToListAsync();
            var licByNation = lics
                .Where(l => !string.IsNullOrEmpty(l.NationId))
                .GroupBy(l => l.NationId!)
                .ToDictionary(g => g.Key, g => g.First(), StringComparer.Ordinal);

            var affs = await _context.PersonAffiliations.AsNoTracking()
                .OrderByDescending(a => a.Id)
                .Select(a => new { a.NationId, a.BranchId, a.BrokerBranch, a.ViriyahAgentCode })
                .ToListAsync();
            var affByNation = affs
                .Where(a => !string.IsNullOrEmpty(a.NationId))
                .GroupBy(a => a.NationId!)
                .ToDictionary(g => g.Key, g => g.First(), StringComparer.Ordinal);

            var docs = await _context.PersonDocuments.AsNoTracking()
                .Select(d => new
                {
                    d.Id,
                    d.NationId,
                    d.DocumentType,
                    d.FilePath,
                    d.UploadedAt,
                    d.VerifyStatus,
                    d.RejectReason,
                    d.VerifiedBy,
                    d.VerifiedAt
                })
                .ToListAsync();

            if (allowedNationIds != null)
            {
                docs = docs.Where(d => d.NationId != null && allowedNationIds.Contains(d.NationId)).ToList();
            }

            var docsByNation = docs
                .Where(d => !string.IsNullOrEmpty(d.NationId))
                .GroupBy(d => d.NationId!, StringComparer.Ordinal)
                .ToDictionary(g => g.Key, g => g.ToList(), StringComparer.Ordinal);

            int? ResolvePersonBranchId(string nid)
            {
                if (!affByNation.TryGetValue(nid, out var aff)) return null;
                if (aff.BranchId.HasValue && branchDict.ContainsKey(aff.BranchId.Value)) return aff.BranchId.Value;
                if (!string.IsNullOrWhiteSpace(aff.BrokerBranch))
                {
                    var norm = BranchScopeHelper.NormalizeBranchName(aff.BrokerBranch);
                    if (!string.IsNullOrEmpty(norm) && branchByNorm.TryGetValue(norm, out var id)) return id;
                }
                return null;
            }

            string FormatFullName(string nid)
            {
                if (!personDict.TryGetValue(nid, out var p)) return nid;
                var t = !string.IsNullOrEmpty(p.TitleTh) && titles.TryGetValue(p.TitleTh, out var tn) ? tn : (p.TitleTh ?? "");
                return $"{t}{p.FirstNameTh} {p.LastNameTh}".Trim();
            }

            // Compute summary stats
            int pendingCnt = 0;
            int approvedCnt = 0;
            int rejectedCnt = 0;
            int masterDegPendingCnt = 0;

            var docItems = new List<dynamic>();
            var scheme = Request.Headers["X-Forwarded-Proto"].FirstOrDefault() ?? Request.Scheme;
            var host = Request.Headers["X-Forwarded-Host"].FirstOrDefault() ?? Request.Host.Value;

            foreach (var d in docs)
            {
                var nid = d.NationId ?? "";
                if (string.IsNullOrEmpty(nid)) continue;
                var bId = ResolvePersonBranchId(nid);
                if (branchId.HasValue && bId != branchId.Value) continue;

                regByNation.TryGetValue(nid, out var regInfo);
                bool hasMasterClaim = regInfo != null && TrainingHoursHelper.HasDeductionPrivilege(regInfo.DeductionPrivilege);
                if (masterDegreeOnly && !hasMasterClaim) continue;

                var vs = string.IsNullOrWhiteSpace(d.VerifyStatus) ? "Pending" : d.VerifyStatus.Trim();
                if (string.Equals(vs, "Pending", StringComparison.OrdinalIgnoreCase))
                {
                    pendingCnt++;
                    if (hasMasterClaim) masterDegPendingCnt++;
                }
                else if (string.Equals(vs, "Approved", StringComparison.OrdinalIgnoreCase)) approvedCnt++;
                else if (string.Equals(vs, "Rejected", StringComparison.OrdinalIgnoreCase)) rejectedCnt++;

                licByNation.TryGetValue(nid, out var licInfo);
                affByNation.TryGetValue(nid, out var affInfo);
                personDict.TryGetValue(nid, out var pInfo);
                var bName = bId.HasValue && branchDict.TryGetValue(bId.Value, out var bn) ? bn : (affInfo?.BrokerBranch ?? "ไม่ระบุสาขา");
                var fullName = FormatFullName(nid);

                var isExternalUrl = !string.IsNullOrWhiteSpace(d.FilePath) &&
                    (d.FilePath.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
                     d.FilePath.StartsWith("http://", StringComparison.OrdinalIgnoreCase));
                var fileUrl = isExternalUrl ? d.FilePath! : $"{scheme}://{host}/api/admin/documents/{d.Id}/file";

                docItems.Add(new
                {
                    rowKey = $"doc-{d.Id}",
                    documentId = d.Id,
                    nationId = nid,
                    fullName,
                    phone = pInfo?.PhoneOtp ?? "",
                    branchId = bId,
                    branchName = bName,
                    licenseNo = licInfo?.LicenseNo ?? "",
                    agentCode = affInfo?.ViriyahAgentCode ?? "",
                    hasDeductionPrivilege = hasMasterClaim,
                    deductionPrivilege = regInfo?.DeductionPrivilege ?? "",
                    masterDegreeStatus = regInfo?.MasterDegreeStatus ?? "",
                    documentType = d.DocumentType ?? "",
                    documentTypeLabel = GetDocumentTypeLabel(d.DocumentType),
                    verifyStatus = vs,
                    rejectReason = d.RejectReason ?? "",
                    verifiedBy = d.VerifiedBy ?? "",
                    verifiedAt = d.VerifiedAt,
                    uploadedAt = d.UploadedAt,
                    fileUrl,
                    isMissing = false,
                    missingDocTypes = Array.Empty<string>()
                });
            }

            // Compute missing document persons (for missingOnly / status === "missing")
            var missingPersonItems = new List<dynamic>();
            foreach (var p in persons)
            {
                var nid = p.NationId ?? "";
                if (string.IsNullOrEmpty(nid)) continue;
                var bId = ResolvePersonBranchId(nid);
                if (branchId.HasValue && bId != branchId.Value) continue;

                regByNation.TryGetValue(nid, out var regInfo);
                bool hasMasterClaim = regInfo != null && TrainingHoursHelper.HasDeductionPrivilege(regInfo.DeductionPrivilege);
                if (masterDegreeOnly && !hasMasterClaim) continue;

                var pDocs = docsByNation.GetValueOrDefault(nid) ?? new();
                var uploadedTypes = pDocs.Select(x => (x.DocumentType ?? "").ToLowerInvariant()).ToHashSet();
                var missing = new List<string>();
                if (!uploadedTypes.Contains("profile")) missing.Add("รูปถ่ายหน้าตรง");
                if (!uploadedTypes.Contains("idcardface") && !uploadedTypes.Contains("idcardwithface")) missing.Add("รูปถ่ายถือบัตรประชาชน");
                if (!uploadedTypes.Contains("idcard")) missing.Add("สำเนาบัตรประชาชน");
                if (hasMasterClaim && !uploadedTypes.Contains("masterdegreedoc") && !uploadedTypes.Contains("masterdegree"))
                {
                    missing.Add("เอกสารวุฒิ ป.โท / ลดหย่อนชั่วโมง");
                }

                if (missing.Count == 0) continue;

                licByNation.TryGetValue(nid, out var licInfo);
                affByNation.TryGetValue(nid, out var affInfo);
                var bName = bId.HasValue && branchDict.TryGetValue(bId.Value, out var bn) ? bn : (affInfo?.BrokerBranch ?? "ไม่ระบุสาขา");

                missingPersonItems.Add(new
                {
                    rowKey = $"missing-{nid}",
                    documentId = (int?)null,
                    nationId = nid,
                    fullName = FormatFullName(nid),
                    phone = p.PhoneOtp ?? "",
                    branchId = bId,
                    branchName = bName,
                    licenseNo = licInfo?.LicenseNo ?? "",
                    agentCode = affInfo?.ViriyahAgentCode ?? "",
                    hasDeductionPrivilege = hasMasterClaim,
                    deductionPrivilege = regInfo?.DeductionPrivilege ?? "",
                    masterDegreeStatus = regInfo?.MasterDegreeStatus ?? "",
                    documentType = "MISSING",
                    documentTypeLabel = string.Join(", ", missing),
                    verifyStatus = "Missing",
                    rejectReason = "",
                    verifiedBy = "",
                    verifiedAt = (DateTime?)null,
                    uploadedAt = regInfo?.start_time,
                    fileUrl = "",
                    isMissing = true,
                    missingDocTypes = missing.ToArray()
                });
            }

            IEnumerable<dynamic> output = (missingOnly || string.Equals(status, "missing", StringComparison.OrdinalIgnoreCase))
                ? missingPersonItems
                : docItems;

            if (!missingOnly && !string.Equals(status, "missing", StringComparison.OrdinalIgnoreCase) &&
                !string.IsNullOrWhiteSpace(status) && !string.Equals(status, "all", StringComparison.OrdinalIgnoreCase))
            {
                output = output.Where(x => string.Equals((string)x.verifyStatus, status, StringComparison.OrdinalIgnoreCase));
            }

            if (!string.IsNullOrWhiteSpace(docType) && !string.Equals(status, "missing", StringComparison.OrdinalIgnoreCase))
            {
                output = output.Where(x => string.Equals((string)x.documentType, docType, StringComparison.OrdinalIgnoreCase));
            }

            if (!string.IsNullOrWhiteSpace(search))
            {
                var q = search.Trim().ToLowerInvariant();
                output = output.Where(x =>
                    ((string)x.nationId).ToLowerInvariant().Contains(q) ||
                    ((string)x.fullName).ToLowerInvariant().Contains(q) ||
                    ((string)x.licenseNo).ToLowerInvariant().Contains(q) ||
                    ((string)x.agentCode).ToLowerInvariant().Contains(q) ||
                    ((string)x.phone).ToLowerInvariant().Contains(q));
            }

            var finalList = output
                .OrderByDescending(x => x.uploadedAt ?? DateTime.MinValue)
                .ThenBy(x => (string)x.nationId)
                .Take(300)
                .ToList();

            var filteredBranches = caller.IsBranchScoped
                ? allBranches.Where(b => caller.AllowedBranchIds.Contains(b.Id)).ToList()
                : allBranches;

            bool canVerify = await BranchScopeHelper.HasMenuPermissionAsync(_context, caller, "document_queue", requireEdit: true);

            return Ok(new
            {
                canVerify,
                summary = new
                {
                    pendingDocsCount = pendingCnt,
                    approvedDocsCount = approvedCnt,
                    rejectedDocsCount = rejectedCnt,
                    missingDocsPersonsCount = missingPersonItems.Count,
                    masterDegreePendingCount = masterDegPendingCnt
                },
                branches = filteredBranches.Select(b => BranchContactHelper.ToDto(b)).ToList(),
                items = finalList
            });
        }

        [HttpPost("{id}/verify")]
        [HttpPut("{id}/verify")]
        public async Task<IActionResult> VerifyDocument(int id, [FromBody] VerifyDocumentRequest request)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!await BranchScopeHelper.HasMenuPermissionAsync(_context, caller, "document_queue", requireEdit: true))
            {
                return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์อนุมัติหรือปฏิเสธเอกสาร" });
            }

            var doc = await _context.PersonDocuments.FirstOrDefaultAsync(d => d.Id == id);
            if (doc == null)
            {
                return NotFound(new { message = "ไม่พบเอกสารที่ต้องการตรวจสอบ" });
            }

            if (caller.IsBranchScoped)
            {
                var inBranch = await BranchScopeHelper.IsPersonInAllowedBranchesAsync(_context, doc.NationId, caller.AllowedBranchIds);
                if (!inBranch)
                {
                    return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์ตรวจสอบหรือแก้ไขเอกสารของผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
                }
            }

            var normStatus = (request?.Status ?? "").Trim();
            if (normStatus.Equals("approved", StringComparison.OrdinalIgnoreCase)) normStatus = "Approved";
            else if (normStatus.Equals("rejected", StringComparison.OrdinalIgnoreCase)) normStatus = "Rejected";
            else if (normStatus.Equals("pending", StringComparison.OrdinalIgnoreCase)) normStatus = "Pending";
            else return BadRequest(new { message = "สถานะต้องเป็น Approved, Rejected หรือ Pending เท่านั้น" });

            if (normStatus == "Rejected" && string.IsNullOrWhiteSpace(request?.RejectReason))
            {
                return BadRequest(new { message = "กรุณาระบุเหตุผลที่ไม่ผ่านการตรวจสอบ (เช่น ภาพไม่ชัด / เอกสารหมดอายุ)" });
            }

            var oldSnapshot = new
            {
                doc.Id,
                doc.DocumentType,
                doc.VerifyStatus,
                doc.RejectReason,
                doc.VerifiedBy,
                doc.VerifiedAt
            };

            var actor = User.Identity?.Name ?? caller.Role ?? "admin";
            var nowUtc = DateTime.UtcNow;

            doc.VerifyStatus = normStatus;
            doc.RejectReason = normStatus == "Rejected" ? request!.RejectReason!.Trim() : null;
            doc.VerifiedBy = normStatus == "Pending" ? null : actor;
            doc.VerifiedAt = normStatus == "Pending" ? null : nowUtc;

            _context.RegistrationHistoriesNew.Add(new RegistrationHistoryModel
            {
                NationId = doc.NationId,
                EditedByType = "doc_verify",
                CreatedBy = actor,
                OldData = JsonSerializer.Serialize(oldSnapshot),
                NewData = JsonSerializer.Serialize(new
                {
                    doc.Id,
                    doc.DocumentType,
                    doc.VerifyStatus,
                    doc.RejectReason,
                    doc.VerifiedBy,
                    doc.VerifiedAt
                }),
                CreatedAt = nowUtc
            });

            await _context.SaveChangesAsync();

            return Ok(new
            {
                id = doc.Id,
                nationId = doc.NationId,
                documentType = doc.DocumentType,
                documentTypeLabel = GetDocumentTypeLabel(doc.DocumentType),
                verifyStatus = doc.VerifyStatus,
                rejectReason = doc.RejectReason,
                verifiedBy = doc.VerifiedBy,
                verifiedAt = doc.VerifiedAt,
                message = normStatus == "Approved"
                    ? "อนุมัติเอกสารเรียบร้อยแล้ว"
                    : normStatus == "Rejected"
                        ? "บันทึกสถานะไม่ผ่านการตรวจสอบเรียบร้อยแล้ว"
                        : "รีเซ็ตสถานะเป็นรอตรวจสอบเรียบร้อยแล้ว"
            });
        }
    }
}
