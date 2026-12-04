using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using ClosedXML.Excel;
using Microsoft.EntityFrameworkCore;
using backend.Data;
using backend.Models;

namespace backend.Services
{
    public class TrainingImportRowDto
    {
        public int RowIndex { get; set; }
        public string? NationalId { get; set; }
        public string? OriginalLicenseNo { get; set; }
        public string? OriginalPrefix { get; set; }
        public string? OriginalFirstName { get; set; }
        public string? OriginalLastName { get; set; }
        public string? DeductionPrivilege { get; set; } // Col J (Y/N)
        public string? TrainingStatus { get; set; } // Col L (อนุมัติ, ไม่ผ่าน)
        public string? DeductionDocStatus { get; set; } // Col M
        public string? TrainingDateDisplay { get; set; } // Col Q
        public string? TrainingCourseCode { get; set; } // Col R (e.g. A4P1_04, B0N0O00)
        public string? TrainingCourseName { get; set; } // Col S
        public string? VerifiedTitleTh { get; set; } // Col T
        public string? VerifiedFirstNameTh { get; set; } // Col U
        public string? VerifiedLastNameTh { get; set; } // Col V
        public string? VerifiedLicenseNo { get; set; } // Col W
        public string? VerifiedLicenseIssueDate { get; set; } // Col X
        public string? VerifiedLicenseExpiryDate { get; set; } // Col Y
        public string? VerifiedApplicantType { get; set; } // Col Z
        public string? VerifiedLicenseType { get; set; } // Col AA
        public string? VerifiedInsuranceType { get; set; } // Col AB
        public string? ProgressPercent { get; set; } // Col AC
        public string? ScorePercent { get; set; } // Col AD
        public string? EnrollmentUrl { get; set; } // Col AE
        public string? PassedSubjectsDisplay { get; set; } // รายการวิชาที่ผ่าน
        public int PassedSubjectCount { get; set; }
        public int TotalSubjectCount { get; set; }
        public List<int> PassedRenewCourseIds { get; set; } = new List<int>();

        // Matching & Audit status
        public bool IsPersonMatched { get; set; }
        public bool IsCourseMatched { get; set; }
        public bool IsDataMismatch { get; set; }
        public string? MismatchDetails { get; set; }
        public string? SystemPersonName { get; set; }
        public string? SystemLicenseNo { get; set; }
        public string? CourseTypeName { get; set; } // Basic or Renew
    }

    public class TrainingImportSummaryDto
    {
        public string FileName { get; set; } = string.Empty;
        public int TotalRows { get; set; }
        public int PassedCount { get; set; }
        public int FailedCount { get; set; }
        public int DeductionCount { get; set; }
        public int MatchedPersonsCount { get; set; }
        public int UnmatchedPersonsCount { get; set; }
        public int MismatchedDataCount { get; set; }
        public int UpdatedRecordsCount { get; set; }
        public int InsertedRecordsCount { get; set; }
        public List<TrainingImportRowDto> Rows { get; set; } = new List<TrainingImportRowDto>();
    }

    public class TrainingImportService
    {
        private readonly AppDbContext _context;

        public TrainingImportService(AppDbContext context)
        {
            _context = context;
        }

        public static bool IsTrainingPassed(string? status)
        {
            if (string.IsNullOrWhiteSpace(status)) return false;
            var s = status.Trim().ToLowerInvariant();
            if (s.StartsWith("ไม่ผ่าน") || s.StartsWith("ไม่สำเร็จ") || s == "failed" || s == "fail") return false;
            if (s.Contains("ยืนยันวิชาแล้ว") || s.Contains("ยืนยันครบ")) return true;
            if (s.Contains("1/2") || s.Contains("0 วิชา")) return false;
            return s.Contains("ครบทุกวิชา") || s == "ผ่าน" || s.StartsWith("อนุมัติ") || s == "passed" || s == "pass" || s == "approved" || s == "สำเร็จ";
        }

        private static string NormalizeCompact(string? text)
        {
            if (string.IsNullOrWhiteSpace(text)) return string.Empty;
            return Regex.Replace(text, @"\s+", "").ToLowerInvariant();
        }

        /// <summary>
        /// Returns true if the training record belongs to Renew 4+ (ต่ออายุครั้งที่ 4 เป็นต้นไป)
        /// and NOT a basic/new/renew 1-3 course (e.g. ตว0..3, นว0..3).
        /// </summary>
        public static bool IsRenew4Course(string? courseCode, string? courseName, List<MstCourseCurriculum>? allCurriculums = null)
        {
            var code = (courseCode ?? "").Trim();
            var name = (courseName ?? "").Trim();

            // Explicitly exclude basic / renew 1-3 codes (ตว0..3, นว0..3, B0..B3, A0..A3)
            if (Regex.IsMatch(code, @"^(ตว|นว|ตนว)[0-3]", RegexOptions.IgnoreCase) ||
                Regex.IsMatch(code, @"^[AB][0-3]", RegexOptions.IgnoreCase) ||
                Regex.IsMatch(name, @"(^|[_\s])(ตว|นว)\.[0-3]", RegexOptions.IgnoreCase))
            {
                return false;
            }

            if (!string.IsNullOrEmpty(code) &&
                (code.Contains("464", StringComparison.OrdinalIgnoreCase) ||
                 code.StartsWith("ตนว4", StringComparison.OrdinalIgnoreCase) ||
                 code.StartsWith("ตว4", StringComparison.OrdinalIgnoreCase) ||
                 code.StartsWith("นว4", StringComparison.OrdinalIgnoreCase) ||
                 code.StartsWith("A4", StringComparison.OrdinalIgnoreCase) ||
                 code.StartsWith("B4", StringComparison.OrdinalIgnoreCase)))
            {
                return true;
            }

            if (!string.IsNullOrEmpty(name) &&
                (name.Contains("ตนว.4") || name.Contains("นว.4") || name.Contains("ตว.4") ||
                 name.Contains("ต่อ 4") || name.Contains("ต่ออายุครั้งที่ 4") ||
                 name.Contains("_4_") || name.Contains(".4_")))
            {
                return true;
            }

            if (allCurriculums != null && !string.IsNullOrEmpty(code))
            {
                var cur = allCurriculums.FirstOrDefault(c =>
                    (!string.IsNullOrEmpty(c.TrainingCourseCode) && string.Equals(c.TrainingCourseCode.Trim(), code, StringComparison.OrdinalIgnoreCase)) ||
                    (!string.IsNullOrEmpty(c.CurriculumCode) && string.Equals(c.CurriculumCode.Trim(), code, StringComparison.OrdinalIgnoreCase)));
                if (cur != null)
                {
                    return string.Equals(cur.CourseType, "renew", StringComparison.OrdinalIgnoreCase);
                }
            }

            // If neither code nor name identifies basic vs renew4 (e.g. subject-only lookup), allow matching unless it looks like a basic syllabus
            if (string.IsNullOrEmpty(code) && string.IsNullOrEmpty(name))
            {
                return true;
            }

            return !name.Contains("ขอรับ") && !name.Contains("ครั้งที่ 1") && !name.Contains("ครั้งที่ 2") && !name.Contains("ครั้งที่ 3");
        }

