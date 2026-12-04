using System;
using System.Collections.Generic;
using System.Linq;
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
    [Route("api/certificates")]
    [ApiController]
    public class CertificateController : ControllerBase
    {
        private readonly AppDbContext _context;

        public CertificateController(AppDbContext context)
        {
            _context = context;
        }

        private static string MaskCitizenId(string? nationId)
        {
            var clean = (nationId ?? "").Replace("-", "").Trim();
            if (clean.Length != 13) return clean;
            return new string('X', 7) + clean.Substring(7);
        }

        private static string FormatFullName(Person? person, Dictionary<string, string> titleMap)
        {
            if (person == null) return "-";
            var rawTitle = person.TitleTh ?? "";
            var titleName = titleMap.TryGetValue(rawTitle, out var tn) ? tn : rawTitle;
            return $"{titleName}{person.FirstNameTh} {person.LastNameTh}".Trim();
        }

        private static string GenerateVerifyCode(string cleanNationId, string certType, int stampId = 0)
        {
            return CitizenIdSecurity.EncryptPayload($"{cleanNationId}|{certType}|{stampId}");
        }

        [Authorize]
        [HttpGet("{nationId}/data")]
        public async Task<IActionResult> GetCertificateData(string nationId)
        {
            var cleanId = (nationId ?? "").Replace("-", "").Trim();
            if (string.IsNullOrEmpty(cleanId))
                return BadRequest(new { message = "กรุณาระบุเลขประจำตัวประชาชน" });

            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            var callerNationId = User.FindFirst("NationId")?.Value?.Replace("-", "").Trim();

            if (string.IsNullOrWhiteSpace(caller.Role))
            {
                return StatusCode(403, new { message = "กรุณาเข้าสู่ระบบเพื่อดูข้อมูลใบรับรอง" });
            }
            if (string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
            {
                if (!string.Equals(callerNationId, cleanId, StringComparison.OrdinalIgnoreCase))
                {
                    return StatusCode(403, new { message = "ไม่มีสิทธิ์ดูข้อมูลใบรับรองของผู้สมัครรายอื่น" });
                }
            }
            else if (caller.IsBranchScoped)
            {
                var inBranch = await BranchScopeHelper.IsPersonInAllowedBranchesAsync(_context, cleanId, caller.AllowedBranchIds);
                if (!inBranch)
                {
                    return StatusCode(403, new { message = "ไม่มีสิทธิ์ดูข้อมูลผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
                }
            }

            var person = await _context.Persons
                .AsNoTracking()
                .Include(p => p.Licenses)
                .Include(p => p.Affiliations)
                .Include(p => p.Registrations)
                .Include(p => p.Courses)
                .FirstOrDefaultAsync(p => p.NationId == cleanId);

            if (person == null)
            {
                return NotFound(new { message = "ไม่พบข้อมูลผู้สมัครในระบบ" });
            }

            var titleMap = await _context.Titles.AsNoTracking()
                .ToDictionaryAsync(t => t.Id.ToString(), t => t.Name ?? "");
            var branchDict = await _context.AgentBranches.AsNoTracking()
                .ToDictionaryAsync(b => b.Id, b => b.Name ?? "");
            var basicDict = await _context.RenewBasics.AsNoTracking()
                .ToDictionaryAsync(b => b.Id, b => b.CourseName ?? "");

            var lic = person.Licenses.OrderByDescending(l => l.Id).FirstOrDefault();
            var aff = person.Affiliations.OrderByDescending(a => a.Id).FirstOrDefault();
            var branchName = aff?.BranchId != null && branchDict.TryGetValue(aff.BranchId.Value, out var bn)
                ? bn
                : (aff?.BrokerBranch ?? "สำนักงานใหญ่");

            var summary = await TrainingHoursHelper.BuildSummaryAsync(_context, cleanId);

            var passedStamps = await _context.TrainingResults
                .AsNoTracking()
                .Where(t => t.NationId == cleanId)
                .OrderByDescending(t => t.StampDate)
                .ToListAsync();

            var roundCertificates = passedStamps
                .Where(t => TrainingImportService.IsTrainingPassed(t.TrainingStatus))
                .Select(t => new
                {
                    stampId = t.Id,
                    certNo = $"VRY-{t.StampDate.Year}-{t.Id:D6}",
                    courseCode = t.TrainingCourseCode ?? "-",
                    courseName = t.TrainingCourseName ?? "-",
                    subjectNames = !string.IsNullOrWhiteSpace(t.SubjectNames) ? t.SubjectNames : (t.TrainingCourseName ?? "-"),
                    trainingDate = t.TrainingDateDisplay ?? t.StampDate.ToString("yyyy-MM-dd"),
                    trainingStatus = t.TrainingStatus ?? "ผ่าน",
                    scorePercent = t.ScorePercent ?? "-",
                    progressPercent = t.ProgressPercent ?? "100%",
                    stampDate = t.StampDate,
                    verifyCode = GenerateVerifyCode(cleanId, "course_cert", t.Id)
                })
                .ToList();

            return Ok(new
            {
                maskedNationId = MaskCitizenId(cleanId),
                fullName = FormatFullName(person, titleMap),
                licenseNo = lic?.LicenseNo ?? "-",
                licenseType = lic?.CourseType ?? (summary.AgentType == "agent" ? "ตัวแทน" : "นายหน้า"),
                licenseExpiryDate = lic?.LicenseExpiryDate?.ToString("yyyy-MM-dd") ?? "-",
                branchName,
                agentCode = aff?.ViriyahAgentCode ?? "-",
                transcriptNo = $"VRY-5Y-{DateTime.UtcNow.Year}-{cleanId[^4..]}",
                transcriptVerifyCode = GenerateVerifyCode(cleanId, "transcript_5y", 0),
                generatedAt = DateTime.UtcNow.AddHours(7),
                trainingHoursSummary = summary,
                roundCertificates
            });
        }

        [AllowAnonymous]
        [HttpGet("verify")]
        public async Task<IActionResult> VerifyCertificate([FromQuery] string code)
        {
            if (string.IsNullOrWhiteSpace(code))
            {
                return BadRequest(new { valid = false, message = "ไม่พบรหัสสำหรับตรวจสอบใบรับรอง" });
            }

            var decrypted = CitizenIdSecurity.DecryptPayload(code.Trim()) ?? CitizenIdSecurity.Decrypt(code.Trim());
            if (string.IsNullOrWhiteSpace(decrypted))
            {
                return NotFound(new { valid = false, message = "รหัส QR ไม่ถูกต้องหรือหมดอายุ" });
            }

            var parts = decrypted.Split('|');
            var cleanId = parts[0].Replace("-", "").Trim();
            var certType = parts.Length > 1 ? parts[1] : "transcript_5y";
            int stampId = parts.Length > 2 && int.TryParse(parts[2], out var sid) ? sid : 0;

            var person = await _context.Persons
                .AsNoTracking()
                .Include(p => p.Licenses)
                .Include(p => p.Affiliations)
                .FirstOrDefaultAsync(p => p.NationId == cleanId);

            if (person == null)
            {
                return NotFound(new { valid = false, message = "ไม่พบข้อมูลผู้เข้าอบรมในระบบ" });
            }

            var titleMap = await _context.Titles.AsNoTracking()
                .ToDictionaryAsync(t => t.Id.ToString(), t => t.Name ?? "");
            var branchDict = await _context.AgentBranches.AsNoTracking()
                .ToDictionaryAsync(b => b.Id, b => b.Name ?? "");

            var lic = person.Licenses.OrderByDescending(l => l.Id).FirstOrDefault();
            var aff = person.Affiliations.OrderByDescending(a => a.Id).FirstOrDefault();
            var branchName = aff?.BranchId != null && branchDict.TryGetValue(aff.BranchId.Value, out var bn)
                ? bn
                : (aff?.BrokerBranch ?? "สำนักงานใหญ่");

            var summary = await TrainingHoursHelper.BuildSummaryAsync(_context, cleanId);
            summary.NationId = MaskCitizenId(cleanId);

            var allPassedStamps = (await _context.TrainingResults
                .AsNoTracking()
                .Where(t => t.NationId == cleanId)
                .OrderByDescending(t => t.StampDate)
                .ToListAsync())
                .Where(t => TrainingImportService.IsTrainingPassed(t.TrainingStatus))
                .ToList();

            var matchedStamp = stampId > 0
                ? allPassedStamps.FirstOrDefault(t => t.Id == stampId)
                : null;

            return Ok(new
            {
                valid = true,
                certificateType = certType,
                maskedNationId = MaskCitizenId(cleanId),
                fullName = FormatFullName(person, titleMap),
                licenseNo = lic?.LicenseNo ?? "-",
                licenseType = lic?.CourseType ?? (summary.AgentType == "agent" ? "ตัวแทน" : "นายหน้า"),
                branchName,
                agentCode = aff?.ViriyahAgentCode ?? "-",
                verifiedAt = DateTime.UtcNow.AddHours(7),
                trainingHoursSummary = summary,
                roundCertificate = matchedStamp != null ? new
                {
                    stampId = matchedStamp.Id,
                    certNo = $"VRY-{matchedStamp.StampDate.Year}-{matchedStamp.Id:D6}",
                    courseCode = matchedStamp.TrainingCourseCode ?? "-",
                    courseName = matchedStamp.TrainingCourseName ?? "-",
                    subjectNames = !string.IsNullOrWhiteSpace(matchedStamp.SubjectNames) ? matchedStamp.SubjectNames : (matchedStamp.TrainingCourseName ?? "-"),
                    trainingDate = matchedStamp.TrainingDateDisplay ?? matchedStamp.StampDate.ToString("yyyy-MM-dd"),
                    trainingStatus = matchedStamp.TrainingStatus ?? "ผ่าน",
                    scorePercent = matchedStamp.ScorePercent ?? "-",
                    stampDate = matchedStamp.StampDate
                } : null,
                passedRoundsCount = allPassedStamps.Count
            });
        }
    }
}
