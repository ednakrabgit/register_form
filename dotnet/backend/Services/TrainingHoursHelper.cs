using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using backend.Data;
using backend.Models;

namespace backend.Services
{
    public class TrainingHoursSubjectItemDto
    {
        public int CourseId { get; set; }
        public string Name { get; set; } = string.Empty;
        public int PillarId { get; set; }
        public double Hours { get; set; } = 3.0;
        public bool IsPassed { get; set; }
        public bool IsStamped { get; set; }
        public bool IsCoreSubject { get; set; }
        public bool IsNonOic { get; set; }
        public int AttendedCount { get; set; }
        public string? LatestDate { get; set; }
    }

    public class TrainingHoursPillarDto
    {
        public int PillarId { get; set; }
        public string PillarName { get; set; } = string.Empty;
        public string Subtitle { get; set; } = string.Empty;
        public bool IsNonOic { get; set; }
        public double MinHours { get; set; }
        public bool IsMinMet { get; set; } = true;
        public double MinRemainingHours { get; set; }
        public int PassedSubjectsCount { get; set; }
        public int StampedSubjectsCount { get; set; }
        public double PassedHours { get; set; }
        public double StampedHours { get; set; }
        public int TotalAvailableSubjects { get; set; }
        public List<TrainingHoursSubjectItemDto> PassedSubjects { get; set; } = new();
        public List<TrainingHoursSubjectItemDto> MissingSubjects { get; set; } = new();
    }

    public class NonOicHistorySummaryDto
    {
        public string Title { get; set; } = "หลักสูตร Non-OIC";
        public string Note { get; set; } = "ไม่นับชั่วโมงสะสม คปภ. — เก็บประวัติการอบรมและสามารถเข้าอบรมซ้ำได้ไม่จำกัดครั้ง";
        public int TotalAttendedTimes { get; set; }
        public int DistinctCoursesCount { get; set; }
        public int TotalAvailableCourses { get; set; }
        public List<TrainingHoursSubjectItemDto> AttendedCourses { get; set; } = new();
        public List<TrainingHoursSubjectItemDto> AvailableCourses { get; set; } = new();
    }

    public class TrainingHoursSummaryDto
    {
        public string NationId { get; set; } = string.Empty;
        public bool IsRenew4 { get; set; }
        public string AgentType { get; set; } = "broker"; // "agent" | "broker"
        public string AgentTypeLabel { get; set; } = "นายหน้าประกันวินาศภัย";
        public double BaseTargetHours { get; set; } = 50.0; // 30 (agent) or 50 (broker)
        public bool HasHourDiscount { get; set; }
        public string? DiscountReason { get; set; }
        public double TargetHours { get; set; } = 50.0; // 30/50 or halved 15/25
        public double TotalHours { get; set; }
        public double StampedHours { get; set; }
        public double RemainingHours { get; set; }
        public int TotalPassedSubjects { get; set; }
        public int StampedSubjectsCount { get; set; }
        public int RemainingSubjectsNeeded { get; set; }
        public double ProgressPercent { get; set; }
        public bool IsTotalHoursMet { get; set; }
        public bool ArePillarMinimumsMet { get; set; }
        public bool IsCompleted { get; set; }
        public DateTime? TrainingCycleResetAt { get; set; }
        public string? TrainingCycleResetBy { get; set; }
        public List<TrainingHoursPillarDto> Pillars { get; set; } = new();
        public List<TrainingHoursSubjectItemDto> RecommendedMissingSubjects { get; set; } = new();
        public NonOicHistorySummaryDto NonOicSummary { get; set; } = new();
    }

    public class DuplicatePassedSubjectException : Exception
    {
        public int SubjectId { get; }
        public string SubjectName { get; }