        public static HashSet<int> MatchRenewCourseIds(string? subjectCode, string? subjectName, string? courseName, List<MstRenewCourse> allCourses, List<MstCourseCurriculum> allCurriculums)
        {
            var matched = new HashSet<int>();

            // Guard: Basic courses (ขอรับใหม่ / ต่อ 1-3) must NEVER be stamped into Renew 4+ 5-year subjects
            if (!IsRenew4Course(subjectCode, courseName, allCurriculums))
            {
                return matched;
            }

            var sText = $"{subjectName} {courseName} {subjectCode}".Trim();
            if (string.IsNullOrWhiteSpace(sText)) return matched;

            var sCompact = NormalizeCompact(sText);

            // 1. Direct & Whitespace-Normalized Name Match with all 36 MstRenewCourse entries
            foreach (var c in allCourses)
            {
                if (!string.IsNullOrWhiteSpace(c.Name))
                {
                    if (sText.Contains(c.Name) || sCompact.Contains(NormalizeCompact(c.Name)))
                    {
                        matched.Add(c.Id);
                    }
                }
            }

            // 2. High-accuracy Thai keyword & variation matching for Renew 4 subjects (IDs 1-17)
            var lowerText = sText.ToLowerInvariant();
            if (sText.Contains("การกำกับดูแลบริษัทประกันภัยตามระดับความเสี่ยง") || sText.Contains("ระดับความเสี่ยง")) matched.Add(1);
            if (lowerText.Contains("non-motor") || lowerText.Contains("nonmotor") || (sText.Contains("สินไหมทดแทน") && !sText.Contains("ยานยนต์") && !sText.Contains("รถยนต์") && !sText.Contains("จ่ายค่าสินไหมทดแทนประกันวินาศภัย"))) matched.Add(2);
            if (sText.Contains("การประกันความเสี่ยงภัยทรัพย์สิน") || sText.Contains("การประกันภัยความเสี่ยงภัยทรัพย์สิน") || sText.Contains("ความเสี่ยงภัยทรัพย์สิน")) matched.Add(3);
            if (sText.Contains("การวางแผนเพื่อวัยเกษียณ") || sText.Contains("วัยเกษียณ")) matched.Add(4);
            if (sText.Contains("การวางแผนภาษีสำหรับตัวแทนและนายหน้า") || sText.Contains("การวางแผนภาษี") || (sText.Contains("ภาษีสำหรับตัวแทน") && !sText.Contains("พื้นฐาน"))) matched.Add(5);
            if (sText.Contains("การประกันภัยต่อ")) matched.Add(6);
            if (sText.Contains("จรรยาบรรณและศีลธรรมของตัวแทน/นายหน้า") || sText.Contains("จรรยาบรรณและศีลธรรม")) matched.Add(7);
            if (sText.Contains("จราจรทางบก") || sText.Contains("จราจร")) matched.Add(8);
            if (sText.Contains("คุ้มครองข้อมูลส่วนบุคคล") || lowerText.Contains("pdpa")) matched.Add(9);
            if (sText.Contains("เสนอขายถูกหลักประกันภัยเติบโต") || sText.Contains("เสนอขายถูกหลัก")) matched.Add(10);
            if (sText.Contains("ฟอกเงิน") || lowerText.Contains("amlo") || sText.Contains("ปปง") || sText.Contains("ต่อต้านการสนับสนุนทางการเงินแก่การก่อการร้าย")) matched.Add(11);
            if (sText.Contains("รถยนต์ไฟฟ้า") || (sText.Contains("ผู้ประสบภัยจากรถ") && !sText.Contains("พ.ร.บ."))) matched.Add(12);
            if (sText.Contains("ทวงถามหนี้")) matched.Add(13);
            if (sText.Contains("ความเสี่ยงต่อความรับผิดในฐานะตัวแทน/นายหน้า") || sText.Contains("ความรับผิดในฐานะตัวแทน")) matched.Add(14);
            if (sText.Contains("การตลาดยุคใหม่")) matched.Add(15);
            if (sText.Contains("รู้จักประกันภัยสุขภาพ") || sText.Contains("ประกันภัยสุขภาพ")) matched.Add(16);
            if (sText.Contains("การพิจารณารับประกันภัยรถยนต์") || sText.Contains("รับประกันภัยรถยนต์")) matched.Add(17);

            // 3. Direct Code Match with MstCourseCurriculum using TrainingCourseCode (announcement code e.g. A4P1_02, B4P1_03)
            // NOTE: Do NOT match against CurriculumCode because CurriculumCode ("ตนว4642037") covers multiple subjects!
            if (!string.IsNullOrEmpty(subjectCode))
            {
                var curMatch = allCurriculums.FirstOrDefault(c =>
                    string.Equals(c.CourseType, "renew", StringComparison.OrdinalIgnoreCase) &&
                    !string.IsNullOrEmpty(c.TrainingCourseCode) &&
                    string.Equals(c.TrainingCourseCode.Trim(), subjectCode.Trim(), StringComparison.OrdinalIgnoreCase));
                if (curMatch != null && curMatch.CourseId > 0)
                {
                    matched.Add(curMatch.CourseId);
                }
            }

            return matched;
        }

        /// <summary>
        /// Synchronizes all passed Renew 4+ stamped training results from trn_training_result
        /// into persontraining5y and legacy register.past_training_5y (idempotent, deduplicated).
        /// </summary>
        public static async Task<(int Inserted5y, int UpdatedRegisters, int AffectedPersons)> SyncAllPassedStampsToPersonTraining5yAsync(
            AppDbContext context,
            IEnumerable<string>? targetNationIds = null)
        {
            var allRenewCourses = await context.RenewCourses.AsNoTracking().ToListAsync();
            var allCurriculums = await context.CourseCurriculums.AsNoTracking().ToListAsync();
            var courseNameById = allRenewCourses.ToDictionary(c => c.Id, c => c.Name);

            var filterSet = targetNationIds != null
                ? new HashSet<string>(targetNationIds.Where(n => !string.IsNullOrWhiteSpace(n)).Select(n => n.Trim()))
                : null;

            var trQuery = context.TrainingResults.AsNoTracking().AsQueryable();
            if (filterSet != null && filterSet.Count > 0)
            {
                trQuery = trQuery.Where(t => t.NationId != null && filterSet.Contains(t.NationId));
            }
            var allStamps = await trQuery.ToListAsync();

            // Build map: NationId -> HashSet<CourseId> of passed Renew 4+ subjects
            var passedByNation = new Dictionary<string, HashSet<int>>(StringComparer.Ordinal);
            foreach (var tr in allStamps)
            {
                if (string.IsNullOrWhiteSpace(tr.NationId) || !IsTrainingPassed(tr.TrainingStatus)) continue;
                var matchedIds = MatchRenewCourseIds(tr.TrainingCourseCode, tr.SubjectNames, tr.TrainingCourseName, allRenewCourses, allCurriculums);
                if (matchedIds.Count == 0) continue;

                var nid = tr.NationId.Trim();
                if (!passedByNation.TryGetValue(nid, out var set))
                {
                    set = new HashSet<int>();
                    passedByNation[nid] = set;
                }
                foreach (var cid in matchedIds) set.Add(cid);
            }

            if (passedByNation.Count == 0)
            {
                return (0, 0, 0);
            }

            var candidateNationIds = passedByNation.Keys.ToList();

            // Only insert persontraining5y rows for NationIds that exist in person table (preserves FK integrity on SQL Server)
            var existingPersonIds = new HashSet<string>(
                await context.Persons
                    .AsNoTracking()
                    .Where(p => p.NationId != null && candidateNationIds.Contains(p.NationId))
                    .Select(p => p.NationId!)
                    .ToListAsync(),
                StringComparer.Ordinal);

            var existing5yList = await context.PersonTrainings5y
                .AsNoTracking()
                .Where(t => t.NationId != null && existingPersonIds.Contains(t.NationId) && t.CourseId != null)
                .Select(t => new { t.NationId, t.CourseId })
                .ToListAsync();

            var existing5ySet = new HashSet<(string, int)>();
            foreach (var item in existing5yList)
            {
                if (!string.IsNullOrEmpty(item.NationId) && item.CourseId.HasValue)
                {
                    existing5ySet.Add((item.NationId.Trim(), item.CourseId.Value));
                }
            }

            int inserted5y = 0;
            var affectedPersons = new HashSet<string>(StringComparer.Ordinal);
            var toInsert = new List<PersonTraining5y>();

            foreach (var kvp in passedByNation)
            {
                var nid = kvp.Key;
                if (!existingPersonIds.Contains(nid)) continue;

                foreach (var cid in kvp.Value.OrderBy(x => x))
                {
                    if (!existing5ySet.Contains((nid, cid)))
                    {
                        toInsert.Add(new PersonTraining5y
                        {
                            NationId = nid,
                            CourseId = cid
                        });
                        existing5ySet.Add((nid, cid));
                        inserted5y++;
                        affectedPersons.Add(nid);
                    }
                }
            }

            if (toInsert.Count > 0)
            {
                context.PersonTrainings5y.AddRange(toInsert);
            }

            // Also sync legacy register.past_training_5y for all affected NationIds so Enquiry/Legacy views stay 100% consistent
            var registers = await context.Registers
                .Where(r => r.NationalId != null && candidateNationIds.Contains(r.NationalId))
                .ToListAsync();

            int updatedRegisters = 0;
            foreach (var reg in registers)
            {
                var nid = reg.NationalId?.Trim();
                if (string.IsNullOrEmpty(nid) || !passedByNation.TryGetValue(nid, out var passedIds) || passedIds.Count == 0)
                    continue;

                var existingNames = new List<string>();
                var existingCompact = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                if (!string.IsNullOrWhiteSpace(reg.PastTraining5y))
                {
                    foreach (var part in Regex.Split(reg.PastTraining5y, @"\s*;\s*|\n+"))
                    {
                        var trimmed = part.Trim();
                        if (string.IsNullOrEmpty(trimmed) || trimmed == "ไม่มีข้อมูล" || trimmed == "ไม่เคยผ่านการอบรมมาก่อน") continue;
                        var key = NormalizeCompact(trimmed);
                        if (!existingCompact.Contains(key))
                        {
                            existingCompact.Add(key);
                            existingNames.Add(trimmed);
                        }
                    }
                }

                bool regChanged = false;
                foreach (var cid in passedIds.OrderBy(x => x))
                {
                    if (courseNameById.TryGetValue(cid, out var cname) && !string.IsNullOrWhiteSpace(cname))
                    {
                        var key = NormalizeCompact(cname);
                        if (!existingCompact.Contains(key))
                        {
                            existingCompact.Add(key);
                            existingNames.Add(cname);
                            regChanged = true;
                        }
                    }
                }

                if (regChanged)
                {
                    reg.PastTraining5y = string.Join(";", existingNames);
                    updatedRegisters++;
                    affectedPersons.Add(nid);
                }
            }

            if (toInsert.Count > 0 || updatedRegisters > 0)
            {
                await context.SaveChangesAsync();
            }

            return (inserted5y, updatedRegisters, affectedPersons.Count);
        }

