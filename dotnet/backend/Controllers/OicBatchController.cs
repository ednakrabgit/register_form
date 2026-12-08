using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using ClosedXML.Excel;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using backend.Common;
using backend.Data;
using backend.Models;
using backend.Services;

namespace backend.Controllers
{
    [Route("api/oic-batch")]
    [ApiController]
    [Authorize]
    public class OicBatchController : ControllerBase
    {
        private readonly AppDbContext _context;

        public OicBatchController(AppDbContext context)
        {
            _context = context;
        }

        private static string CsvEscape(string? val)
        {
            if (string.IsNullOrEmpty(val)) return "";
            if (val.Contains('"') || val.Contains(',') || val.Contains('\n') || val.Contains('\r'))
            {
                return "\"" + val.Replace("\"", "\"\"") + "\"";
            }
            return val;
        }

        private static string CleanNationId(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
            var s = raw.Trim();
            if (s.StartsWith("=\"") && s.EndsWith("\"")) s = s.Substring(2, s.Length - 3);
            s = Regex.Replace(s, @"\D", "");
            return s;
        }

        private static string NormalizeCompact(string? text)
        {
            if (string.IsNullOrWhiteSpace(text)) return string.Empty;
            return Regex.Replace(text.Trim().ToLowerInvariant(), @"[\s\-_./()]+", "");
        }

        private static int ExtractRowYear(TrnTrainingResult tr)
        {
            if (!string.IsNullOrWhiteSpace(tr.TrainingDateDisplay))
            {
                var m = Regex.Match(tr.TrainingDateDisplay, @"\b(20\d{2}|25\d{2})\b");
                if (m.Success && int.TryParse(m.Groups[1].Value, out int yr))
                {
                    return yr > 2400 ? yr - 543 : yr;
                }
            }
            return tr.StampDate.Year > 2400 ? tr.StampDate.Year - 543 : tr.StampDate.Year;
        }

        public class OicBatchExportRowDto
        {
            public int Seq { get; set; }
            public int TrainingResultId { get; set; }
            public string NationId { get; set; } = string.Empty;
            public string TitleTh { get; set; } = string.Empty;
            public string FirstNameTh { get; set; } = string.Empty;
            public string LastNameTh { get; set; } = string.Empty;
            public string FullName { get; set; } = string.Empty;
            public string LicenseNo { get; set; } = string.Empty;
            public string LicenseType { get; set; } = string.Empty;
            public string AnnouncementCode { get; set; } = string.Empty;
            public string CurriculumCode { get; set; } = string.Empty;
            public string OicCourseCode { get; set; } = string.Empty;
            public string TrainingCourseCode { get; set; } = string.Empty;
            public string TrainingCourseName { get; set; } = string.Empty;
            public string SubjectNames { get; set; } = string.Empty;
            public decimal Hours { get; set; }
            public string TrainingDateDisplay { get; set; } = string.Empty;
            public int Year { get; set; }
            public string TrainingStatus { get; set; } = string.Empty;
            public bool IsPassed { get; set; }
            public string ScorePercent { get; set; } = string.Empty;
            public string DeductionPrivilege { get; set; } = string.Empty;
            public string BranchName { get; set; } = string.Empty;
            public DateTime StampDate { get; set; }
        }

        [HttpGet("filters")]
        public async Task<IActionResult> GetFilters()
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงเมนูส่งออก คปภ." });
            }

            var results = await _context.TrainingResults.AsNoTracking()
                .Select(r => new { r.TrainingCourseCode, r.TrainingCourseName, r.TrainingDateDisplay, r.StampDate })
                .ToListAsync();

            var curriculums = await _context.CourseCurriculums.AsNoTracking()
                .Where(c => c.Status == "active")
                .OrderBy(c => c.DisplayOrder)
                .ToListAsync();

            var years = results
                .Select(r =>
                {
                    if (!string.IsNullOrWhiteSpace(r.TrainingDateDisplay))
                    {
                        var m = Regex.Match(r.TrainingDateDisplay, @"\b(20\d{2}|25\d{2})\b");
                        if (m.Success && int.TryParse(m.Groups[1].Value, out int y))
                            return y > 2400 ? y - 543 : y;
                    }
                    return r.StampDate.Year > 2400 ? r.StampDate.Year - 543 : r.StampDate.Year;
                })
                .Distinct()
                .OrderByDescending(y => y)
                .ToList();

            var courseOptions = new Dictionary<string, (string Code, string Name, string CurriculumCode, string AnnouncementCode)>(StringComparer.OrdinalIgnoreCase);
            foreach (var c in curriculums)
            {
                var key = !string.IsNullOrWhiteSpace(c.TrainingCourseCode) ? c.TrainingCourseCode.Trim() : (c.CurriculumCode ?? $"CUR_{c.Id}");
                if (!courseOptions.ContainsKey(key))
                {
                    courseOptions[key] = (
                        key,
                        c.CourseShortName ?? c.CurriculumCode ?? key,
                        c.CurriculumCode ?? "",
                        c.AnnouncementCode ?? ""
                    );
                }
            }
            foreach (var r in results)
            {
                var code = (r.TrainingCourseCode ?? "").Trim();
                if (string.IsNullOrEmpty(code)) continue;
                if (!courseOptions.ContainsKey(code))
                {
                    courseOptions[code] = (code, r.TrainingCourseName ?? code, "", "");
                }
            }

            var allBranches = await _context.AgentBranches.AsNoTracking().OrderBy(b => b.Name).ToListAsync();
            var scopedBranches = caller.IsBranchScoped
                ? allBranches.Where(b => caller.AllowedBranchIds.Contains(b.Id)).ToList()
                : allBranches;