        public DuplicatePassedSubjectException(int subjectId, string subjectName)
            : base($"วิชา \"{subjectName}\" เป็นวิชา คปภ. ที่ท่านเคยอบรมผ่านแล้วในรอบสะสม 5 ปีปัจจุบัน ไม่สามารถลงทะเบียนอบรมซ้ำได้ (หากต่ออายุบัตรไปแล้ว กรุณากดปุ่มรีเซ็ตการสะสม 5 ปีก่อน)")
        {
            SubjectId = subjectId;
            SubjectName = subjectName;
        }
    }

    public static class TrainingHoursHelper
    {
        public const double AgentTargetHours5y = 30.0;
        public const double BrokerTargetHours5y = 50.0;
        public const double TargetHours5y = BrokerTargetHours5y; // Legacy default constant
        public const double Pillar1MinHours = 9.0;
        public const double Pillar2MinHours = 0.0; // Unlimited / no minimum
        public const double Pillar3MinHours = 6.0;
        public const double DefaultHoursPerSubject = 3.0;

        private static readonly Dictionary<int, string> PillarSubtitles = new()
        {
            [1] = "ด้านเทคนิค / วิชาชีพประกันภัย (ขั้นต่ำ 9 ชม.)",
            [2] = "ด้านการพัฒนาทักษะทางวิชาชีพ (ไม่จำกัดขั้นต่ำ)",
            [3] = "ด้านกฎระเบียบและจรรยาบรรณ (ขั้นต่ำ 6 ชม.)",
            [4] = "หลักสูตร Non-OIC (ไม่นับ ชม. คปภ. / อบรมซ้ำได้)"
        };

        public static bool IsNonOicPillar(int? pillarId, string? pillarName = null)
        {
            if (pillarId == 4) return true;
            if (!string.IsNullOrWhiteSpace(pillarName))
            {
                var compact = pillarName.Replace("-", "").Replace(" ", "").ToLowerInvariant();
                if (compact.Contains("nonoic")) return true;
            }
            return false;
        }

        public static double GetPillarMinHours(int pillarId, bool isNonOic = false)
        {
            if (isNonOic || pillarId == 4) return 0.0;
            return pillarId switch
            {
                1 => Pillar1MinHours,
                2 => Pillar2MinHours,
                3 => Pillar3MinHours,
                _ => 0.0
            };
        }

        public static bool HasDeductionPrivilege(string? rawDeductionPrivilege)
        {
            if (string.IsNullOrWhiteSpace(rawDeductionPrivilege)) return false;
            var s = rawDeductionPrivilege.Trim().ToLowerInvariant();
            if (s is "none" or "no" or "false" or "n" or "0" or "-" or "ไม่มี" or "ไม่ใช่") return false;
            return true;
        }