        public static int? MatchRenewCourseId(string? subjectCode, string? subjectName, List<MstRenewCourse> allCourses, List<MstCourseCurriculum> allCurriculums)
        {
            var set = MatchRenewCourseIds(subjectCode, subjectName, null, allCourses, allCurriculums);
            return set.Count > 0 ? set.First() : null;
        }

        public byte[] GenerateTemplateExcel()
        {
            var candidates = new[]
            {
                Path.Combine(AppContext.BaseDirectory, "Templates", "template_training_result_stamp.xlsx"),
                Path.Combine(Directory.GetCurrentDirectory(), "Templates", "template_training_result_stamp.xlsx"),
                Path.Combine(Directory.GetCurrentDirectory(), "dotnet", "backend", "Templates", "template_training_result_stamp.xlsx")
            };

            foreach (var path in candidates)
            {
                if (File.Exists(path))
                {
                    return File.ReadAllBytes(path);
                }
            }

            using var workbook = new XLWorkbook();

            // Sheet 1: Exact structure expected by ParseExcelRows (Headers on Row 1 & Row 3, Data starts at Row 4)
            var ws = workbook.Worksheets.Add("Sheet1");

            // Row 1: Technical field codes (Col C..K)
            ws.Cell(1, 3).Value = "F_CMD";
            ws.Cell(1, 4).Value = "ITEM";
            ws.Cell(1, 5).Value = "AG_LICENSE";
            ws.Cell(1, 6).Value = "AG_ID_CARD";
            ws.Cell(1, 7).Value = "PREFIX_CODE";
            ws.Cell(1, 8).Value = "AG_FNAME_TH";
            ws.Cell(1, 9).Value = "AG_LNAME_TH";
            ws.Cell(1, 10).Value = "F_DEDUCTION";
            ws.Cell(1, 11).Value = "REMARK";

            var row1Range = ws.Range(1, 1, 1, 31);
            row1Range.Style.Font.FontSize = 9;
            row1Range.Style.Font.FontColor = XLColor.FromHtml("#475569");
            row1Range.Style.Fill.BackgroundColor = XLColor.FromHtml("#F1F5F9");

            // Row 2: Blank spacer row (matches Viriyah Online Learning export format)

            // Row 3: Thai column headers (Col A..AE)
            string[] headers =
            {
                "1.H.0.0.0",                           // A (1)
                "EID",                                 // B (2)
                "คำสั่ง",                               // C (3)
                "ลำดับ",                                // D (4)
                "เลขที่ใบอนุญาต",                        // E (5)
                "หมายเลขบัตรประชาชน",                    // F (6)
                "คำนำหน้า",                             // G (7)
                "ชื่อ",                                 // H (8)
                "นามสกุล",                              // I (9)
                "สิทธิลดหย่อนเฉพาะต่อ 4 ขึ้นไป",           // J (10)
                "หมายเหตุ",                             // K (11)
                "สถานะการลงทะเบียน",                    // L (12)
                "สถานะเอกสารลดหย่อน",                   // M (13)
                "สถานะเอกสารเพิ่มเติม",                   // N (14)
                "อีเมล",                                // O (15)
                "เบอร์โทร",                             // P (16)
                "รอบการเรียน",                          // Q (17)
                "รหัสหลักสูตร",                          // R (18)
                "ชื่อหลักสูตร",                          // S (19)
                "คำนำหน้า (จากระบบ)",                   // T (20)
                "ชื่อ (จากระบบ)",                       // U (21)
                "นามสกุล (จากระบบ)",                    // V (22)
                "เลขที่ใบอนุญาตประกันวินาศภัย",            // W (23)
                "วันที่ออกใบอนุญาตประกันวินาศภัย",         // X (24)
                "วันที่ใบอนุญาตประกันวินาศภัยหมดอายุ",      // Y (25)
                "ประเภทผู้สมัคร",                        // Z (26)
                "ประเภทใบอนุญาต",                       // AA (27)
                "ประเภทการประกัน",                      // AB (28)
                "% ความคืบหน้าการเรียน",                 // AC (29)
                "% คะแนนแบบทดสอบหลังเรียน",             // AD (30)
                "ลิงก์"                                 // AE (31)
            };

            for (int col = 1; col <= headers.Length; col++)
            {
                ws.Cell(3, col).Value = headers[col - 1];
            }

            var headerRange = ws.Range(3, 1, 3, headers.Length);
            headerRange.Style.Font.Bold = true;
            headerRange.Style.Font.FontColor = XLColor.White;
            headerRange.Style.Fill.BackgroundColor = XLColor.FromHtml("#1E3A8A");
            headerRange.Style.Alignment.Vertical = XLAlignmentVerticalValues.Center;
            headerRange.Style.Alignment.WrapText = true;
            ws.Row(3).Height = 28;

            // Format ID / License / Phone columns as text so Excel preserves leading zeros & 13-digit IDs
            int[] textCols = { 5, 6, 16, 23, 24, 25 };
            foreach (int col in textCols)
            {
                ws.Column(col).Style.NumberFormat.Format = "@";
            }

            // Sample Data Row 4 (Passed / Approved)
            string[] sampleRow1 =
            {
                "1.1.N.0.0",
                "EID0000001",
                "[1.1.N.0.0]-ADD",
                "1",
                "6504000001",
                "1100100000001",
                "นาย",
                "สมชาย",
                "ใจดี",
                "N",
                "P",
                "อนุมัติ",
                "",
                "",
                "somchai@example.com",
                "0810000001",
                "19/08/2569",
                "A4P1_04",
                "การวางแผนเพื่อวัยเกษียณ",
                "นาย",
                "สมชาย",
                "ใจดี",
                "6504000001",
                "2024-01-15",
                "2029-01-14",
                "ตัวแทน",
                "ต่ออายุครั้งที่ 4 เป็นต้นไป",
                "ประกันวินาศภัย",
                "100%",
                "85%",
                "https://vonlinelearning.viriyah.co.th/"
            };

            // Sample Data Row 5 (Failed + Deduction Privilege Y)
            string[] sampleRow2 =
            {
                "1.1.N.0.0",
                "EID0000002",
                "[1.1.N.0.0]-ADD",
                "2",
                "6502000002",
                "1100100000002",
                "นางสาว",
                "สมหญิง",
                "รักเรียน",
                "Y",
                "",
                "ไม่ผ่าน",
                "ผ่านการตรวจสอบ",
                "",
                "somying@example.com",
                "0810000002",
                "19/08/2569",
                "B0N0O00",
                "ขอรับใบอนุญาตตัวแทนประกันวินาศภัย",
                "นางสาว",
                "สมหญิง",
                "รักเรียน",
                "6502000002",
                "2025-03-01",
                "2026-02-28",
                "นายหน้า",
                "ขอรับใบอนุญาต",
                "ประกันวินาศภัย",
                "60%",
                "50%",
                "https://vonlinelearning.viriyah.co.th/"
            };

            for (int col = 1; col <= sampleRow1.Length; col++)
            {
                ws.Cell(4, col).Value = sampleRow1[col - 1];
                ws.Cell(5, col).Value = sampleRow2[col - 1];
            }

            var dataRange = ws.Range(4, 1, 5, headers.Length);
            dataRange.Style.Border.OutsideBorder = XLBorderStyleValues.Thin;
            dataRange.Style.Border.InsideBorder = XLBorderStyleValues.Thin;
            dataRange.Style.Border.OutsideBorderColor = XLColor.FromHtml("#CBD5E1");
            dataRange.Style.Border.InsideBorderColor = XLColor.FromHtml("#CBD5E1");

            ws.SheetView.FreezeRows(3);
            ws.Columns(1, headers.Length).AdjustToContents();

            // Sheet 2: Instructions & Column Guide (ignored by ParseExcelRows which reads only Worksheets.FirstOrDefault())
            var guide = workbook.Worksheets.Add("คำอธิบายคอลัมน์");
            guide.Cell(1, 1).Value = "คู่มือรูปแบบไฟล์นำเข้าผลการอบรม (Training Result Stamp)";
            guide.Cell(1, 1).Style.Font.Bold = true;
            guide.Cell(1, 1).Style.Font.FontSize = 14;
            guide.Cell(1, 1).Style.Font.FontColor = XLColor.FromHtml("#1E3A8A");

            guide.Cell(2, 1).Value = "หมายเหตุสำคัญ: ระบบจะอ่านข้อมูลจาก Sheet แรก (Sheet1) โดยเริ่มอ่านข้อมูลตั้งแต่แถวที่ 4 เป็นต้นไป (แถวที่ 1-3 เป็นหัวตาราง ห้ามลบออก)";
            guide.Cell(2, 1).Style.Font.Bold = true;
            guide.Cell(2, 1).Style.Font.FontColor = XLColor.FromHtml("#B91C1C");

            string[] guideHeaders = { "คอลัมน์", "ชื่อหัวคอลัมน์ (แถว 3)", "ความจำเป็น", "รูปแบบ / ค่าที่รองรับ", "คำอธิบายการใช้งานในระบบ" };
            for (int c = 1; c <= guideHeaders.Length; c++)
            {
                guide.Cell(4, c).Value = guideHeaders[c - 1];
            }
            var gHead = guide.Range(4, 1, 4, guideHeaders.Length);
            gHead.Style.Font.Bold = true;
            gHead.Style.Font.FontColor = XLColor.White;
            gHead.Style.Fill.BackgroundColor = XLColor.FromHtml("#1E3A8A");

            string[][] guideRows =
            {
                new[] { "E", "เลขที่ใบอนุญาต", "แนะนำ", "ตัวเลข 10 หลัก (Text)", "เลขที่ใบอนุญาตเดิมของผู้เข้าอบรม" },
                new[] { "F", "หมายเลขบัตรประชาชน", "จำเป็น *", "ตัวเลข 13 หลัก (Text)", "ใช้จับคู่กับผู้สมัครในระบบ (Person)" },
                new[] { "G - I", "คำนำหน้า / ชื่อ / นามสกุล", "แนะนำ", "ข้อความภาษาไทย", "ชื่อ-สกุลเดิมจากใบสมัคร" },
                new[] { "J", "สิทธิลดหย่อนเฉพาะต่อ 4 ขึ้นไป", "ไม่บังคับ", "Y หรือ N", "หากเป็น Y ระบบจะบันทึกสิทธิลดหย่อนให้" },
                new[] { "L", "สถานะการลงทะเบียน", "จำเป็น *", "อนุมัติ / ผ่าน / ไม่ผ่าน", "หากเป็น 'อนุมัติ' หรือ 'ผ่าน' จะ Stamp confirmed = true" },
                new[] { "M", "สถานะเอกสารลดหย่อน", "ไม่บังคับ", "ข้อความ", "สถานะตรวจเอกสารลดหย่อน" },
                new[] { "Q", "รอบการเรียน", "แนะนำ", "เช่น 19/08/2569", "วันที่/รอบการอบรมที่แสดงในรายงาน" },
                new[] { "R", "รหัสหลักสูตร", "จำเป็น *", "เช่น A4P1_04, B0N0O00", "ใช้จับคู่หลักสูตรในระบบ (mst_course_curriculum)" },
                new[] { "S", "ชื่อหลักสูตร", "แนะนำ", "ข้อความ", "ชื่อหลักสูตรที่เข้าอบรม" },
                new[] { "T - V", "คำนำหน้า / ชื่อ / นามสกุล (จากระบบ)", "แนะนำ", "ข้อความภาษาไทย", "ข้อมูลที่ผ่านการตรวจสอบแล้ว (ใช้ตรวจ Mismatch และซิงค์เข้า Person)" },
                new[] { "W", "เลขที่ใบอนุญาตประกันวินาศภัย", "แนะนำ", "ตัวเลข 10 หลัก (Text)", "เลขที่ใบอนุญาตที่ผ่านการตรวจสอบแล้ว (ใช้ซิงค์เข้า PersonLicense)" },
                new[] { "X - Y", "วันที่ออก / วันหมดอายุใบอนุญาต", "ไม่บังคับ", "yyyy-MM-dd หรือ dd/MM/yyyy", "วันออกและวันหมดอายุใบอนุญาต (ใช้ซิงค์เมื่อเปิด syncVerifiedData)" },
                new[] { "Z - AB", "ประเภทผู้สมัคร / ใบอนุญาต / การประกัน", "ไม่บังคับ", "ข้อความ", "ข้อมูลจำแนกจากระบบอบรม" },
                new[] { "AC - AE", "% ความคืบหน้า / % คะแนน / ลิงก์", "ไม่บังคับ", "เช่น 100%, 85%, URL", "ผลความคืบหน้า คะแนนสอบ และลิงก์หลักสูตร" }
            };

            for (int i = 0; i < guideRows.Length; i++)
            {
                int r = 5 + i;
                for (int c = 0; c < guideRows[i].Length; c++)
                {
                    guide.Cell(r, c + 1).Value = guideRows[i][c];
                }
            }

            var gBody = guide.Range(4, 1, 4 + guideRows.Length, guideHeaders.Length);
            gBody.Style.Border.OutsideBorder = XLBorderStyleValues.Thin;
            gBody.Style.Border.InsideBorder = XLBorderStyleValues.Thin;
            gBody.Style.Border.OutsideBorderColor = XLColor.FromHtml("#CBD5E1");
            gBody.Style.Border.InsideBorderColor = XLColor.FromHtml("#CBD5E1");
            guide.Columns(1, guideHeaders.Length).AdjustToContents();

            using var ms = new MemoryStream();
            workbook.SaveAs(ms);
            return ms.ToArray();
        }

