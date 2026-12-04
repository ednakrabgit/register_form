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
    }

    public class TrainingHoursPillarDto
    {
        public int PillarId { get; set; }
        public string PillarName { get; set; } = string.Empty;
        public string Subtitle { get; set; } = string.Empty;
        public int PassedSubjectsCount { get; set; }
        public int StampedSubjectsCount { get; set; }
        public double PassedHours { get; set; }
        public double StampedHours { get; set; }
        public int TotalAvailableSubjects { get; set; }
        public List<TrainingHoursSubjectItemDto> PassedSubjects { get; set; } = new();
        public List<TrainingHoursSubjectItemDto> MissingSubjects { get; set; } = new();
    }

    public class TrainingHoursSummaryDto
    {
        public string NationId { get; set; } = string.Empty;
        public double TargetHours { get; set; } = 50.0;
        public double TotalHours { get; set; }
        public double StampedHours { get; set; }
        public double RemainingHours { get; set; }
        public int TotalPassedSubjects { get; set; }
        public int StampedSubjectsCount { get; set; }
        public int RemainingSubjectsNeeded { get; set; }
        public double ProgressPercent { get; set; }
        public bool IsCompleted { get; set; }
        public List<TrainingHoursPillarDto> Pillars { get; set; } = new();
        public List<TrainingHoursSubjectItemDto> RecommendedMissingSubjects { get; set; } = new();
    }

    public static class TrainingHoursHelper
    {
        public const double TargetHours5y = 50.0;
        public const double DefaultHoursPerSubject = 3.0;

        private static readonly Dictionary<int, string> PillarSubtitles = new()
        {
            [1] = "ความรู้ด้านผลิตภัณฑ์และการรับประกันภัย",
            [2] = "การตลาดและการบริหารจัดการ",
            [3] = "กฎหมายและจรรยาบรรณ",
            [4] = "หัวข้อพิเศษ / วิชาเพิ่มเติม"
        };

        /// <summary>
        /// Computes 5-year accumulated training hours (out of 50 hours) broken down by the 4 OIC Pillars,
        /// combining passed stamped training results (trn_training_result) and recorded 5y history (persontraining5y).
        /// </summary>
        public static async Task<TrainingHoursSummaryDto> BuildSummaryAsync(AppDbContext context, string nationId)
        {
            var cleanId = (nationId ?? string.Empty).Replace("-", "").Trim();
            if (string.IsNullOrEmpty(cleanId))
            {
                return new TrainingHoursSummaryDto { NationId = cleanId };
            }

            // Load reference metadata (small tables, AsNoTracking)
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

            // Build hours per MstRenewCourse.Id (defaults to 3.0 hours)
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

            // Load person's 5y recorded courses and stamped training results
            var recorded5yIds = (await context.PersonTrainings5y
                .AsNoTracking()
                .Where(t => t.NationId == cleanId && t.CourseId != null)
                .Select(t => t.CourseId!.Value)
                .Distinct()
                .ToListAsync())
                .ToHashSet();

            var trainingResults = await context.TrainingResults
                .AsNoTracking()
                .Where(t => t.NationId == cleanId)
                .ToListAsync();

            var stampedCourseIds = new HashSet<int>();
            foreach (var tr in trainingResults)
            {
                if (!TrainingImportService.IsTrainingPassed(tr.TrainingStatus)) continue;
                var matched = TrainingImportService.MatchRenewCourseIds(
                    tr.TrainingCourseCode,
                    tr.SubjectNames,
                    tr.TrainingCourseName,
                    renewCourses,
                    curriculums);
                foreach (var cid in matched) stampedCourseIds.Add(cid);
            }

            var allPassedIds = new HashSet<int>(recorded5yIds);
            foreach (var cid in stampedCourseIds) allPassedIds.Add(cid);

            // Ensure all 4 pillars exist
            if (pillars.Count == 0)
            {
                for (int pid = 1; pid <= 4; pid++)
                {
                    pillars.Add(new MstRenewPillar { Id = pid, Name = $"Pillar {pid}", DisplayOrder = pid });
                }
            }

            var pillarDtos = new List<TrainingHoursPillarDto>();
            double totalHours = 0;
            double stampedHours = 0;
            int totalPassedSubjects = 0;
            int totalStampedSubjects = 0;
            var allMissing = new List<TrainingHoursSubjectItemDto>();

            foreach (var pillar in pillars)
            {
                var coursesInPillar = renewCourses
                    .Where(c => (c.DefaultPillarId ?? 4) == pillar.Id)
                    .ToList();

                var passedList = new List<TrainingHoursSubjectItemDto>();
                var missingList = new List<TrainingHoursSubjectItemDto>();
                double pPassedHrs = 0;
                double pStampedHrs = 0;
                int pStampedCnt = 0;

                foreach (var c in coursesInPillar)
                {
                    var hrs = hoursByCourseId.TryGetValue(c.Id, out var h) && h > 0 ? h : DefaultHoursPerSubject;
                    bool isPassed = allPassedIds.Contains(c.Id);
                    bool isStamped = stampedCourseIds.Contains(c.Id);
                    bool isCore = c.Id >= 1 && c.Id <= 17;

                    var dto = new TrainingHoursSubjectItemDto
                    {
                        CourseId = c.Id,
                        Name = c.Name ?? $"วิชา #{c.Id}",
                        PillarId = pillar.Id,
                        Hours = hrs,
                        IsPassed = isPassed,
                        IsStamped = isStamped,
                        IsCoreSubject = isCore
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
                        allMissing.Add(dto);
                    }
                }

                totalHours += pPassedHrs;
                stampedHours += pStampedHrs;
                totalPassedSubjects += passedList.Count;
                totalStampedSubjects += pStampedCnt;

                pillarDtos.Add(new TrainingHoursPillarDto
                {
                    PillarId = pillar.Id,
                    PillarName = pillar.Name ?? $"Pillar {pillar.Id}",
                    Subtitle = PillarSubtitles.TryGetValue(pillar.Id, out var sub) ? sub : "",
                    PassedSubjectsCount = passedList.Count,
                    StampedSubjectsCount = pStampedCnt,
                    PassedHours = Math.Round(pPassedHrs, 1),
                    StampedHours = Math.Round(pStampedHrs, 1),
                    TotalAvailableSubjects = coursesInPillar.Count,
                    PassedSubjects = passedList.OrderByDescending(x => x.IsStamped).ThenBy(x => x.CourseId).ToList(),
                    MissingSubjects = missingList.OrderByDescending(x => x.IsCoreSubject).ThenBy(x => x.CourseId).ToList()
                });
            }

            double remainingHours = Math.Max(0, Math.Round(TargetHours5y - totalHours, 1));
            int remainingSubjectsNeeded = remainingHours <= 0
                ? 0
                : (int)Math.Ceiling(remainingHours / DefaultHoursPerSubject);
            double progressPercent = Math.Min(100.0, Math.Round((totalHours / TargetHours5y) * 100.0, 1));

            var recommendedMissing = allMissing
                .OrderByDescending(x => x.IsCoreSubject)
                .ThenBy(x => x.PillarId)
                .ThenBy(x => x.CourseId)
                .ToList();

            return new TrainingHoursSummaryDto
            {
                NationId = cleanId,
                TargetHours = TargetHours5y,
                TotalHours = Math.Round(totalHours, 1),
                StampedHours = Math.Round(stampedHours, 1),
                RemainingHours = remainingHours,
                TotalPassedSubjects = totalPassedSubjects,
                StampedSubjectsCount = totalStampedSubjects,
                RemainingSubjectsNeeded = remainingSubjectsNeeded,
                ProgressPercent = progressPercent,
                IsCompleted = totalHours >= TargetHours5y,
                Pillars = pillarDtos,
                RecommendedMissingSubjects = recommendedMissing
            };
        }
    }
}