        private static bool IsRenew4Stamp(TrnTrainingResult tr)
        {
            var code = (tr.TrainingCourseCode ?? string.Empty).Trim();
            var name = (tr.TrainingCourseName ?? string.Empty).Trim();
            if (System.Text.RegularExpressions.Regex.IsMatch(code, @"^(ตว|นว|ตนว)[0-3]", System.Text.RegularExpressions.RegexOptions.IgnoreCase) ||
                System.Text.RegularExpressions.Regex.IsMatch(code, @"^[AB][0-3]", System.Text.RegularExpressions.RegexOptions.IgnoreCase))
            {
                return false;
            }
            if (code.Contains("464", StringComparison.OrdinalIgnoreCase) ||
                code.StartsWith("ตนว4", StringComparison.OrdinalIgnoreCase) ||
                code.StartsWith("ตว4", StringComparison.OrdinalIgnoreCase) ||
                code.StartsWith("นว4", StringComparison.OrdinalIgnoreCase) ||
                code.StartsWith("A4", StringComparison.OrdinalIgnoreCase) ||
                code.StartsWith("B4", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
            if (name.Contains("ตนว.4", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("นว.4", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("ตว.4", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("ต่ออายุครั้งที่ 4", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("4 เป็นต้นไป", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
            return false;
        }

        private static string ResolveAgentType(
            Person? person,
            IReadOnlyList<TrnTrainingResult> allResults,
            Register? latestReg)
        {
            // 1. Registered CourseId (1-4 & 9 = agent, 5-8 & 10-11 = broker)
            var courseIds = person?.Courses?.Where(c => c.CourseId.HasValue).Select(c => c.CourseId!.Value).ToList() ?? new List<int>();
            if (courseIds.Any(id => id == 9 || (id >= 1 && id <= 4))) return "agent";
            if (courseIds.Any(id => id == 10 || id == 11 || (id >= 5 && id <= 8))) return "broker";

            // 2. PersonLicense.CourseType
            var licType = person?.Licenses?.OrderByDescending(l => l.Id).FirstOrDefault()?.CourseType?.Trim();
            if (!string.IsNullOrEmpty(licType))
            {
                if (licType.Contains("ตัวแทน") || licType.Equals("agent", StringComparison.OrdinalIgnoreCase)) return "agent";
                if (licType.Contains("นายหน้า") || licType.Equals("broker", StringComparison.OrdinalIgnoreCase)) return "broker";
            }

            // 3. Stamped VerifiedApplicantType / VerifiedLicenseType
            var stampType = allResults
                .Select(r => $"{r.VerifiedApplicantType} {r.VerifiedLicenseType} {r.TrainingCourseCode}")
                .FirstOrDefault(s => !string.IsNullOrWhiteSpace(s));
            if (!string.IsNullOrWhiteSpace(stampType))
            {
                if (stampType.Contains("ตัวแทน") && !stampType.Contains("นายหน้า")) return "agent";
                if (stampType.Contains("นายหน้า")) return "broker";
            }

            // 4. Register fallback
            if (latestReg?.CourseType == "9") return "agent";
            if (latestReg?.CourseType == "10") return "broker";

            return "broker";
        }

        /// <summary>
        /// Returns active passed OIC course IDs (Pillars 1-3, excluding Non-OIC Pillar 4) in the current 5-year cycle.
        /// Respects Person.TrainingCycleResetAt so courses stamped prior to the latest reset do not count or block re-enrollment.
        /// </summary>
        public static async Task<HashSet<int>> GetActivePassedOicSubjectIdsAsync(
            AppDbContext context,
            string cleanNationId,
            IEnumerable<int>? additional5yIds = null)
        {
            var result = new HashSet<int>();
            if (string.IsNullOrWhiteSpace(cleanNationId)) return result;

            var person = await context.Persons.AsNoTracking()
                .FirstOrDefaultAsync(p => p.NationId == cleanNationId);
            var resetAt = person?.TrainingCycleResetAt;

            var pillars = await context.RenewPillars.AsNoTracking().ToListAsync();
            var nonOicPillarIds = pillars
                .Where(p => IsNonOicPillar(p.Id, p.Name))
                .Select(p => p.Id)
                .ToHashSet();
            nonOicPillarIds.Add(4);

            var renewCourses = await context.RenewCourses.AsNoTracking().ToListAsync();
            var nonOicCourseIds = renewCourses
                .Where(c => nonOicPillarIds.Contains(c.DefaultPillarId ?? 0))
                .Select(c => c.Id)
                .ToHashSet();

            var curriculums = await context.CourseCurriculums.AsNoTracking().ToListAsync();

            var stored5yIds = await context.PersonTrainings5y
                .AsNoTracking()
                .Where(t => t.NationId == cleanNationId && t.CourseId.HasValue)
                .Select(t => t.CourseId!.Value)
                .ToListAsync();

            foreach (var cid in stored5yIds)
            {
                if (!nonOicCourseIds.Contains(cid)) result.Add(cid);
            }

            if (additional5yIds != null)
            {
                foreach (var cid in additional5yIds)
                {
                    if (!nonOicCourseIds.Contains(cid)) result.Add(cid);
                }
            }

            var trainingResults = await context.TrainingResults
                .AsNoTracking()
                .Where(t => t.NationId == cleanNationId)
                .ToListAsync();

            foreach (var tr in trainingResults)
            {
                if (!TrainingImportService.IsTrainingPassed(tr.TrainingStatus)) continue;
                if (resetAt.HasValue && tr.StampDate <= resetAt.Value) continue;

                var matched = TrainingImportService.MatchRenewCourseIds(
                    tr.TrainingCourseCode,
                    tr.SubjectNames,
                    tr.TrainingCourseName,
                    renewCourses,
                    curriculums);

                foreach (var cid in matched)
                {
                    if (!nonOicCourseIds.Contains(cid)) result.Add(cid);
                }
            }

            return result;
        }

        /// <summary>
        /// Computes 5-year accumulated OIC training hours (Pillars 1-3, with agent 30h / broker 50h and 50% discount support,
        /// minimum pillar requirements P1 >= 9h, P3 >= 6h), separates Pillar 4 as unlimited Non-OIC history, and enforces reset cutoff.
        /// </summary>
        public static async Task<TrainingHoursSummaryDto> BuildSummaryAsync(AppDbContext context, string nationId)
        {
            var cleanId = (nationId ?? string.Empty).Replace("-", "").Trim();
            if (string.IsNullOrEmpty(cleanId))
            {
                return new TrainingHoursSummaryDto { NationId = cleanId };
            }

            var person = await context.Persons
                .AsNoTracking()
                .Include(p => p.Registrations)
                .Include(p => p.Licenses)
                .Include(p => p.Courses)
                .FirstOrDefaultAsync(p => p.NationId == cleanId);

            var latestReg = await context.Registers
                .AsNoTracking()
                .Where(r => r.NationalId == cleanId)
                .OrderByDescending(r => r.Id)
                .FirstOrDefaultAsync();

            var pillars = await context.RenewPillars
                .AsNoTracking()
                .OrderBy(p => p.DisplayOrder)
                .ThenBy(p => p.Id)
                .ToListAsync();

            var renewCourses = await context.RenewCourses
                .AsNoTracking()
                .OrderBy(c => c.DisplayOrder)
                .ThenBy(c => c.Id)
                .ToListAsync();

            var curriculums = await context.CourseCurriculums
                .AsNoTracking()
                .ToListAsync();

            var renewCurriculums = curriculums
                .Where(c => string.Equals(c.CourseType, "renew", StringComparison.OrdinalIgnoreCase))
                .ToList();

            var subDetails = await context.CourseSubDetails
                .AsNoTracking()
                .ToListAsync();

            var subHoursByCurId = subDetails
                .GroupBy(s => s.CurriculumId)
                .ToDictionary(g => g.Key, g => g.Sum(x => (double)(x.Hours ?? 0)));

            var hoursByCourseId = new Dictionary<int, double>();
            foreach (var cur in renewCurriculums)
            {
                if (subHoursByCurId.TryGetValue(cur.Id, out var hrs) && hrs > 0)
                {
                    if (!hoursByCourseId.TryGetValue(cur.CourseId, out var existing) || hrs > existing)
                    {
                        hoursByCourseId[cur.CourseId] = hrs;
                    }
                }
            }

            var trainingResults = await context.TrainingResults
                .AsNoTracking()
                .Where(t => t.NationId == cleanId)
                .OrderByDescending(t => t.StampDate)
                .ToListAsync();

            // Determine Renew 4+ status
            bool hasRenew4Course = person?.Courses?.Any(c => c.CourseId == 9 || c.CourseId == 10 || c.RenewOtherId.HasValue) == true;
            bool hasExplicitNonRenew4 = person?.Courses != null
                && person.Courses.Any(c => c.CourseId.HasValue)
                && !hasRenew4Course;
            bool hasRenew4Register = latestReg?.CourseType == "9" || latestReg?.CourseType == "10";
            bool hasRenew4Stamp = !hasExplicitNonRenew4 && trainingResults.Any(IsRenew4Stamp);
            bool isRenew4 = hasRenew4Course || hasRenew4Register || hasRenew4Stamp;

            // Determine Agent (30h) vs Broker (50h) + 50% Hour Discount
            string agentType = ResolveAgentType(person, trainingResults, latestReg);
            string agentTypeLabel = agentType == "agent" ? "ตัวแทนประกันวินาศภัย" : "นายหน้าประกันวินาศภัย";
            double baseTargetHours = agentType == "agent" ? AgentTargetHours5y : BrokerTargetHours5y;

            var latestPersonReg = person?.Registrations?.OrderByDescending(r => r.Id).FirstOrDefault();
            bool hasDiscount = HasDeductionPrivilege(latestPersonReg?.DeductionPrivilege)
                || HasDeductionPrivilege(latestReg?.DeductionPrivilege)
                || trainingResults.Any(r =>
                    string.Equals(r.DeductionPrivilege?.Trim(), "Y", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(r.DeductionPrivilege?.Trim(), "true", StringComparison.OrdinalIgnoreCase));
            string? discountReason = null;
            if (hasDiscount)
            {
                discountReason = !string.IsNullOrWhiteSpace(latestPersonReg?.MasterDegreeStatus)
                    ? $"ได้รับสิทธิลดหย่อนชั่วโมงอบรม 50% ({latestPersonReg.MasterDegreeStatus})"
                    : "ได้รับสิทธิลดหย่อนชั่วโมงอบรม 50% (วุฒิการศึกษา/คุณวุฒิตามเกณฑ์ คปภ.)";
            }

            double targetHours = hasDiscount ? Math.Round(baseTargetHours / 2.0, 1) : baseTargetHours;
            DateTime? resetAt = person?.TrainingCycleResetAt;

            // Recorded 5y subjects in current cycle (OIC reset deletes OIC rows; Non-OIC kept)
            var recorded5yIds = (await context.PersonTrainings5y
                .AsNoTracking()
                .Where(t => t.NationId == cleanId && t.CourseId != null)
                .Select(t => t.CourseId!.Value)
                .Distinct()
                .ToListAsync())
                .ToHashSet();

            // Active cycle stamped course IDs (after resetAt) AND all-time Non-OIC stamp occurrences
            var stampedCurrentCycleIds = new HashSet<int>();
            var allTimeNonOicOccurrences = new Dictionary<int, List<string>>();

            foreach (var tr in trainingResults)
            {
                if (!TrainingImportService.IsTrainingPassed(tr.TrainingStatus)) continue;
                var matched = TrainingImportService.MatchRenewCourseIds(
                    tr.TrainingCourseCode,
                    tr.SubjectNames,
                    tr.TrainingCourseName,
                    renewCourses,
                    curriculums);

                bool isInCurrentCycle = !resetAt.HasValue || tr.StampDate > resetAt.Value;
                foreach (var cid in matched)
                {
                    if (isInCurrentCycle)
                    {
                        stampedCurrentCycleIds.Add(cid);
                    }
                    if (!allTimeNonOicOccurrences.TryGetValue(cid, out var list))
                    {
                        list = new List<string>();
                        allTimeNonOicOccurrences[cid] = list;
                    }
                    var dtLabel = !string.IsNullOrWhiteSpace(tr.TrainingDateDisplay)
                        ? tr.TrainingDateDisplay!
                        : tr.StampDate.ToString("yyyy-MM-dd");
                    list.Add(dtLabel);
                }
            }

            var allPassedCurrentCycleIds = new HashSet<int>(recorded5yIds);
            foreach (var cid in stampedCurrentCycleIds) allPassedCurrentCycleIds.Add(cid);

            if (pillars.Count == 0)
            {
                for (int pid = 1; pid <= 4; pid++)
                {
                    pillars.Add(new MstRenewPillar
                    {
                        Id = pid,
                        Name = pid == 4 ? "Non-OIC" : $"Pillar {pid}",
                        DisplayOrder = pid
                    });
                }
            }

            var pillarDtos = new List<TrainingHoursPillarDto>();
            var nonOicAttendedCourses = new List<TrainingHoursSubjectItemDto>();
            var nonOicAvailableCourses = new List<TrainingHoursSubjectItemDto>();
            int nonOicTotalTimes = 0;

            double totalOicHours = 0;
            double stampedOicHours = 0;
            int totalPassedOicSubjects = 0;
            int totalStampedOicSubjects = 0;
            var allMissingOic = new List<TrainingHoursSubjectItemDto>();

            foreach (var pillar in pillars)
            {
                bool isNonOic = IsNonOicPillar(pillar.Id, pillar.Name);
                var coursesInPillar = renewCourses
                    .Where(c => (c.DefaultPillarId ?? 4) == pillar.Id)
                    .ToList();

                if (isNonOic)
                {
                    foreach (var c in coursesInPillar)
                    {
                        allTimeNonOicOccurrences.TryGetValue(c.Id, out var stampDates);
                        int stampCount = stampDates?.Count ?? 0;
                        int manualCount = recorded5yIds.Contains(c.Id) && stampCount == 0 ? 1 : 0;
                        int attendedCount = stampCount + manualCount;
                        bool isActive = !string.Equals(c.Status, "inactive", StringComparison.OrdinalIgnoreCase);

                        var itemDto = new TrainingHoursSubjectItemDto
                        {
                            CourseId = c.Id,
                            Name = c.Name ?? $"หลักสูตร Non-OIC #{c.Id}",
                            PillarId = pillar.Id,
                            Hours = 0, // Non-OIC never counts toward OIC hours
                            IsPassed = attendedCount > 0,
                            IsStamped = stampCount > 0,
                            IsCoreSubject = false,
                            IsNonOic = true,
                            AttendedCount = attendedCount,
                            LatestDate = stampDates?.FirstOrDefault()
                        };

                        if (attendedCount > 0)
                        {
                            nonOicTotalTimes += attendedCount;
                            nonOicAttendedCourses.Add(itemDto);
                        }
                        if (isActive)
                        {
                            nonOicAvailableCourses.Add(itemDto);
                        }
                    }
                    continue; // Do NOT include Non-OIC inside OIC Pillars (1-3)
                }

                var passedList = new List<TrainingHoursSubjectItemDto>();
                var missingList = new List<TrainingHoursSubjectItemDto>();
                double pPassedHrs = 0;
                double pStampedHrs = 0;
                int pStampedCnt = 0;

                foreach (var c in coursesInPillar)
                {
                    var hrs = hoursByCourseId.TryGetValue(c.Id, out var h) && h > 0 ? h : DefaultHoursPerSubject;
                    bool isPassed = allPassedCurrentCycleIds.Contains(c.Id);
                    bool isStamped = stampedCurrentCycleIds.Contains(c.Id);
                    bool isCore = c.Id >= 1 && c.Id <= 17;

                    var dto = new TrainingHoursSubjectItemDto
                    {
                        CourseId = c.Id,
                        Name = c.Name ?? $"วิชา #{c.Id}",
                        PillarId = pillar.Id,
                        Hours = hrs,
                        IsPassed = isPassed,
                        IsStamped = isStamped,
                        IsCoreSubject = isCore,
                        IsNonOic = false,
                        AttendedCount = isPassed ? 1 : 0
                    };

                    if (isPassed)
                    {
                        passedList.Add(dto);
                        pPassedHrs += hrs;
                        if (isStamped)
                        {
                            pStampedHrs += hrs;
                            pStampedCnt++;
                        }
                    }
                    else if (!string.Equals(c.Status, "inactive", StringComparison.OrdinalIgnoreCase))
                    {
                        missingList.Add(dto);
                        allMissingOic.Add(dto);
                    }
                }

                totalOicHours += pPassedHrs;
                stampedOicHours += pStampedHrs;
                totalPassedOicSubjects += passedList.Count;
                totalStampedOicSubjects += pStampedCnt;

                double minHrs = GetPillarMinHours(pillar.Id, false);
                bool isMinMet = pPassedHrs >= minHrs;
                double minRemaining = Math.Max(0, Math.Round(minHrs - pPassedHrs, 1));

                pillarDtos.Add(new TrainingHoursPillarDto
                {
                    PillarId = pillar.Id,
                    PillarName = pillar.Name ?? $"Pillar {pillar.Id}",
                    Subtitle = PillarSubtitles.TryGetValue(pillar.Id, out var sub) ? sub : "",
                    IsNonOic = false,
                    MinHours = minHrs,
                    IsMinMet = isMinMet,
                    MinRemainingHours = minRemaining,
                    PassedSubjectsCount = passedList.Count,
                    StampedSubjectsCount = pStampedCnt,
                    PassedHours = Math.Round(pPassedHrs, 1),
                    StampedHours = Math.Round(pStampedHrs, 1),
                    TotalAvailableSubjects = coursesInPillar.Count,
                    PassedSubjects = passedList.OrderByDescending(x => x.IsStamped).ThenBy(x => x.CourseId).ToList(),
                    MissingSubjects = missingList.OrderByDescending(x => x.IsCoreSubject).ThenBy(x => x.CourseId).ToList()
                });
            }

            double roundedTotal = Math.Round(totalOicHours, 1);
            double remainingHours = Math.Max(0, Math.Round(targetHours - roundedTotal, 1));
            double totalShortfallIncludingMins = Math.Max(
                remainingHours,
                pillarDtos.Sum(p => p.MinRemainingHours));
            int remainingSubjectsNeeded = totalShortfallIncludingMins <= 0
                ? 0
                : (int)Math.Ceiling(totalShortfallIncludingMins / DefaultHoursPerSubject);
            double progressPercent = targetHours > 0
                ? Math.Min(100.0, Math.Round((roundedTotal / targetHours) * 100.0, 1))
                : 100.0;

            bool isTotalHoursMet = roundedTotal >= targetHours;
            bool arePillarMinsMet = pillarDtos.All(p => p.IsMinMet);
            bool isCompleted = isTotalHoursMet && arePillarMinsMet;

            var recommendedMissing = allMissingOic
                .OrderByDescending(x =>
                {
                    var pDto = pillarDtos.FirstOrDefault(p => p.PillarId == x.PillarId);
                    return pDto != null && !pDto.IsMinMet ? 1 : 0;
                })
                .ThenByDescending(x => x.IsCoreSubject)
                .ThenBy(x => x.PillarId)
                .ThenBy(x => x.CourseId)
                .ToList();

            return new TrainingHoursSummaryDto
            {
                NationId = cleanId,
                IsRenew4 = isRenew4,
                AgentType = agentType,
                AgentTypeLabel = agentTypeLabel,
                BaseTargetHours = baseTargetHours,
                HasHourDiscount = hasDiscount,
                DiscountReason = discountReason,
                TargetHours = targetHours,
                TotalHours = roundedTotal,
                StampedHours = Math.Round(stampedOicHours, 1),
                RemainingHours = remainingHours,
                TotalPassedSubjects = totalPassedOicSubjects,
                StampedSubjectsCount = totalStampedOicSubjects,
                RemainingSubjectsNeeded = remainingSubjectsNeeded,
                ProgressPercent = progressPercent,
                IsTotalHoursMet = isTotalHoursMet,
                ArePillarMinimumsMet = arePillarMinsMet,
                IsCompleted = isCompleted,
                TrainingCycleResetAt = resetAt,
                TrainingCycleResetBy = person?.TrainingCycleResetBy,
                Pillars = pillarDtos,
                RecommendedMissingSubjects = recommendedMissing,
                NonOicSummary = new NonOicHistorySummaryDto
                {
                    TotalAttendedTimes = nonOicTotalTimes,
                    DistinctCoursesCount = nonOicAttendedCourses.Count,
                    TotalAvailableCourses = nonOicAvailableCourses.Count,
                    AttendedCourses = nonOicAttendedCourses.OrderByDescending(x => x.AttendedCount).ThenBy(x => x.CourseId).ToList(),
                    AvailableCourses = nonOicAvailableCourses.OrderBy(x => x.CourseId).ToList()
                }
            };
        }
    }
}