        public async Task<TrainingImportSummaryDto> ParseAndPreviewExcelAsync(Stream fileStream, string fileName)
        {
            var rows = ParseExcelRows(fileStream);
            var summary = await EvaluateRowsAsync(rows, fileName);
            return summary;
        }

        public async Task<TrainingImportSummaryDto> ExecuteStampAsync(Stream fileStream, string fileName, bool syncVerifiedDataToPerson = false)
        {
            var rows = ParseExcelRows(fileStream);
            var summary = await EvaluateRowsAsync(rows, fileName);

            // Pre-fetch persons, registrations, licenses, and 5y trainings
            var nationIds = rows.Where(r => !string.IsNullOrEmpty(r.NationalId)).Select(r => r.NationalId!).Distinct().ToList();
            var persons = await _context.Persons
                .Include(p => p.Registrations)
                .Include(p => p.Licenses)
                .Include(p => p.Trainings)
                .Where(p => nationIds.Contains(p.NationId!))
                .ToDictionaryAsync(p => p.NationId!, p => p);

            // Pre-fetch existing training results for all nationIds to check for duplicates
            var existingResults = await _context.TrainingResults
                .Where(t => nationIds.Contains(t.NationId!))
                .ToListAsync();

            // Match lookups:
            // 1. Exact match: (NationId, TrainingCourseName, SubjectNames, NormalizedDate)
            // 2. Subject match: (NationId, SubjectNames, NormalizedDate)
            var existingMapExact = new Dictionary<string, TrnTrainingResult>(StringComparer.OrdinalIgnoreCase);
            var existingMapSubject = new Dictionary<string, TrnTrainingResult>(StringComparer.OrdinalIgnoreCase);

            foreach (var ex in existingResults)
            {
                var normD = NormalizeToStartDate(ex.TrainingCourseName, ex.TrainingDateDisplay ?? "");
                var exactK = $"{ex.NationId?.Trim()}_{ex.TrainingCourseName?.Trim()}_{ex.SubjectNames?.Trim()}_{normD}";
                if (!existingMapExact.ContainsKey(exactK))
                {
                    existingMapExact[exactK] = ex;
                }
                if (!string.IsNullOrEmpty(ex.SubjectNames))
                {
                    var subK = $"{ex.NationId?.Trim()}_{ex.SubjectNames?.Trim()}_{normD}";
                    if (!existingMapSubject.ContainsKey(subK))
                    {
                        existingMapSubject[subK] = ex;
                    }
                }
            }

            int updatedRecordsCount = 0;
            int insertedRecordsCount = 0;

            var allRenewCourses = await _context.RenewCourses.ToListAsync();
            var allCurriculums = await _context.CourseCurriculums.ToListAsync();

            foreach (var r in summary.Rows)
            {
                var normTrainingDate = NormalizeToStartDate(r.TrainingCourseName, r.TrainingDateDisplay ?? "");
                var subName = !string.IsNullOrEmpty(r.PassedSubjectsDisplay) && r.PassedSubjectsDisplay != "ไม่มีวิชาที่ผ่าน" 
                    ? r.PassedSubjectsDisplay 
                    : r.TrainingCourseName;

                int? personRegId = null;

                if (!string.IsNullOrEmpty(r.NationalId) && persons.TryGetValue(r.NationalId, out var person))
                {
                    var latestReg = person.Registrations.OrderByDescending(reg => reg.Id).FirstOrDefault();
                    if (latestReg != null)
                    {
                        personRegId = latestReg.Id;

                        // If passed in training system ("อนุมัติ" or "ผ่าน"), stamp confirmed status
                        if (IsTrainingPassed(r.TrainingStatus))
                        {
                            latestReg.confirmed = true;
                            latestReg.completion_time = DateTime.Now;
                        }

                        // 1. Update Deduction data if flagged as 'Y' in uploaded file
                        if (r.DeductionPrivilege == "Y")
                        {
                            latestReg.DeductionPrivilege = "MasterDegree";
                            if (string.IsNullOrEmpty(latestReg.MasterDegreeStatus))
                            {
                                latestReg.MasterDegreeStatus = !string.IsNullOrEmpty(r.DeductionDocStatus) ? r.DeductionDocStatus : "เคยยื่นเอกสาร";
                            }
                        }
                    }

                    // Optional sync of verified data to person master & license
                    if (syncVerifiedDataToPerson)
                    {
                        if (!string.IsNullOrWhiteSpace(r.VerifiedTitleTh)) person.TitleTh = r.VerifiedTitleTh.Trim();
                        if (!string.IsNullOrWhiteSpace(r.VerifiedFirstNameTh)) person.FirstNameTh = r.VerifiedFirstNameTh.Trim();
                        if (!string.IsNullOrWhiteSpace(r.VerifiedLastNameTh)) person.LastNameTh = r.VerifiedLastNameTh.Trim();

                        var license = person.Licenses.FirstOrDefault();
                        if (!string.IsNullOrWhiteSpace(r.VerifiedLicenseNo))
                        {
                            var cleanLic = r.VerifiedLicenseNo.Trim();
                            if (license == null)
                            {
                                license = new PersonLicense
                                {
                                    NationId = person.NationId,
                                    LicenseNo = cleanLic
                                };
                                person.Licenses.Add(license);
                            }
                            else
                            {
                                license.LicenseNo = cleanLic;
                            }
                        }

                        if (license != null)
                        {
                            if (DateTime.TryParse(r.VerifiedLicenseIssueDate, out var issueDate))
                            {
                                license.LicenseIssueDate = issueDate;
                            }
                            if (DateTime.TryParse(r.VerifiedLicenseExpiryDate, out var expiryDate))
                            {
                                license.LicenseExpiryDate = expiryDate;
                            }
                        }
                    }
                }

                // Check for duplicate record: If already stamped, UPDATE existing record instead of inserting new
                var exactKey = $"{r.NationalId?.Trim()}_{r.TrainingCourseName?.Trim()}_{subName?.Trim()}_{normTrainingDate}";
                var subKey = !string.IsNullOrEmpty(subName) ? $"{r.NationalId?.Trim()}_{subName?.Trim()}_{normTrainingDate}" : null;

                TrnTrainingResult? target = null;
                if (existingMapExact.TryGetValue(exactKey, out var foundExact))
                {
                    target = foundExact;
                }
                else if (subKey != null && existingMapSubject.TryGetValue(subKey, out var foundSub))
                {
                    target = foundSub;
                }

                if (target != null)
                {
                    // UPDATE existing record in-place (ใช้ record ที่ซ้ำ update record เดิมแทน ไม่ใช่การเพิ่ม)
                    if (personRegId.HasValue) target.PersonRegistrationId = personRegId.Value;
                    if (!string.IsNullOrWhiteSpace(r.OriginalLicenseNo)) target.OriginalLicenseNo = r.OriginalLicenseNo;
                    if (!string.IsNullOrWhiteSpace(r.TrainingCourseCode)) target.TrainingCourseCode = r.TrainingCourseCode;
                    if (!string.IsNullOrWhiteSpace(r.TrainingCourseName)) target.TrainingCourseName = r.TrainingCourseName;
                    if (!string.IsNullOrWhiteSpace(subName)) target.SubjectNames = subName;
                    target.TrainingDateDisplay = normTrainingDate;
                    if (!string.IsNullOrWhiteSpace(r.TrainingStatus)) target.TrainingStatus = r.TrainingStatus;
                    if (!string.IsNullOrWhiteSpace(r.DeductionPrivilege)) target.DeductionPrivilege = r.DeductionPrivilege;
                    if (!string.IsNullOrWhiteSpace(r.DeductionDocStatus)) target.DeductionDocStatus = r.DeductionDocStatus;
                    if (!string.IsNullOrWhiteSpace(r.ProgressPercent)) target.ProgressPercent = r.ProgressPercent;
                    if (!string.IsNullOrWhiteSpace(r.ScorePercent)) target.ScorePercent = r.ScorePercent;
                    if (!string.IsNullOrWhiteSpace(r.EnrollmentUrl)) target.EnrollmentUrl = r.EnrollmentUrl;
                    if (!string.IsNullOrWhiteSpace(r.VerifiedTitleTh)) target.VerifiedTitleTh = r.VerifiedTitleTh;
                    if (!string.IsNullOrWhiteSpace(r.VerifiedFirstNameTh)) target.VerifiedFirstNameTh = r.VerifiedFirstNameTh;
                    if (!string.IsNullOrWhiteSpace(r.VerifiedLastNameTh)) target.VerifiedLastNameTh = r.VerifiedLastNameTh;
                    if (!string.IsNullOrWhiteSpace(r.VerifiedLicenseNo)) target.VerifiedLicenseNo = r.VerifiedLicenseNo;
                    if (!string.IsNullOrWhiteSpace(r.VerifiedLicenseIssueDate)) target.VerifiedLicenseIssueDate = r.VerifiedLicenseIssueDate;
                    if (!string.IsNullOrWhiteSpace(r.VerifiedLicenseExpiryDate)) target.VerifiedLicenseExpiryDate = r.VerifiedLicenseExpiryDate;
                    if (!string.IsNullOrWhiteSpace(r.VerifiedApplicantType)) target.VerifiedApplicantType = r.VerifiedApplicantType;
                    if (!string.IsNullOrWhiteSpace(r.VerifiedLicenseType)) target.VerifiedLicenseType = r.VerifiedLicenseType;
                    if (!string.IsNullOrWhiteSpace(r.VerifiedInsuranceType)) target.VerifiedInsuranceType = r.VerifiedInsuranceType;
                    target.StampDate = DateTime.Now;
                    target.ImportFileName = fileName;
                    target.IsDataMismatch = r.IsDataMismatch ? "Y" : "N";

                    updatedRecordsCount++;
                }
                else
                {
                    // INSERT new record (เพิ่มเฉพาะกรณีไม่เคยมี record นี้มาก่อน)
                    var newResult = new TrnTrainingResult
                    {
                        NationId = r.NationalId,
                        PersonRegistrationId = personRegId,
                        OriginalLicenseNo = r.OriginalLicenseNo,
                        TrainingCourseCode = r.TrainingCourseCode,
                        TrainingCourseName = r.TrainingCourseName,
                        SubjectNames = subName,
                        TrainingDateDisplay = normTrainingDate,
                        TrainingStatus = r.TrainingStatus,
                        DeductionPrivilege = r.DeductionPrivilege,
                        DeductionDocStatus = r.DeductionDocStatus,
                        ProgressPercent = r.ProgressPercent,
                        ScorePercent = r.ScorePercent,
                        EnrollmentUrl = r.EnrollmentUrl,
                        VerifiedTitleTh = r.VerifiedTitleTh,
                        VerifiedFirstNameTh = r.VerifiedFirstNameTh,
                        VerifiedLastNameTh = r.VerifiedLastNameTh,
                        VerifiedLicenseNo = r.VerifiedLicenseNo,
                        VerifiedLicenseIssueDate = r.VerifiedLicenseIssueDate,
                        VerifiedLicenseExpiryDate = r.VerifiedLicenseExpiryDate,
                        VerifiedApplicantType = r.VerifiedApplicantType,
                        VerifiedLicenseType = r.VerifiedLicenseType,
                        VerifiedInsuranceType = r.VerifiedInsuranceType,
                        StampDate = DateTime.Now,
                        ImportFileName = fileName,
                        IsDataMismatch = r.IsDataMismatch ? "Y" : "N"
                    };

                    _context.TrainingResults.Add(newResult);
                    existingMapExact[exactKey] = newResult;
                    if (subKey != null) existingMapSubject[subKey] = newResult;
                    insertedRecordsCount++;
                }

                // If training status is passed, auto-stamp to 5-year previous trainings (PersonTraining5y)
                var isPassedStatus = IsTrainingPassed(r.TrainingStatus);
                if (isPassedStatus && !string.IsNullOrEmpty(r.NationalId) && persons.TryGetValue(r.NationalId, out var personEntity))
                {
                    var matchedRenewIds = MatchRenewCourseIds(r.TrainingCourseCode, subName, r.TrainingCourseName, allRenewCourses, allCurriculums);
                    foreach (var cId in matchedRenewIds)
                    {
                        if (!personEntity.Trainings.Any(t => t.CourseId == cId))
                        {
                            personEntity.Trainings.Add(new PersonTraining5y
                            {
                                NationId = personEntity.NationId,
                                CourseId = cId
                            });
                        }
                    }
                }
            }

            await _context.SaveChangesAsync();

            // Guarantee both persontraining5y and legacy register.past_training_5y are synced for all imported NationIds
            if (nationIds.Count > 0)
            {
                await SyncAllPassedStampsToPersonTraining5yAsync(_context, nationIds);
            }

            summary.UpdatedRecordsCount = updatedRecordsCount;
            summary.InsertedRecordsCount = insertedRecordsCount;

            return summary;
        }