            return Ok(new
            {
                years,
                courses = courseOptions.Values.OrderBy(c => c.Code).Select(c => new
                {
                    c.Code,
                    c.Name,
                    c.CurriculumCode,
                    c.AnnouncementCode
                }),
                branches = scopedBranches.Select(b => new { b.Id, b.Name, b.RegionId }),
                oicColumns = new[]
                {
                    "ลำดับ", "เลขประจำตัวประชาชน", "คำนำหน้า", "ชื่อ", "นามสกุล",
                    "เลขที่ใบอนุญาต", "ประเภทใบอนุญาต", "รหัสประกาศ (AnnouncementCode)",
                    "รหัสหลักสูตร คปภ. (CurriculumCode)", "รหัสวิชา คปภ. (OicCourseCode)",
                    "รหัสหลักสูตรอบรม", "ชื่อหลักสูตร/วิชา", "ชั่วโมงอบรม",
                    "วันที่อบรม", "ผลการอบรม", "คะแนน (%)", "สิทธิลดหย่อน (Y/N)", "สาขา"
                }
            });
        }

        private async Task<List<OicBatchExportRowDto>> BuildExportRowsAsync(
            CallerContextInfo caller,
            int? year,
            string? trainingCourseCode,
            DateTime? dateFrom,
            DateTime? dateTo,
            string statusFilter,
            int? branchId)
        {
            var query = _context.TrainingResults.AsNoTracking().AsQueryable();

            HashSet<string>? allowedNids = null;
            if (caller.IsBranchScoped)
            {
                var scopeBranches = branchId.HasValue && caller.AllowedBranchIds.Contains(branchId.Value)
                    ? new HashSet<int> { branchId.Value }
                    : caller.AllowedBranchIds;
                allowedNids = await BranchScopeHelper.GetAllowedNationIdsAsync(_context, scopeBranches);
            }
            else if (branchId.HasValue)
            {
                allowedNids = await BranchScopeHelper.GetAllowedNationIdsAsync(_context, new HashSet<int> { branchId.Value });
            }

            if (allowedNids != null)
            {
                query = query.Where(r => r.NationId != null && allowedNids.Contains(r.NationId));
            }

            if (dateFrom.HasValue)
            {
                var df = dateFrom.Value.Date;
                query = query.Where(r => r.StampDate >= df);
            }
            if (dateTo.HasValue)
            {
                var dt = dateTo.Value.Date.AddDays(1);
                query = query.Where(r => r.StampDate < dt);
            }

            var rawResults = await query.OrderByDescending(r => r.StampDate).ThenBy(r => r.Id).ToListAsync();

            var curriculums = await _context.CourseCurriculums.AsNoTracking()
                .Include(c => c.SubDetails)
                .ToListAsync();

            var curByTrainingCode = new Dictionary<string, MstCourseCurriculum>(StringComparer.OrdinalIgnoreCase);
            var curByCurriculumCode = new Dictionary<string, MstCourseCurriculum>(StringComparer.OrdinalIgnoreCase);
            foreach (var c in curriculums)
            {
                if (!string.IsNullOrWhiteSpace(c.TrainingCourseCode) && !curByTrainingCode.ContainsKey(c.TrainingCourseCode.Trim()))
                    curByTrainingCode[c.TrainingCourseCode.Trim()] = c;
                if (!string.IsNullOrWhiteSpace(c.CurriculumCode) && !curByCurriculumCode.ContainsKey(c.CurriculumCode.Trim()))
                    curByCurriculumCode[c.CurriculumCode.Trim()] = c;
            }

            var nids = rawResults.Where(r => !string.IsNullOrWhiteSpace(r.NationId)).Select(r => r.NationId!.Trim()).Distinct().ToList();

            var personsDict = nids.Count > 0
                ? await _context.Persons.AsNoTracking()
                    .Where(p => p.NationId != null && nids.Contains(p.NationId))
                    .ToDictionaryAsync(p => p.NationId!)
                : new Dictionary<string, Person>();

            var licenses = nids.Count > 0
                ? await _context.PersonLicenses.AsNoTracking()
                    .Where(l => l.NationId != null && nids.Contains(l.NationId))
                    .Select(l => new { l.Id, l.NationId, l.LicenseNo, l.CourseType })
                    .ToListAsync()
                : new();
            var licDict = licenses.GroupBy(l => l.NationId!)
                .ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.Id).First());

            var affs = nids.Count > 0
                ? await _context.PersonAffiliations.AsNoTracking()
                    .Where(a => a.NationId != null && nids.Contains(a.NationId))
                    .Select(a => new { a.Id, a.NationId, a.BranchId })
                    .ToListAsync()
                : new();
            var affDict = affs.GroupBy(a => a.NationId!)
                .ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.Id).First());

            var branchDict = await _context.AgentBranches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name);

            var statusNorm = (statusFilter ?? "passed").Trim().ToLowerInvariant();
            var codeFilter = (trainingCourseCode ?? "").Trim();

            var rows = new List<OicBatchExportRowDto>();
            int seq = 1;
            foreach (var tr in rawResults)
            {
                bool isPassed = TrainingImportService.IsTrainingPassed(tr.TrainingStatus);
                if (statusNorm == "passed" && !isPassed) continue;

                int rowYear = ExtractRowYear(tr);
                if (year.HasValue && rowYear != year.Value) continue;

                var tCode = (tr.TrainingCourseCode ?? "").Trim();
                MstCourseCurriculum? matchedCur = null;
                if (!string.IsNullOrEmpty(tCode))
                {
                    curByTrainingCode.TryGetValue(tCode, out matchedCur);
                    if (matchedCur == null) curByCurriculumCode.TryGetValue(tCode, out matchedCur);
                }

                if (!string.IsNullOrEmpty(codeFilter))
                {
                    bool matchesCode = string.Equals(tCode, codeFilter, StringComparison.OrdinalIgnoreCase)
                        || (matchedCur != null && string.Equals(matchedCur.CurriculumCode?.Trim(), codeFilter, StringComparison.OrdinalIgnoreCase))
                        || (matchedCur != null && string.Equals(matchedCur.TrainingCourseCode?.Trim(), codeFilter, StringComparison.OrdinalIgnoreCase));
                    if (!matchesCode) continue;
                }

                var nid = (tr.NationId ?? "").Trim();
                personsDict.TryGetValue(nid, out var p);
                licDict.TryGetValue(nid, out var lic);
                affDict.TryGetValue(nid, out var aff);

                string title = !string.IsNullOrWhiteSpace(tr.VerifiedTitleTh) ? tr.VerifiedTitleTh.Trim() : (p?.TitleTh ?? "");
                string firstName = !string.IsNullOrWhiteSpace(tr.VerifiedFirstNameTh) ? tr.VerifiedFirstNameTh.Trim() : (p?.FirstNameTh ?? "");
                string lastName = !string.IsNullOrWhiteSpace(tr.VerifiedLastNameTh) ? tr.VerifiedLastNameTh.Trim() : (p?.LastNameTh ?? "");
                string licenseNo = !string.IsNullOrWhiteSpace(tr.VerifiedLicenseNo) ? tr.VerifiedLicenseNo.Trim() : (!string.IsNullOrWhiteSpace(tr.OriginalLicenseNo) ? tr.OriginalLicenseNo.Trim() : (lic?.LicenseNo ?? ""));
                string licenseType = !string.IsNullOrWhiteSpace(tr.VerifiedLicenseType) ? tr.VerifiedLicenseType.Trim() : (lic?.CourseType ?? "");
                string branchName = aff?.BranchId != null && branchDict.TryGetValue(aff.BranchId.Value, out var bn) ? bn : "-";

                string annCode = matchedCur?.AnnouncementCode ?? "";
                string curCode = matchedCur?.CurriculumCode ?? (Regex.IsMatch(tCode, @"^(ตว|นว|ตนว)\d{4,}") ? tCode : "");
                string oicSubCodes = matchedCur != null && matchedCur.SubDetails.Count > 0
                    ? string.Join(", ", matchedCur.SubDetails.Select(s => s.OicCourseCode).Where(s => !string.IsNullOrWhiteSpace(s)).Distinct())
                    : "";
                decimal hours = matchedCur != null && matchedCur.SubDetails.Count > 0
                    ? matchedCur.SubDetails.Sum(s => s.Hours ?? 0m)
                    : 0m;
                if (hours <= 0 && tCode.Contains("4", StringComparison.OrdinalIgnoreCase))
                    hours = 3m;

                rows.Add(new OicBatchExportRowDto
                {
                    Seq = seq++,
                    TrainingResultId = tr.Id,
                    NationId = nid,
                    TitleTh = title,
                    FirstNameTh = firstName,
                    LastNameTh = lastName,
                    FullName = $"{title}{firstName} {lastName}".Trim(),
                    LicenseNo = licenseNo,
                    LicenseType = licenseType,
                    AnnouncementCode = annCode,
                    CurriculumCode = curCode,
                    OicCourseCode = oicSubCodes,
                    TrainingCourseCode = tCode,
                    TrainingCourseName = tr.TrainingCourseName ?? "",
                    SubjectNames = tr.SubjectNames ?? "",
                    Hours = hours,
                    TrainingDateDisplay = !string.IsNullOrWhiteSpace(tr.TrainingDateDisplay) ? tr.TrainingDateDisplay : tr.StampDate.ToString("yyyy-MM-dd"),
                    Year = rowYear,
                    TrainingStatus = tr.TrainingStatus ?? "",
                    IsPassed = isPassed,
                    ScorePercent = tr.ScorePercent ?? "",
                    DeductionPrivilege = tr.DeductionPrivilege ?? "",
                    BranchName = branchName,
                    StampDate = tr.StampDate
                });
            }

            return rows;
        }

        [HttpGet("export-preview")]
        public async Task<IActionResult> PreviewExport(
            [FromQuery] int? year = null,
            [FromQuery] string? trainingCourseCode = null,
            [FromQuery] DateTime? dateFrom = null,
            [FromQuery] DateTime? dateTo = null,
            [FromQuery] string statusFilter = "passed",
            [FromQuery] int? branchId = null)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ดูตัวอย่างส่งออก คปภ." });
            }
            if (caller.IsBranchScoped && branchId.HasValue && !caller.AllowedBranchIds.Contains(branchId.Value))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ดูข้อมูลส่งออก คปภ. ของสาขานอกขอบเขตที่กำหนด" });
            }

            var rows = await BuildExportRowsAsync(caller, year, trainingCourseCode, dateFrom, dateTo, statusFilter, branchId);
            return Ok(new
            {
                totalCount = rows.Count,
                passedCount = rows.Count(r => r.IsPassed),
                uniquePersonsCount = rows.Select(r => r.NationId).Distinct().Count(),
                rows = rows.Take(200).ToList()
            });
        }

        [HttpGet("export")]
        public async Task<IActionResult> ExportOicBatch(
            [FromQuery] int? year = null,
            [FromQuery] string? trainingCourseCode = null,
            [FromQuery] DateTime? dateFrom = null,
            [FromQuery] DateTime? dateTo = null,
            [FromQuery] string statusFilter = "passed",
            [FromQuery] int? branchId = null,
            [FromQuery] string format = "xlsx")
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ส่งออกไฟล์ คปภ." });
            }
            if (caller.IsBranchScoped && branchId.HasValue && !caller.AllowedBranchIds.Contains(branchId.Value))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ส่งออกไฟล์ คปภ. ของสาขานอกขอบเขตที่กำหนด" });
            }

            var rows = await BuildExportRowsAsync(caller, year, trainingCourseCode, dateFrom, dateTo, statusFilter, branchId);
            bool isCsv = string.Equals(format?.Trim(), "csv", StringComparison.OrdinalIgnoreCase);
            string stamp = DateTime.Now.ToString("yyyyMMdd_HHmm");
            string fileName = isCsv ? $"OIC_eLicensing_Batch_{stamp}.csv" : $"OIC_eLicensing_Batch_{stamp}.xlsx";
            string branchScope = caller.IsBranchScoped
                ? string.Join(",", caller.AllowedBranchIds)
                : (branchId?.ToString() ?? "ALL");

            await ExportTrackingController.RecordExportLogAsync(
                _context,
                HttpContext,
                caller,
                reportSource: "oic_elicensing_export",
                reportTitle: "ส่งออกข้อมูลรูปแบบ คปภ. e-Licensing",
                fileFormat: isCsv ? "csv" : "xlsx",
                fileName: fileName,
                rowCount: rows.Count,
                columnMode: "oic_elicensing",
                filterCriteria: new { year, trainingCourseCode, dateFrom, dateTo, statusFilter, branchId },
                filterSummary: $"ปี={year?.ToString() ?? "ทั้งหมด"} | รหัส={trainingCourseCode ?? "ทั้งหมด"} | สถานะ={statusFilter}",
                branchScope: branchScope);

            var headers = new[]
            {
                "ลำดับ", "เลขประจำตัวประชาชน", "คำนำหน้า", "ชื่อ", "นามสกุล",
                "เลขที่ใบอนุญาต", "ประเภทใบอนุญาต", "รหัสประกาศ (AnnouncementCode)",
                "รหัสหลักสูตร คปภ. (CurriculumCode)", "รหัสวิชา คปภ. (OicCourseCode)",
                "รหัสหลักสูตรอบรม", "ชื่อหลักสูตร", "รายวิชา", "ชั่วโมงอบรม",
                "วันที่อบรม", "ผลการอบรม", "คะแนน (%)", "สิทธิลดหย่อน (Y/N)", "สาขา"
            };

            if (isCsv)
            {
                var sb = new StringBuilder();
                sb.AppendLine(string.Join(",", headers.Select(CsvEscape)));
                foreach (var r in rows)
                {
                    var cols = new[]
                    {
                        r.Seq.ToString(CultureInfo.InvariantCulture),
                        $"=\"{r.NationId}\"",
                        r.TitleTh,
                        r.FirstNameTh,
                        r.LastNameTh,
                        r.LicenseNo,
                        r.LicenseType,
                        r.AnnouncementCode,
                        r.CurriculumCode,
                        r.OicCourseCode,
                        r.TrainingCourseCode,
                        r.TrainingCourseName,
                        r.SubjectNames,
                        r.Hours > 0 ? r.Hours.ToString("0.#", CultureInfo.InvariantCulture) : "",
                        r.TrainingDateDisplay,
                        r.TrainingStatus,
                        r.ScorePercent,
                        r.DeductionPrivilege,
                        r.BranchName
                    };
                    sb.AppendLine(string.Join(",", cols.Select(CsvEscape)));
                }
                var bom = new UTF8Encoding(encoderShouldEmitUTF8Identifier: true);
                return File(bom.GetBytes(sb.ToString()), "text/csv; charset=utf-8", fileName);
            }

            using var wb = new XLWorkbook();
            var ws = wb.Worksheets.Add("OIC_eLicensing");
            for (int c = 0; c < headers.Length; c++)
            {
                var cell = ws.Cell(1, c + 1);
                cell.Value = headers[c];
                cell.Style.Font.Bold = true;
                cell.Style.Fill.BackgroundColor = XLColor.FromHtml("#0033A0");
                cell.Style.Font.FontColor = XLColor.White;
            }

            for (int i = 0; i < rows.Count; i++)
            {
                var r = rows[i];
                int rowNum = i + 2;
                ws.Cell(rowNum, 1).Value = r.Seq;
                ws.Cell(rowNum, 2).SetValue(XLCellValue.FromObject(r.NationId)).Style.NumberFormat.Format = "@";
                ws.Cell(rowNum, 3).Value = r.TitleTh;
                ws.Cell(rowNum, 4).Value = r.FirstNameTh;
                ws.Cell(rowNum, 5).Value = r.LastNameTh;
                ws.Cell(rowNum, 6).SetValue(XLCellValue.FromObject(r.LicenseNo)).Style.NumberFormat.Format = "@";
                ws.Cell(rowNum, 7).Value = r.LicenseType;
                ws.Cell(rowNum, 8).SetValue(XLCellValue.FromObject(r.AnnouncementCode)).Style.NumberFormat.Format = "@";
                ws.Cell(rowNum, 9).SetValue(XLCellValue.FromObject(r.CurriculumCode)).Style.NumberFormat.Format = "@";
                ws.Cell(rowNum, 10).SetValue(XLCellValue.FromObject(r.OicCourseCode)).Style.NumberFormat.Format = "@";
                ws.Cell(rowNum, 11).SetValue(XLCellValue.FromObject(r.TrainingCourseCode)).Style.NumberFormat.Format = "@";
                ws.Cell(rowNum, 12).Value = r.TrainingCourseName;
                ws.Cell(rowNum, 13).Value = r.SubjectNames;
                ws.Cell(rowNum, 14).Value = (double)r.Hours;
                ws.Cell(rowNum, 15).Value = r.TrainingDateDisplay;
                ws.Cell(rowNum, 16).Value = r.TrainingStatus;
                ws.Cell(rowNum, 17).Value = r.ScorePercent;
                ws.Cell(rowNum, 18).Value = r.DeductionPrivilege;
                ws.Cell(rowNum, 19).Value = r.BranchName;
            }
            ws.Columns().AdjustToContents();

            using var ms = new MemoryStream();
            wb.SaveAs(ms);
            return File(ms.ToArray(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fileName);
        }

        public class ParsedOicFileRow
        {
            public int RowNumber { get; set; }
            public string NationId { get; set; } = string.Empty;
            public string FullName { get; set; } = string.Empty;
            public string LicenseNo { get; set; } = string.Empty;
            public string CourseCode { get; set; } = string.Empty;
            public string Status { get; set; } = string.Empty;
            public string TrainingDate { get; set; } = string.Empty;
        }

        public class ReconcileRowDto
        {
            public string NationId { get; set; } = string.Empty;
            public string LocalName { get; set; } = string.Empty;
            public string OicName { get; set; } = string.Empty;
            public string LocalLicenseNo { get; set; } = string.Empty;
            public string OicLicenseNo { get; set; } = string.Empty;
            public string LocalCourseCode { get; set; } = string.Empty;
            public string OicCourseCode { get; set; } = string.Empty;
            public string LocalStatus { get; set; } = string.Empty;
            public string OicStatus { get; set; } = string.Empty;
            public string LocalTrainingDate { get; set; } = string.Empty;
            public string OicTrainingDate { get; set; } = string.Empty;
            public string MatchCategory { get; set; } = string.Empty; // "matched" | "missingInOic" | "missingInLocal" | "mismatch"
            public string Note { get; set; } = string.Empty;
        }

        public class ReconcileResultDto
        {
            public string FileName { get; set; } = string.Empty;
            public List<string> DetectedHeaders { get; set; } = new();
            public ReconcileSummaryDto Summary { get; set; } = new();
            public List<ReconcileRowDto> Matched { get; set; } = new();
            public List<ReconcileRowDto> MissingInOic { get; set; } = new();
            public List<ReconcileRowDto> MissingInLocal { get; set; } = new();
            public List<ReconcileRowDto> Mismatch { get; set; } = new();
        }

        public class ReconcileSummaryDto
        {
            public int LocalTotal { get; set; }
            public int OicFileTotal { get; set; }
            public int MatchedCount { get; set; }
            public int MissingInOicCount { get; set; }
            public int MissingInLocalCount { get; set; }
            public int MismatchCount { get; set; }
        }

        private static List<string> SplitCsvLine(string line)
        {
            var result = new List<string>();
            var sb = new StringBuilder();
            bool inQuotes = false;
            for (int i = 0; i < line.Length; i++)
            {
                char ch = line[i];
                if (inQuotes)
                {
                    if (ch == '"' && i + 1 < line.Length && line[i + 1] == '"')
                    {
                        sb.Append('"');
                        i++;
                    }
                    else if (ch == '"')
                    {
                        inQuotes = false;
                    }
                    else
                    {
                        sb.Append(ch);
                    }
                }
                else
                {
                    if (ch == '"') inQuotes = true;
                    else if (ch == ',')
                    {
                        result.Add(sb.ToString());
                        sb.Clear();
                    }
                    else
                    {
                        sb.Append(ch);
                    }
                }
            }
            result.Add(sb.ToString());
            return result;
        }

        private static (List<string> Headers, List<ParsedOicFileRow> Rows) ParseUploadedOicFile(Stream stream, string fileName)
        {
            var rawRows = new List<List<string>>();
            if (fileName.EndsWith(".xlsx", StringComparison.OrdinalIgnoreCase))
            {
                using var wb = new XLWorkbook(stream);
                var ws = wb.Worksheets.FirstOrDefault() ?? throw new InvalidOperationException("ไม่พบชีตข้อมูลในไฟล์ Excel");
                var used = ws.RangeUsed();
                if (used != null)
                {
                    int firstRow = used.FirstRow().RowNumber();
                    int lastRow = used.LastRow().RowNumber();
                    int lastCol = used.LastColumn().ColumnNumber();
                    for (int r = firstRow; r <= lastRow; r++)
                    {
                        var rowVals = new List<string>(lastCol);
                        bool hasAny = false;
                        for (int c = 1; c <= lastCol; c++)
                        {
                            var text = ws.Cell(r, c).GetFormattedString()?.Trim() ?? "";
                            if (!string.IsNullOrEmpty(text)) hasAny = true;
                            rowVals.Add(text);
                        }
                        if (hasAny) rawRows.Add(rowVals);
                    }
                }
            }
            else if (fileName.EndsWith(".csv", StringComparison.OrdinalIgnoreCase))
            {
                using var ms = new MemoryStream();
                stream.CopyTo(ms);
                var bytes = ms.ToArray();
                string content;
                try
                {
                    content = new UTF8Encoding(false, true).GetString(bytes);
                }
                catch
                {
                    Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
                    try { content = Encoding.GetEncoding(874).GetString(bytes); }
                    catch { content = Encoding.UTF8.GetString(bytes); }
                }

                var lines = content.Split(new[] { "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries);
                foreach (var line in lines)
                {
                    if (string.IsNullOrWhiteSpace(line)) continue;
                    rawRows.Add(SplitCsvLine(line));
                }
            }
            else
            {
                throw new InvalidOperationException("รองรับเฉพาะไฟล์ .xlsx หรือ .csv เท่านั้น");
            }

            if (rawRows.Count < 2)
                return (new List<string>(), new List<ParsedOicFileRow>());

            var headers = rawRows[0].Select(h => h.Trim()).ToList();

            int FindCol(params string[] patterns)
            {
                for (int i = 0; i < headers.Count; i++)
                {
                    var norm = NormalizeCompact(headers[i]);
                    if (patterns.Any(p => norm.Contains(NormalizeCompact(p))))
                        return i;
                }
                return -1;
            }

            int colNationId = FindCol("เลขประจำตัวประชาชน", "เลขบัตรประชาชน", "รหัสประชาชน", "nationid", "nationalid", "idcard", "citizenid");
            int colFullName = FindCol("ชื่อ-นามสกุล", "ชื่อนามสกุล", "fullname", "ชื่อสกุล", "applicantname");
            int colTitle = FindCol("คำนำหน้า", "title");
            int colFirst = FindCol("ชื่อจริง", "firstname", "ชื่อ");
            int colLast = FindCol("นามสกุล", "lastname", "สกุล");
            int colLicense = FindCol("เลขที่ใบอนุญาต", "เลขใบอนุญาต", "licenseno", "license");
            int colCourse = FindCol("รหัสหลักสูตร", "curriculumcode", "oiccoursecode", "trainingcoursecode", "coursecode", "รหัสวิชา");
            int colStatus = FindCol("ผลการอบรม", "สถานะการอบรม", "สถานะ", "trainingstatus", "status", "result");
            int colDate = FindCol("วันที่อบรม", "trainingdate", "date");

            var parsed = new List<ParsedOicFileRow>();
            for (int i = 1; i < rawRows.Count; i++)
            {
                var r = rawRows[i];
                string GetCell(int idx) => idx >= 0 && idx < r.Count ? r[idx].Trim() : string.Empty;

                string nid = CleanNationId(GetCell(colNationId));
                if (string.IsNullOrEmpty(nid) && colNationId < 0)
                {
                    // Fallback: detect 13-digit ID in any column of this row
                    foreach (var cell in r)
                    {
                        var candidate = CleanNationId(cell);
                        if (candidate.Length == 13)
                        {
                            nid = candidate;
                            break;
                        }
                    }
                }
                if (string.IsNullOrEmpty(nid)) continue;

                string fullName = GetCell(colFullName);
                if (string.IsNullOrWhiteSpace(fullName))
                {
                    var parts = new[] { GetCell(colTitle), GetCell(colFirst), GetCell(colLast) }.Where(x => !string.IsNullOrWhiteSpace(x));
                    fullName = string.Join(" ", parts);
                }

                parsed.Add(new ParsedOicFileRow
                {
                    RowNumber = i + 1,
                    NationId = nid,
                    FullName = fullName,
                    LicenseNo = GetCell(colLicense),
                    CourseCode = GetCell(colCourse),
                    Status = GetCell(colStatus),
                    TrainingDate = GetCell(colDate)
                });
            }

            return (headers, parsed);
        }

        [HttpPost("reconcile")]
        public async Task<IActionResult> ReconcileWithOicFile(
            [FromForm] IFormFile file,
            [FromForm] string? trainingCourseCode = null,
            [FromForm] int? year = null)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!await BranchScopeHelper.HasMenuPermissionAsync(_context, caller, "oic_batch", requireEdit: true))
            {
                return StatusCode(403, new { message = "ผู้ใช้งานในบทบาทนี้ไม่มีสิทธิ์นำเข้าไฟล์เทียบผล คปภ." });
            }

            if (file == null || file.Length == 0)
            {
                return BadRequest(new { message = "กรุณาอัปโหลดไฟล์ยืนยันผลจาก คปภ. (.xlsx หรือ .csv)" });
            }

            List<string> detectedHeaders;
            List<ParsedOicFileRow> oicRows;
            try
            {
                using var stream = new MemoryStream();
                await file.CopyToAsync(stream);
                stream.Position = 0;
                (detectedHeaders, oicRows) = ParseUploadedOicFile(stream, file.FileName);
            }
            catch (Exception ex)
            {
                return BadRequest(new { message = "ไม่สามารถอ่านไฟล์ที่อัปโหลดได้: " + ex.Message });
            }

            if (oicRows.Count == 0)
            {
                return BadRequest(new { message = "ไม่พบข้อมูลที่มีเลขประจำตัวประชาชน 13 หลักในไฟล์ที่อัปโหลด" });
            }

            var localRows = await BuildExportRowsAsync(caller, year, trainingCourseCode, null, null, "passed", null);

            // Group local rows by NationId (keep best/first record + all codes for cross-check)
            var localByNation = localRows
                .GroupBy(r => r.NationId)
                .ToDictionary(g => g.Key, g => g.ToList(), StringComparer.Ordinal);

            var oicByNation = oicRows
                .GroupBy(r => r.NationId)
                .ToDictionary(g => g.Key, g => g.ToList(), StringComparer.Ordinal);

            var result = new ReconcileResultDto
            {
                FileName = file.FileName,
                DetectedHeaders = detectedHeaders
            };

            // 1. Check all local passed trainees against OIC file
            foreach (var kv in localByNation)
            {
                var nid = kv.Key;
                var locals = kv.Value;
                var lFirst = locals[0];
                var localCodes = string.Join(", ", locals.Select(x => !string.IsNullOrEmpty(x.CurriculumCode) ? x.CurriculumCode : x.TrainingCourseCode).Where(x => !string.IsNullOrEmpty(x)).Distinct());

                if (!oicByNation.TryGetValue(nid, out var oics))
                {
                    result.MissingInOic.Add(new ReconcileRowDto
                    {
                        NationId = nid,
                        LocalName = lFirst.FullName,
                        LocalLicenseNo = lFirst.LicenseNo,
                        LocalCourseCode = localCodes,
                        LocalStatus = lFirst.TrainingStatus,
                        LocalTrainingDate = lFirst.TrainingDateDisplay,
                        MatchCategory = "missingInOic",
                        Note = "ผ่านอบรมในระบบแล้ว แต่ไม่พบรายชื่อในไฟล์ คปภ."
                    });
                    continue;
                }

                var oFirst = oics[0];
                var oicCodes = string.Join(", ", oics.Select(x => x.CourseCode).Where(x => !string.IsNullOrEmpty(x)).Distinct());

                // Check for data discrepancies (rejected/failed status in OIC, license mismatch, or course code mismatch when specified)
                var mismatches = new List<string>();
                if (!string.IsNullOrWhiteSpace(oFirst.Status) &&
                    (oFirst.Status.Contains("ไม่ผ่าน") || oFirst.Status.Contains("ไม่อนุมัติ") || oFirst.Status.Equals("Fail", StringComparison.OrdinalIgnoreCase) || oFirst.Status.Equals("Rejected", StringComparison.OrdinalIgnoreCase)))
                {
                    mismatches.Add($"สถานะฝั่ง คปภ. เป็น \"{oFirst.Status}\"");
                }

                if (!string.IsNullOrWhiteSpace(lFirst.LicenseNo) &&
                    !string.IsNullOrWhiteSpace(oFirst.LicenseNo) &&
                    !string.Equals(NormalizeCompact(lFirst.LicenseNo), NormalizeCompact(oFirst.LicenseNo), StringComparison.OrdinalIgnoreCase))
                {
                    mismatches.Add($"เลขที่ใบอนุญาตไม่ตรง (ระบบ: {lFirst.LicenseNo} vs คปภ.: {oFirst.LicenseNo})");
                }

                if (!string.IsNullOrWhiteSpace(trainingCourseCode) &&
                    !string.IsNullOrWhiteSpace(oicCodes) &&
                    !oics.Any(o => locals.Any(l =>
                        NormalizeCompact(o.CourseCode) == NormalizeCompact(l.TrainingCourseCode) ||
                        NormalizeCompact(o.CourseCode) == NormalizeCompact(l.CurriculumCode) ||
                        l.OicCourseCode.Split(',').Any(sub => NormalizeCompact(sub) == NormalizeCompact(o.CourseCode)))))
                {
                    mismatches.Add($"รหัสหลักสูตรไม่ตรง ({localCodes} vs {oicCodes})");
                }

                var rowDto = new ReconcileRowDto
                {
                    NationId = nid,
                    LocalName = lFirst.FullName,
                    OicName = oFirst.FullName,
                    LocalLicenseNo = lFirst.LicenseNo,
                    OicLicenseNo = oFirst.LicenseNo,
                    LocalCourseCode = localCodes,
                    OicCourseCode = oicCodes,
                    LocalStatus = lFirst.TrainingStatus,
                    OicStatus = oFirst.Status,
                    LocalTrainingDate = lFirst.TrainingDateDisplay,
                    OicTrainingDate = oFirst.TrainingDate,
                    MatchCategory = mismatches.Count > 0 ? "mismatch" : "matched",
                    Note = mismatches.Count > 0 ? string.Join(" | ", mismatches) : "ข้อมูลตรงกันสมบูรณ์"
                };

                if (mismatches.Count > 0) result.Mismatch.Add(rowDto);
                else result.Matched.Add(rowDto);
            }

            // 2. Records in OIC file not found in local passed set (exclude other branches' trainees when branch-scoped)
            HashSet<string>? allAffNids = null;
            HashSet<string>? allowedBranchNids = null;
            if (caller.IsBranchScoped)
            {
                allAffNids = (await _context.PersonAffiliations.AsNoTracking()
                    .Where(a => a.NationId != null)
                    .Select(a => a.NationId!.Trim())
                    .Distinct()
                    .ToListAsync())
                    .ToHashSet(StringComparer.Ordinal);
                allowedBranchNids = await BranchScopeHelper.GetAllowedNationIdsAsync(_context, caller.AllowedBranchIds);
            }

            foreach (var kv in oicByNation)
            {
                if (localByNation.ContainsKey(kv.Key)) continue;
                if (caller.IsBranchScoped && allAffNids != null && allowedBranchNids != null &&
                    allAffNids.Contains(kv.Key) && !allowedBranchNids.Contains(kv.Key))
                {
                    continue;
                }
                var oFirst = kv.Value[0];
                result.MissingInLocal.Add(new ReconcileRowDto
                {
                    NationId = kv.Key,
                    OicName = oFirst.FullName,
                    OicLicenseNo = oFirst.LicenseNo,
                    OicCourseCode = string.Join(", ", kv.Value.Select(x => x.CourseCode).Where(x => !string.IsNullOrEmpty(x)).Distinct()),
                    OicStatus = oFirst.Status,
                    OicTrainingDate = oFirst.TrainingDate,
                    MatchCategory = "missingInLocal",
                    Note = "พบรายชื่อในไฟล์ คปภ. แต่ยังไม่พบผล Stamp ผ่านในระบบ"
                });
            }

            result.Summary = new ReconcileSummaryDto
            {
                LocalTotal = localByNation.Count,
                OicFileTotal = oicByNation.Count,
                MatchedCount = result.Matched.Count,
                MissingInOicCount = result.MissingInOic.Count,
                MissingInLocalCount = result.MissingInLocal.Count,
                MismatchCount = result.Mismatch.Count
            };

            return Ok(result);
        }

        [HttpPost("reconcile/export")]
        public async Task<IActionResult> ExportReconciliationReport([FromBody] ReconcileResultDto dto)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ส่งออกรายงานเทียบผล คปภ." });
            }
            if (dto == null) return BadRequest(new { message = "ไม่พบข้อมูลผลการเทียบ" });

            int totalRows = (dto.MissingInOic?.Count ?? 0) + (dto.MissingInLocal?.Count ?? 0) + (dto.Mismatch?.Count ?? 0) + (dto.Matched?.Count ?? 0);
            string stamp = DateTime.Now.ToString("yyyyMMdd_HHmm");
            string fileName = $"OIC_Reconciliation_Report_{stamp}.xlsx";

            await ExportTrackingController.RecordExportLogAsync(
                _context,
                HttpContext,
                caller,
                reportSource: "oic_reconciliation",
                reportTitle: "รายงานตรวจเทียบผลกับไฟล์ คปภ. (Gap Report)",
                fileFormat: "xlsx",
                fileName: fileName,
                rowCount: totalRows,
                columnMode: "reconcile_gap",
                filterCriteria: new { dto.FileName, dto.Summary },
                filterSummary: $"ตรงกัน={dto.Summary?.MatchedCount ?? 0} | ตกหล่นใน คปภ.={dto.Summary?.MissingInOicCount ?? 0} | ตกหล่นในระบบ={dto.Summary?.MissingInLocalCount ?? 0}",
                branchScope: caller.IsBranchScoped ? string.Join(",", caller.AllowedBranchIds) : "ALL");

            using var wb = new XLWorkbook();

            var sumWs = wb.Worksheets.Add("Summary");
            sumWs.Cell(1, 1).Value = "สรุปผลการตรวจเทียบผลอบรม (OIC Reconciliation Summary)";
            sumWs.Cell(1, 1).Style.Font.Bold = true;
            sumWs.Cell(2, 1).Value = "ไฟล์ที่นำมาเทียบ"; sumWs.Cell(2, 2).Value = dto.FileName ?? "-";
            sumWs.Cell(3, 1).Value = "ผู้ผ่านในระบบ (คน)"; sumWs.Cell(3, 2).Value = dto.Summary?.LocalTotal ?? 0;
            sumWs.Cell(4, 1).Value = "รายชื่อในไฟล์ คปภ. (คน)"; sumWs.Cell(4, 2).Value = dto.Summary?.OicFileTotal ?? 0;
            sumWs.Cell(5, 1).Value = "ตรงกันสมบูรณ์"; sumWs.Cell(5, 2).Value = dto.Summary?.MatchedCount ?? 0;
            sumWs.Cell(6, 1).Value = "ตกหล่นในไฟล์ คปภ. (MissingInOic)"; sumWs.Cell(6, 2).Value = dto.Summary?.MissingInOicCount ?? 0;
            sumWs.Cell(7, 1).Value = "มีใน คปภ. แต่ยังไม่ Stamp (MissingInLocal)"; sumWs.Cell(7, 2).Value = dto.Summary?.MissingInLocalCount ?? 0;
            sumWs.Cell(8, 1).Value = "ข้อมูลไม่ตรงกัน (Mismatch)"; sumWs.Cell(8, 2).Value = dto.Summary?.MismatchCount ?? 0;
            sumWs.Columns().AdjustToContents();

            void WriteSheet(string name, List<ReconcileRowDto>? items, string headerColor)
            {
                var ws = wb.Worksheets.Add(name);
                var cols = new[]
                {
                    "ลำดับ", "เลขประจำตัวประชาชน", "ชื่อ-นามสกุล (ระบบ)", "ชื่อ-นามสกุล (คปภ.)",
                    "เลขใบอนุญาต (ระบบ)", "เลขใบอนุญาต (คปภ.)", "รหัสหลักสูตร (ระบบ)", "รหัสหลักสูตร (คปภ.)",
                    "สถานะ (ระบบ)", "สถานะ (คปภ.)", "วันที่อบรม (ระบบ)", "วันที่อบรม (คปภ.)", "หมายเหตุ"
                };
                for (int c = 0; c < cols.Length; c++)
                {
                    var cell = ws.Cell(1, c + 1);
                    cell.Value = cols[c];
                    cell.Style.Font.Bold = true;
                    cell.Style.Fill.BackgroundColor = XLColor.FromHtml(headerColor);
                    cell.Style.Font.FontColor = XLColor.White;
                }
                if (items != null)
                {
                    for (int i = 0; i < items.Count; i++)
                    {
                        var it = items[i];
                        int r = i + 2;
                        ws.Cell(r, 1).Value = i + 1;
                        ws.Cell(r, 2).SetValue(XLCellValue.FromObject(it.NationId)).Style.NumberFormat.Format = "@";
                        ws.Cell(r, 3).Value = it.LocalName;
                        ws.Cell(r, 4).Value = it.OicName;
                        ws.Cell(r, 5).SetValue(XLCellValue.FromObject(it.LocalLicenseNo)).Style.NumberFormat.Format = "@";
                        ws.Cell(r, 6).SetValue(XLCellValue.FromObject(it.OicLicenseNo)).Style.NumberFormat.Format = "@";
                        ws.Cell(r, 7).Value = it.LocalCourseCode;
                        ws.Cell(r, 8).Value = it.OicCourseCode;
                        ws.Cell(r, 9).Value = it.LocalStatus;
                        ws.Cell(r, 10).Value = it.OicStatus;
                        ws.Cell(r, 11).Value = it.LocalTrainingDate;
                        ws.Cell(r, 12).Value = it.OicTrainingDate;
                        ws.Cell(r, 13).Value = it.Note;
                    }
                }
                ws.Columns().AdjustToContents();
            }

            WriteSheet("MissingInOic", dto.MissingInOic, "#B91C1C");
            WriteSheet("MissingInLocal", dto.MissingInLocal, "#B45309");
            WriteSheet("Mismatch", dto.Mismatch, "#7C3AED");
            WriteSheet("Matched", dto.Matched, "#047857");

            using var ms = new MemoryStream();
            wb.SaveAs(ms);
            return File(ms.ToArray(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fileName);
        }
    }
}