        private List<TrainingImportRowDto> ParseExcelRows(Stream fileStream)
        {
            using (var workbook = new XLWorkbook(fileStream))
            {
                // 1. Check if the workbook contains sheet "นำส่งข้อมูลผู้ผ่านการอบรม" (official ITA Post format)
                var itaSheet = workbook.Worksheets.FirstOrDefault(w => w.Name == "นำส่งข้อมูลผู้ผ่านการอบรม");
                if (itaSheet != null)
                {
                    return ParseItaPostFormat(workbook, itaSheet);
                }

                // 2. Fall back to standard/LMS format
                return ParseLmsFormat(workbook);
            }
        }

        private List<TrainingImportRowDto> ParseItaPostFormat(XLWorkbook workbook, IXLWorksheet ws8)
        {
            var list = new List<TrainingImportRowDto>();

            // 1. Read course and subject metadata from "ข้อมูลหลักสูตรและวิชา" if present
            var subjects = new Dictionary<string, (string CourseCode, string CourseName, string SubjectName, double Hours)>(StringComparer.OrdinalIgnoreCase);
            string defaultCourseCode = "";
            string defaultCourseName = "";

            var ws4 = workbook.Worksheets.FirstOrDefault(w => w.Name == "ข้อมูลหลักสูตรและวิชา");
            if (ws4 != null)
            {
                int maxR4 = ws4.LastRowUsed()?.RowNumber() ?? 0;
                for (int r = 2; r <= maxR4; r++)
                {
                    string cCode = ws4.Cell(r, 3).GetString().Trim(); // Col C: รหัสหลักสูตร
                    string cName = ws4.Cell(r, 4).GetString().Trim(); // Col D: ชื่อหลักสูตร
                    string sCode = ws4.Cell(r, 5).GetString().Trim(); // Col E: รหัสวิชา
                    string sName = ws4.Cell(r, 6).GetString().Trim(); // Col F: ชื่อวิชา
                    string hrsStr = ws4.Cell(r, 9).GetString().Trim(); // Col I: ระยะเวลา (ชม.)
                    double.TryParse(hrsStr, out double hrs);
                    if (hrs <= 0) hrs = 3.0;

                    if (!string.IsNullOrEmpty(sCode))
                    {
                        subjects[sCode] = (cCode, cName, sName, hrs);
                        if (string.IsNullOrEmpty(defaultCourseCode) && !string.IsNullOrEmpty(cCode))
                        {
                            defaultCourseCode = cCode;
                            defaultCourseName = cName;
                        }
                    }
                }
            }

            // 2. Read batch info and training date
            string batchName = ws8.Cell(3, 10).GetString().Trim();
            if (string.IsNullOrEmpty(batchName)) batchName = ws8.Cell(3, 8).GetString().Trim();

            string trainingDate = "";
            var wsLect = workbook.Worksheets.FirstOrDefault(w => w.Name == "นำส่งข้อมูลวิทยากรให้การอบรม");
            if (wsLect != null)
            {
                int maxRL = wsLect.LastRowUsed()?.RowNumber() ?? 0;
                for (int r = 8; r <= maxRL; r++)
                {
                    string d = wsLect.Cell(r, 9).GetString().Trim(); // Col I: LECTURE_DATE
                    if (!string.IsNullOrEmpty(d) && (d.Contains("/") || d.Contains("-")))
                    {
                        trainingDate = d;
                        break;
                    }
                }
            }

            if (string.IsNullOrEmpty(trainingDate) && !string.IsNullOrEmpty(batchName))
            {
                var match = Regex.Match(batchName, @"(\d{2})(\d{2})(\d{2})$");
                if (match.Success)
                {
                    trainingDate = $"{match.Groups[1].Value}/{match.Groups[2].Value}/25{match.Groups[3].Value}";
                }
            }

            trainingDate = NormalizeToStartDate(batchName, trainingDate);

            // 3. Find subject columns in ws8 header row (Row 8)
            // Col 1=1.H.0.0.0, 2=คำสั่ง, 3=ลำดับที่, 4=เลขที่ใบอนุญาต, 5=หมายเลขบัตรประชาชน, 6=คำนำหน้า, 7=ชื่อ, 8=นามสกุล, 9=สิทธิลดหย่อน, 10=หมายเหตุ
            // Col 11.. are subject codes
            var allRenewCourses = _context.RenewCourses.ToList();
            var allCurriculums = _context.CourseCurriculums.Where(c => c.CourseType == "renew").ToList();

            var subjectCols = new Dictionary<int, (string Code, string Name, double Hours, int? RenewCourseId)>();
            int maxCol = ws8.LastColumnUsed()?.ColumnNumber() ?? 0;
            for (int c = 11; c <= maxCol; c++)
            {
                string headerVal = ws8.Cell(8, c).GetString().Trim();
                if (string.IsNullOrEmpty(headerVal)) continue;

                string subCode = headerVal;
                string subName = headerVal;
                double subHrs = 3.0;

                if (subjects.TryGetValue(headerVal, out var subMeta))
                {
                    subCode = headerVal;
                    subName = subMeta.SubjectName;
                    subHrs = subMeta.Hours;
                }
                else if (headerVal.StartsWith("รหัสวิชา"))
                {
                    continue;
                }

                var matchedRenewId = MatchRenewCourseId(subCode, subName, allRenewCourses, allCurriculums);
                subjectCols[c] = (subCode, subName, subHrs, matchedRenewId);
            }

            int totalSubjects = subjectCols.Count;

            // 4. Read Trainee rows starting from Row 10
            int maxRow = ws8.LastRowUsed()?.RowNumber() ?? 0;
            for (int row = 10; row <= maxRow; row++)
            {
                var r = ws8.Row(row);
                if (r.IsEmpty()) continue;

                string idRaw = r.Cell(5).GetString().Trim(); // Col E: AG_ID_CARD
                string nationalId = Regex.Replace(idRaw, @"\D", "");
                string licenseNo = r.Cell(4).GetString().Trim(); // Col D: AG_LICENSE

                if (string.IsNullOrEmpty(nationalId) && string.IsNullOrEmpty(licenseNo))
                    continue;

                string prefix = r.Cell(6).GetString().Trim(); // Col F: PREFIX_CODE
                string fname = r.Cell(7).GetString().Trim();  // Col G: AG_FNAME_TH
                string lname = r.Cell(8).GetString().Trim();  // Col H: AG_LNAME_TH
                string deduction = r.Cell(9).GetString().Trim().ToUpper(); // Col I: F_DEDUCTION
                if (deduction != "Y") deduction = "N";

                // Check which subjects passed
                var passedSubjects = new List<string>();
                var passedRenewCourseIds = new List<int>();
                double passedHours = 0;
                double totalHours = 0;

                foreach (var kvp in subjectCols)
                {
                    totalHours += kvp.Value.Hours;
                    var cell = r.Cell(kvp.Key);
                    string val = cell.GetString().Trim();
                    bool isPassed = false;

                    if (double.TryParse(val, out double h) && h > 0)
                    {
                        isPassed = true;
                        passedHours += h;
                    }
                    else if (val == "Y" || val == "ผ่าน" || val == "P")
                    {
                        isPassed = true;
                        passedHours += kvp.Value.Hours;
                    }

                    if (isPassed)
                    {
                        passedSubjects.Add($"{kvp.Value.Name} ({kvp.Value.Code})");
                        if (kvp.Value.RenewCourseId.HasValue)
                        {
                            passedRenewCourseIds.Add(kvp.Value.RenewCourseId.Value);
                        }
                    }
                }

                string trainingStatus;
                if (totalSubjects == 0)
                {
                    trainingStatus = "อนุมัติ";
                }
                else if (passedSubjects.Count == totalSubjects)
                {
                    trainingStatus = "ผ่าน (ครบทุกวิชา)";
                }
                else if (passedSubjects.Count > 0)
                {
                    trainingStatus = $"ผ่าน ({passedSubjects.Count}/{totalSubjects} วิชา)";
                }
                else
                {
                    trainingStatus = "ไม่ผ่าน (0 วิชา)";
                }

                string progressPct = totalHours > 0 ? $"{Math.Round(passedHours / totalHours * 100)}%" : "100%";
                string scorePct = totalSubjects > 0 ? $"{passedSubjects.Count}/{totalSubjects} วิชา" : "-";

                string courseCode = !string.IsNullOrEmpty(defaultCourseCode) ? defaultCourseCode : "ตนว4642037";
                string courseName = !string.IsNullOrEmpty(batchName) ? batchName : defaultCourseName;

                var item = new TrainingImportRowDto
                {
                    RowIndex = row,
                    NationalId = nationalId,
                    OriginalLicenseNo = licenseNo,
                    OriginalPrefix = prefix,
                    OriginalFirstName = fname,
                    OriginalLastName = lname,
                    DeductionPrivilege = deduction,
                    TrainingStatus = trainingStatus,
                    TrainingDateDisplay = trainingDate,
                    TrainingCourseCode = courseCode,
                    TrainingCourseName = courseName,
                    VerifiedTitleTh = prefix,
                    VerifiedFirstNameTh = fname,
                    VerifiedLastNameTh = lname,
                    VerifiedLicenseNo = licenseNo,
                    ProgressPercent = progressPct,
                    ScorePercent = scorePct,
                    PassedSubjectsDisplay = passedSubjects.Count > 0 ? string.Join(", ", passedSubjects) : "ไม่มีวิชาที่ผ่าน",
                    PassedSubjectCount = passedSubjects.Count,
                    TotalSubjectCount = totalSubjects,
                    PassedRenewCourseIds = passedRenewCourseIds.Distinct().ToList()
                };

                list.Add(item);
            }

            return list;
        }

        private List<TrainingImportRowDto> ParseLmsFormat(XLWorkbook workbook)
        {
            var list = new List<TrainingImportRowDto>();
            var worksheet = workbook.Worksheets.FirstOrDefault();
            if (worksheet == null) return list;

            var allRenewCourses = _context.RenewCourses.ToList();
            var allCurriculums = _context.CourseCurriculums.Where(c => c.CourseType == "renew").ToList();

            int startRow = 4;
            int maxRow = worksheet.LastRowUsed()?.RowNumber() ?? 0;

            for (int row = startRow; row <= maxRow; row++)
            {
                var r = worksheet.Row(row);
                if (r.IsEmpty()) continue;

                string licenseNo = r.Cell(5).GetString().Trim(); // Col E: AG_LICENSE
                string nationalIdRaw = r.Cell(6).GetString().Trim(); // Col F: AG_ID_CARD
                string nationalId = Regex.Replace(nationalIdRaw, @"\D", "");

                if (string.IsNullOrEmpty(nationalId) && string.IsNullOrEmpty(licenseNo))
                    continue;

                string status = r.Cell(12).GetString().Trim();
                string courseCode = r.Cell(18).GetString().Trim();
                string courseName = r.Cell(19).GetString().Trim();
                var passedIds = new List<int>();

                bool isPassedLms = status.StartsWith("อนุมัติ") || status.StartsWith("ผ่าน");
                bool isRenew4Course = !string.IsNullOrEmpty(courseCode) && 
                    (courseCode.Contains("464") || courseCode.StartsWith("ตนว4") || courseCode.StartsWith("ตว4") || courseCode.StartsWith("นว4") ||
                     (courseName != null && (courseName.Contains("นว.4") || courseName.Contains("ตว.4") || courseName.Contains("ต่อ 4"))));

                if (isRenew4Course && isPassedLms && (!string.IsNullOrEmpty(courseCode) || !string.IsNullOrEmpty(courseName)))
                {
                    var matchedId = MatchRenewCourseId(courseCode, courseName, allRenewCourses, allCurriculums);
                    if (matchedId.HasValue)
                    {
                        passedIds.Add(matchedId.Value);
                    }
                }

                var item = new TrainingImportRowDto
                {
                    RowIndex = row,
                    OriginalLicenseNo = licenseNo,
                    NationalId = nationalId,
                    OriginalPrefix = r.Cell(7).GetString().Trim(),
                    OriginalFirstName = r.Cell(8).GetString().Trim(),
                    OriginalLastName = r.Cell(9).GetString().Trim(),
                    DeductionPrivilege = r.Cell(10).GetString().Trim().ToUpper(),
                    TrainingStatus = status,
                    DeductionDocStatus = r.Cell(13).GetString().Trim(),
                    TrainingDateDisplay = NormalizeToStartDate(r.Cell(19).GetString().Trim(), r.Cell(17).GetString().Trim()),
                    TrainingCourseCode = courseCode,
                    TrainingCourseName = courseName,
                    VerifiedTitleTh = r.Cell(20).GetString().Trim(),
                    VerifiedFirstNameTh = r.Cell(21).GetString().Trim(),
                    VerifiedLastNameTh = r.Cell(22).GetString().Trim(),
                    VerifiedLicenseNo = r.Cell(23).GetString().Trim(),
                    VerifiedLicenseIssueDate = r.Cell(24).GetString().Trim(),
                    VerifiedLicenseExpiryDate = r.Cell(25).GetString().Trim(),
                    VerifiedApplicantType = r.Cell(26).GetString().Trim(),
                    VerifiedLicenseType = r.Cell(27).GetString().Trim(),
                    VerifiedInsuranceType = r.Cell(28).GetString().Trim(),
                    ProgressPercent = r.Cell(29).GetString().Trim(),
                    ScorePercent = r.Cell(30).GetString().Trim(),
                    EnrollmentUrl = r.Cell(31).GetString().Trim(),
                    PassedRenewCourseIds = passedIds,
                    PassedSubjectsDisplay = !string.IsNullOrEmpty(courseName) ? courseName : courseCode,
                    PassedSubjectCount = isPassedLms ? 1 : 0,
                    TotalSubjectCount = 1
                };

                list.Add(item);
            }

            return list;
        }

        private async Task<TrainingImportSummaryDto> EvaluateRowsAsync(List<TrainingImportRowDto> rows, string fileName)
        {
            var nationIds = rows.Where(r => !string.IsNullOrEmpty(r.NationalId)).Select(r => r.NationalId!).Distinct().ToList();
            var courseCodes = rows.Where(r => !string.IsNullOrEmpty(r.TrainingCourseCode)).Select(r => r.TrainingCourseCode!).Distinct().ToList();

            var persons = await _context.Persons
                .Include(p => p.Licenses)
                .Where(p => nationIds.Contains(p.NationId!))
                .ToDictionaryAsync(p => p.NationId!, p => p);

            var curriculums = await _context.CourseCurriculums
                .Where(c => courseCodes.Contains(c.TrainingCourseCode!) || courseCodes.Contains(c.CurriculumCode!))
                .ToListAsync();

            var summary = new TrainingImportSummaryDto
            {
                FileName = fileName,
                TotalRows = rows.Count
            };

            foreach (var r in rows)
            {
                // Status counts
                if (IsTrainingPassed(r.TrainingStatus))
                    summary.PassedCount++;
                else
                    summary.FailedCount++;

                if (r.DeductionPrivilege == "Y")
                    summary.DeductionCount++;

                // Person matching
                if (!string.IsNullOrEmpty(r.NationalId) && persons.TryGetValue(r.NationalId, out var person))
                {
                    r.IsPersonMatched = true;
                    r.SystemPersonName = $"{person.TitleTh}{person.FirstNameTh} {person.LastNameTh}".Trim();
                    r.SystemLicenseNo = person.Licenses.FirstOrDefault()?.LicenseNo;

                    // Audit check for discrepancies
                    var mismatches = new List<string>();
                    if (!string.IsNullOrEmpty(r.VerifiedFirstNameTh) && !string.Equals(r.VerifiedFirstNameTh.Trim(), person.FirstNameTh?.Trim(), StringComparison.OrdinalIgnoreCase))
                    {
                        mismatches.Add($"ชื่อไม่ตรง: ในระบบ '{person.FirstNameTh}' vs ตรวจสอบแล้ว '{r.VerifiedFirstNameTh}'");
                    }
                    if (!string.IsNullOrEmpty(r.VerifiedLastNameTh) && !string.Equals(r.VerifiedLastNameTh.Trim(), person.LastNameTh?.Trim(), StringComparison.OrdinalIgnoreCase))
                    {
                        mismatches.Add($"นามสกุลไม่ตรง: ในระบบ '{person.LastNameTh}' vs ตรวจสอบแล้ว '{r.VerifiedLastNameTh}'");
                    }
                    if (!string.IsNullOrEmpty(r.VerifiedLicenseNo) && !string.IsNullOrEmpty(r.SystemLicenseNo) && !string.Equals(r.VerifiedLicenseNo.Trim(), r.SystemLicenseNo.Trim(), StringComparison.OrdinalIgnoreCase))
                    {
                        mismatches.Add($"เลขใบอนุญาตไม่ตรง: ในระบบ '{r.SystemLicenseNo}' vs ตรวจสอบแล้ว '{r.VerifiedLicenseNo}'");
                    }

                    if (mismatches.Count > 0)
                    {
                        r.IsDataMismatch = true;
                        r.MismatchDetails = string.Join("; ", mismatches);
                        summary.MismatchedDataCount++;
                    }
                }
                else
                {
                    r.IsPersonMatched = false;
                }

                // Course matching
                var foundCurriculum = curriculums.FirstOrDefault(c => c.TrainingCourseCode == r.TrainingCourseCode || c.CurriculumCode == r.TrainingCourseCode);
                if (foundCurriculum != null)
                {
                    r.IsCourseMatched = true;
                    r.CourseTypeName = foundCurriculum.CourseType == "basic" ? "ขอรับ/ต่อ 1-3 (Basic)" : "ต่อ 4 (Renew 4)";
                }

                summary.Rows.Add(r);
            }

            summary.MatchedPersonsCount = summary.Rows.Count(r => r.IsPersonMatched);
            summary.UnmatchedPersonsCount = summary.Rows.Count(r => !r.IsPersonMatched);

            return summary;
        }

        public static string NormalizeToStartDate(string? courseOrBatchName, string? rawDate)
        {
            if (string.IsNullOrWhiteSpace(rawDate)) return rawDate ?? "";
            var d = rawDate.Trim();
            var name = (courseOrBatchName ?? "").Trim();

            // Normalize end date to start date of the LMS 7-day training window
            if ((name.Contains("LMS#A1") || name.Contains("#A1")) && d == "28/04/2569") return "22/04/2569";
            if ((name.Contains("LMS#B1") || name.Contains("#B1")) && d == "12/05/2569") return "06/05/2569";
            if ((name.Contains("LMS#C1") || name.Contains("#C1")) && d == "19/05/2569") return "13/05/2569";
            if ((name.Contains("LMS#D1") || name.Contains("#D1")) && d == "26/05/2569") return "20/05/2569";
            if ((name.Contains("LMS#E1") || name.Contains("#E1")) && d == "16/06/2569") return "10/06/2569";
            if ((name.Contains("LMS#A2") || name.Contains("#A2")) && d == "11/08/2569") return "05/08/2569";
            if ((name.Contains("LMS#B2") || name.Contains("#B2")) && d == "25/08/2569") return "19/08/2569";
            if ((name.Contains("LMS#C2") || name.Contains("#C2")) && d == "01/09/2569") return "26/08/2569";
            if ((name.Contains("LMS#D2") || name.Contains("#D2")) && d == "08/09/2569") return "02/09/2569";
            if ((name.Contains("LMS#E2") || name.Contains("#E2")) && d == "15/09/2569") return "09/09/2569";
            if ((name.Contains("LMS#A3") || name.Contains("#A3")) && d == "03/11/2569") return "28/10/2569";
            if ((name.Contains("LMS#B3") || name.Contains("#B3")) && d == "10/11/2569") return "04/11/2569";

            if (name.Contains("นว.0_LMS#1") && d == "10/03/2569") return "04/03/2569";
            if (name.Contains("นว.0_LMS#2") && d == "23/06/2569") return "17/06/2569";
            if (name.Contains("นว.0_LMS#3") && d == "22/09/2569") return "16/09/2569";

            if (name.Contains("นว.1_LMS#1") && d == "17/03/2569") return "11/03/2569";
            if (name.Contains("นว.1_LMS#2") && d == "30/06/2569") return "24/06/2569";

            if (name.Contains("นว.2_LMS#1") && d == "24/03/2569") return "18/03/2569";
            if (name.Contains("นว.2_LMS#2") && d == "07/07/2569") return "01/07/2569";

            if (name.Contains("นว.3_LMS#1") && d == "31/03/2569") return "25/03/2569";
            if (name.Contains("นว.3_LMS#2") && d == "14/07/2569") return "08/07/2569";

            return d;
        }
    }
}
