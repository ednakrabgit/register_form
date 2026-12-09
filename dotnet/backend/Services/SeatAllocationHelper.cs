using System;
using System.Collections.Generic;
using System.Data;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using backend.Data;
using backend.Models;

namespace backend.Services
{
    public class SeatStatsDto
    {
        public int MaxSeats { get; set; } // 0 = unlimited
        public bool WaitlistEnabled { get; set; }
        public int EnrolledCount { get; set; }
        public int WaitlistCount { get; set; }
        public int? RemainingSeats { get; set; }
        public bool IsFull { get; set; }
        public string SeatStatusLabel { get; set; } = "ไม่จำกัดที่นั่ง";
    }

    public class SeatAllocationResultDto
    {
        public string ItemType { get; set; } = "basic"; // "basic" | "renew4"
        public int ItemId { get; set; }
        public string ItemName { get; set; } = "";
        public int MaxSeats { get; set; }
        public string SeatStatus { get; set; } = "confirmed"; // "confirmed" | "waitlist"
        public int? WaitlistPosition { get; set; }
    }

    public class SeatCapacityExceededException : Exception
    {
        public int ItemId { get; }
        public string ItemName { get; }
        public int MaxSeats { get; }
        public int EnrolledCount { get; }

        public SeatCapacityExceededException(int itemId, string itemName, int maxSeats, int enrolledCount)
            : base($"ขออภัย รอบ/วิชา \"{itemName}\" เต็มแล้ว ({enrolledCount}/{maxSeats} ที่นั่ง) และไม่ได้เปิดรับรายชื่อสำรอง กรุณาเลือกรอบอื่น")
        {
            ItemId = itemId;
            ItemName = itemName;
            MaxSeats = maxSeats;
            EnrolledCount = enrolledCount;
        }
    }

    /// <summary>
    /// Computes real-time seat availability and performs concurrency-safe atomic seat check &amp; reservation.
    /// </summary>
    public static class SeatAllocationHelper
    {
        /// <summary>
        /// In-process serialization lock paired with DB transactions to guarantee zero overbooking under concurrent submissions.
        /// </summary>
        public static readonly SemaphoreSlim SeatReservationLock = new(1, 1);

        public static SeatStatsDto BuildStats(int maxSeats, bool waitlistEnabled, int enrolledCount, int waitlistCount)
        {
            if (maxSeats <= 0)
            {
                return new SeatStatsDto
                {
                    MaxSeats = 0,
                    WaitlistEnabled = waitlistEnabled,
                    EnrolledCount = enrolledCount,
                    WaitlistCount = waitlistCount,
                    RemainingSeats = null,
                    IsFull = false,
                    SeatStatusLabel = "ไม่จำกัดที่นั่ง"
                };
            }

            int remaining = Math.Max(0, maxSeats - enrolledCount);
            bool isFull = enrolledCount >= maxSeats;
            string label = isFull
                ? (waitlistEnabled
                    ? $"เต็มแล้ว ({maxSeats}/{maxSeats}) — เปิดรับสำรอง (คิวถัดไป #{waitlistCount + 1})"
                    : $"เต็มแล้ว ({maxSeats}/{maxSeats} ที่นั่ง)")
                : $"ว่าง {remaining} / {maxSeats} ที่นั่ง";

            return new SeatStatsDto
            {
                MaxSeats = maxSeats,
                WaitlistEnabled = waitlistEnabled,
                EnrolledCount = enrolledCount,
                WaitlistCount = waitlistCount,
                RemainingSeats = remaining,
                IsFull = isFull,
                SeatStatusLabel = label
            };
        }

        private static bool IsWaitlistStatus(string? seatStatus)
            => string.Equals(seatStatus?.Trim(), "waitlist", StringComparison.OrdinalIgnoreCase);

        private static readonly Dictionary<string, int> ThaiMonthNameToNumber = new(StringComparer.OrdinalIgnoreCase)
        {
            ["มกราคม"] = 1, ["ม.ค."] = 1,
            ["กุมภาพันธ์"] = 2, ["ก.พ."] = 2,
            ["มีนาคม"] = 3, ["มี.ค."] = 3,
            ["เมษายน"] = 4, ["เม.ย."] = 4,
            ["พฤษภาคม"] = 5, ["พ.ค."] = 5,
            ["มิถุนายน"] = 6, ["มิ.ย."] = 6,
            ["กรกฎาคม"] = 7, ["ก.ค."] = 7,
            ["สิงหาคม"] = 8, ["ส.ค."] = 8,
            ["กันยายน"] = 9, ["ก.ย."] = 9,
            ["ตุลาคม"] = 10, ["ต.ค."] = 10,
            ["พฤศจิกายน"] = 11, ["พ.ย."] = 11,
            ["ธันวาคม"] = 12, ["ธ.ค."] = 12
        };

        /// <summary>
        /// Parses TrainingDateDisplay (dd/MM/yyyy in B.E./C.E., yyyy-MM-dd, or Thai month text like "6 ตุลาคม 2569") to C.E. Date.
        /// </summary>
        public static bool TryParseTrainingDate(string? dateDisplay, out DateTime parsedDate)
        {
            parsedDate = default;
            if (string.IsNullOrWhiteSpace(dateDisplay)) return false;

            var s = dateDisplay.Trim();
            var slashParts = s.Split('/');
            if (slashParts.Length == 3
                && int.TryParse(slashParts[0].Trim(), out int d1)
                && int.TryParse(slashParts[1].Trim(), out int m1)
                && int.TryParse(slashParts[2].Trim(), out int y1))
            {
                if (y1 > 2400) y1 -= 543;
                try { parsedDate = new DateTime(y1, m1, d1); return true; } catch { return false; }
            }

            if (s.Length >= 10 && s[4] == '-' && s[7] == '-'
                && DateTime.TryParseExact(s.Substring(0, 10), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var isoDt))
            {
                int y = isoDt.Year > 2400 ? isoDt.Year - 543 : isoDt.Year;
                try { parsedDate = new DateTime(y, isoDt.Month, isoDt.Day); return true; } catch { return false; }
            }

            var wsParts = s.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (wsParts.Length == 3
                && int.TryParse(wsParts[0], out int td)
                && ThaiMonthNameToNumber.TryGetValue(wsParts[1], out int tm)
                && int.TryParse(wsParts[2], out int ty))
            {
                if (ty > 2400) ty -= 543;
                try { parsedDate = new DateTime(ty, tm, td); return true; } catch { return false; }
            }

            return false;
        }

        private static bool IsBasicCourseMatchTrainingResult(MstRenewBasic basic, string? trCode, string? trName)
        {
            var cName = (basic.CourseName ?? string.Empty).Trim();
            var code = (trCode ?? string.Empty).Trim().ToUpperInvariant();
            var name = (trName ?? string.Empty).Trim();
            if (!string.IsNullOrEmpty(cName) && !string.IsNullOrEmpty(name) && name.Contains(cName, StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }

            bool basicIsBroker = string.Equals(basic.AgentType?.Trim(), "broker", StringComparison.OrdinalIgnoreCase)
                || cName.Contains("นายหน้า", StringComparison.Ordinal);
            bool basicIsAgent = string.Equals(basic.AgentType?.Trim(), "agent", StringComparison.OrdinalIgnoreCase)
                || cName.Contains("ตัวแทน", StringComparison.Ordinal);

            int basicLevel = cName.Contains("ขอรับ", StringComparison.Ordinal) ? 0
                : cName.EndsWith("1", StringComparison.Ordinal) ? 1
                : cName.EndsWith("2", StringComparison.Ordinal) ? 2
                : cName.EndsWith("3", StringComparison.Ordinal) ? 3
                : -1;
            if (basicLevel < 0) return false;

            bool trIsAgent = code.StartsWith("ตว") || code.StartsWith("A") || name.Contains("ตว.", StringComparison.OrdinalIgnoreCase);
            bool trIsBroker = code.StartsWith("นว") || code.StartsWith("B") || name.Contains("นว.", StringComparison.OrdinalIgnoreCase);
            if (trIsAgent && !basicIsAgent) return false;
            if (trIsBroker && !basicIsBroker) return false;
            if (!trIsAgent && !trIsBroker) return false;

            int trLevel = (code.Length >= 3 && char.IsDigit(code[2])) ? (code[2] - '0')
                : name.Contains(".0", StringComparison.Ordinal) ? 0
                : name.Contains(".1", StringComparison.Ordinal) ? 1
                : name.Contains(".2", StringComparison.Ordinal) ? 2
                : name.Contains(".3", StringComparison.Ordinal) ? 3
                : -1;

            return trLevel == basicLevel;
        }

        /// <summary>
        /// LMS training rounds record TrainingDateDisplay as the Tuesday closing date of the 7-day window (Wednesday start + 6 days).
        /// Shift LMS dates back 6 days to align with mst_renew_dates.CourseDate; live/remote rounds stay on exact date.
        /// </summary>
        public static DateTime ResolveEffectiveRoundDate(DateTime trainingDate, string? trainingCourseName)
        {
            if (!string.IsNullOrWhiteSpace(trainingCourseName) &&
                trainingCourseName.Contains("LMS", StringComparison.OrdinalIgnoreCase))
            {
                return trainingDate.Date.AddDays(-6);
            }
            return trainingDate.Date;
        }

        public static async Task<Dictionary<int, SeatStatsDto>> GetBasicCourseSeatStatsAsync(
            AppDbContext context,
            string? excludeNationId = null)
        {
            var basics = await context.RenewBasics.AsNoTracking().ToListAsync();
            var dates = await context.RenewDates.AsNoTracking().ToDictionaryAsync(d => d.Id, d => d);
            var basicNameById = basics.ToDictionary(x => x.Id, x => (x.CourseName ?? string.Empty).Trim());

            var enrollments = await context.PersonCourses
                .AsNoTracking()
                .Where(pc => !string.IsNullOrEmpty(pc.NationId) && pc.CourseId.HasValue && pc.CourseId != 9 && pc.CourseId != 10)
                .Select(pc => new { pc.NationId, pc.CourseId, pc.CourseDateId, pc.SeatStatus })
                .ToListAsync();

            var nonRenew4Stamps = await context.TrainingResults
                .AsNoTracking()
                .Where(t => !string.IsNullOrEmpty(t.NationId) && !string.IsNullOrEmpty(t.TrainingDateDisplay))
                .Select(t => new { t.NationId, t.TrainingCourseCode, t.TrainingCourseName, t.TrainingDateDisplay })
                .ToListAsync();

            var parsedStamps = nonRenew4Stamps
                .Where(t => string.IsNullOrEmpty(excludeNationId) || !string.Equals(t.NationId, excludeNationId, StringComparison.OrdinalIgnoreCase))
                .Select(t => TryParseTrainingDate(t.TrainingDateDisplay, out var dt)
                    ? (dt: ResolveEffectiveRoundDate(dt, t.TrainingCourseName), t.NationId!, t.TrainingCourseCode, t.TrainingCourseName)
                    : default)
                .Where(x => x.dt != default)
                .GroupBy(x => x.dt.Date)
                .ToDictionary(g => g.Key, g => g.ToList());

            var result = new Dictionary<int, SeatStatsDto>();
            foreach (var b in basics)
            {
                dates.TryGetValue(b.DateId ?? 0, out var d);
                int effectiveMax = b.MaxSeats > 0 ? b.MaxSeats : (d?.MaxSeats ?? 0);
                bool effectiveWaitlist = b.MaxSeats > 0
                    ? b.WaitlistEnabled
                    : (b.WaitlistEnabled || (d?.WaitlistEnabled ?? false));

                var bName = (b.CourseName ?? string.Empty).Trim();
                var matched = enrollments.Where(pc =>
                    (pc.CourseId == b.Id && (!b.DateId.HasValue || pc.CourseDateId == b.DateId || pc.CourseDateId == null)) ||
                    (b.DateId.HasValue && pc.CourseDateId == b.DateId && pc.CourseId.HasValue
                        && basicNameById.TryGetValue(pc.CourseId.Value, out var pcName)
                        && !string.IsNullOrEmpty(bName)
                        && string.Equals(pcName, bName, StringComparison.OrdinalIgnoreCase)));

                if (!string.IsNullOrEmpty(excludeNationId))
                {
                    matched = matched.Where(pc => !string.Equals(pc.NationId, excludeNationId, StringComparison.OrdinalIgnoreCase));
                }

                var list = matched.ToList();
                var confirmedNations = list
                    .Where(x => !IsWaitlistStatus(x.SeatStatus))
                    .Select(x => x.NationId!)
                    .ToHashSet(StringComparer.Ordinal);
                var waitlistNations = list
                    .Where(x => IsWaitlistStatus(x.SeatStatus))
                    .Select(x => x.NationId!)
                    .ToHashSet(StringComparer.Ordinal);

                if (d != null && parsedStamps.TryGetValue(d.CourseDate.Date, out var stampsOnDate))
                {
                    foreach (var st in stampsOnDate)
                    {
                        if (IsBasicCourseMatchTrainingResult(b, st.TrainingCourseCode, st.TrainingCourseName))
                        {
                            confirmedNations.Add(st.Item2);
                            waitlistNations.Remove(st.Item2);
                        }
                    }
                }

                result[b.Id] = BuildStats(effectiveMax, effectiveWaitlist, confirmedNations.Count, waitlistNations.Count);
            }

            return result;
        }

        public static async Task<Dictionary<int, SeatStatsDto>> GetRenewOtherSeatStatsAsync(
            AppDbContext context,
            string? excludeNationId = null)
        {
            var others = await context.RenewOthers.AsNoTracking().ToListAsync();
            var dates = await context.RenewDates.AsNoTracking().ToDictionaryAsync(d => d.Id, d => d);

            var enrollments = await context.PersonCourses
                .AsNoTracking()
                .Where(pc => !string.IsNullOrEmpty(pc.NationId) && pc.RenewOtherId.HasValue)
                .Select(pc => new { pc.NationId, pc.RenewOtherId, pc.SeatStatus })
                .ToListAsync();

            var grouped = enrollments
                .Where(x => string.IsNullOrEmpty(excludeNationId) || !string.Equals(x.NationId, excludeNationId, StringComparison.OrdinalIgnoreCase))
                .GroupBy(x => x.RenewOtherId!.Value)
                .ToDictionary(
                    g => g.Key,
                    g => (
                        Confirmed: g.Where(x => !IsWaitlistStatus(x.SeatStatus)).Select(x => x.NationId!).ToHashSet(StringComparer.Ordinal),
                        Waitlist: g.Where(x => IsWaitlistStatus(x.SeatStatus)).Select(x => x.NationId!).ToHashSet(StringComparer.Ordinal)
                    ));

            // Map (Date, SubjectId) -> list of RenewOther items so stamped TrainingResults also increment enrolled counts cleanly
            var roByDateAndSubject = others
                .Where(o => dates.ContainsKey(o.DateId))
                .GroupBy(o => (dates[o.DateId].CourseDate.Date, o.SubjectId))
                .ToDictionary(g => g.Key, g => g.Select(x => x.Id).ToList());

            if (roByDateAndSubject.Count > 0)
            {
                var renewCourses = await context.RenewCourses.AsNoTracking().ToListAsync();
                var curriculums = await context.CourseCurriculums.AsNoTracking().ToListAsync();
                var stampsRaw = await context.TrainingResults
                    .AsNoTracking()
                    .Where(t => !string.IsNullOrEmpty(t.NationId) && !string.IsNullOrEmpty(t.TrainingDateDisplay))
                    .Select(t => new { t.NationId, t.TrainingDateDisplay, t.TrainingCourseCode, t.SubjectNames, t.TrainingCourseName })
                    .ToListAsync();

                // Group by unique (DateDisplay, Code, SubjectNames, CourseName) so MatchRenewCourseIds runs once per batch signature
                var stampSignatures = stampsRaw
                    .Where(t => string.IsNullOrEmpty(excludeNationId) || !string.Equals(t.NationId, excludeNationId, StringComparison.OrdinalIgnoreCase))
                    .GroupBy(t => (
                        DateDisp: t.TrainingDateDisplay ?? string.Empty,
                        Code: t.TrainingCourseCode ?? string.Empty,
                        Subj: t.SubjectNames ?? string.Empty,
                        Name: t.TrainingCourseName ?? string.Empty
                    ));

                foreach (var sig in stampSignatures)
                {
                    if (!TryParseTrainingDate(sig.Key.DateDisp, out var trDate)) continue;
                    var dateOnly = ResolveEffectiveRoundDate(trDate, sig.Key.Name);

                    var matchedSubjectIds = TrainingImportService.MatchRenewCourseIds(
                        sig.Key.Code, sig.Key.Subj, sig.Key.Name, renewCourses, curriculums);
                    if (matchedSubjectIds.Count == 0) continue;

                    var nationIds = sig.Select(x => x.NationId!).Distinct(StringComparer.Ordinal).ToList();
                    foreach (var sid in matchedSubjectIds)
                    {
                        if (!roByDateAndSubject.TryGetValue((dateOnly, sid), out var roIds)) continue;
                        foreach (var roId in roIds)
                        {
                            if (!grouped.TryGetValue(roId, out var bucket))
                            {
                                bucket = (new HashSet<string>(StringComparer.Ordinal), new HashSet<string>(StringComparer.Ordinal));
                                grouped[roId] = bucket;
                            }
                            foreach (var nid in nationIds)
                            {
                                bucket.Confirmed.Add(nid);
                                bucket.Waitlist.Remove(nid);
                            }
                        }
                    }
                }
            }

            var result = new Dictionary<int, SeatStatsDto>();
            foreach (var o in others)
            {
                dates.TryGetValue(o.DateId, out var d);
                int effectiveMax = o.MaxSeats > 0 ? o.MaxSeats : (d?.MaxSeats ?? 0);
                bool effectiveWaitlist = o.MaxSeats > 0
                    ? o.WaitlistEnabled
                    : (o.WaitlistEnabled || (d?.WaitlistEnabled ?? false));

                grouped.TryGetValue(o.Id, out var counts);
                result[o.Id] = BuildStats(effectiveMax, effectiveWaitlist, counts.Confirmed?.Count ?? 0, counts.Waitlist?.Count ?? 0);
            }

            return result;
        }

        public static async Task<Dictionary<int, SeatStatsDto>> GetRenewDateSeatStatsAsync(AppDbContext context)
        {
            var dates = await context.RenewDates.AsNoTracking().ToListAsync();
            var basicsByDate = (await context.RenewBasics.AsNoTracking().Where(b => b.DateId.HasValue).ToListAsync())
                .GroupBy(b => b.DateId!.Value)
                .ToDictionary(g => g.Key, g => g.Select(x => x.Id).ToHashSet());
            var othersByDate = (await context.RenewOthers.AsNoTracking().ToListAsync())
                .GroupBy(o => o.DateId)
                .ToDictionary(g => g.Key, g => g.Select(x => x.Id).ToHashSet());

            var allCourses = await context.PersonCourses
                .AsNoTracking()
                .Where(pc => !string.IsNullOrEmpty(pc.NationId))
                .Select(pc => new { pc.NationId, pc.CourseId, pc.CourseDateId, pc.RenewOtherId, pc.SeatStatus })
                .ToListAsync();

            var stampsRaw = await context.TrainingResults
                .AsNoTracking()
                .Where(t => !string.IsNullOrEmpty(t.NationId) && !string.IsNullOrEmpty(t.TrainingDateDisplay))
                .Select(t => new { t.NationId, t.TrainingDateDisplay, t.TrainingCourseName })
                .ToListAsync();

            var stampNationsByDate = new Dictionary<DateTime, HashSet<string>>();
            foreach (var g in stampsRaw.GroupBy(t => (DateDisp: t.TrainingDateDisplay ?? string.Empty, Name: t.TrainingCourseName ?? string.Empty)))
            {
                if (!TryParseTrainingDate(g.Key.DateDisp, out var dt)) continue;
                var dOnly = ResolveEffectiveRoundDate(dt, g.Key.Name);
                if (!stampNationsByDate.TryGetValue(dOnly, out var set))
                {
                    set = new HashSet<string>(StringComparer.Ordinal);
                    stampNationsByDate[dOnly] = set;
                }
                foreach (var item in g) set.Add(item.NationId!);
            }

            var result = new Dictionary<int, SeatStatsDto>();
            foreach (var d in dates)
            {
                basicsByDate.TryGetValue(d.Id, out var bIds);
                othersByDate.TryGetValue(d.Id, out var roIds);

                var matched = allCourses.Where(pc =>
                    pc.CourseDateId == d.Id ||
                    (pc.CourseDateId == null && pc.CourseId.HasValue && bIds != null && bIds.Contains(pc.CourseId.Value)) ||
                    (pc.RenewOtherId.HasValue && roIds != null && roIds.Contains(pc.RenewOtherId.Value))
                ).ToList();

                var confirmedNations = matched
                    .Where(x => !IsWaitlistStatus(x.SeatStatus))
                    .Select(x => x.NationId!)
                    .ToHashSet(StringComparer.Ordinal);
                var waitlistNations = matched
                    .Where(x => IsWaitlistStatus(x.SeatStatus))
                    .Select(x => x.NationId!)
                    .ToHashSet(StringComparer.Ordinal);

                if (stampNationsByDate.TryGetValue(d.CourseDate.Date, out var stampedOnDate))
                {
                    foreach (var nid in stampedOnDate)
                    {
                        confirmedNations.Add(nid);
                        waitlistNations.Remove(nid);
                    }
                }

                result[d.Id] = BuildStats(d.MaxSeats, d.WaitlistEnabled, confirmedNations.Count, waitlistNations.Count);
            }

            return result;
        }

        /// <summary>
        /// Evaluates seat capacity inside the caller's active transaction (excluding the current applicant's previous seat so updates are idempotent).
        /// Throws SeatCapacityExceededException if full and waitlist is disabled; otherwise returns "confirmed" or "waitlist" + queue position.
        /// </summary>
        public static async Task<SeatAllocationResultDto> ReserveBasicCourseSeatAsync(
            AppDbContext context,
            string cleanNationId,
            int courseId,
            int? trainingDateId)
        {
            var basic = await context.RenewBasics.AsNoTracking().FirstOrDefaultAsync(b => b.Id == courseId);
            if (basic == null)
            {
                return new SeatAllocationResultDto { ItemType = "basic", ItemId = courseId, ItemName = $"Course #{courseId}" };
            }

            int effectiveDateId = trainingDateId ?? basic.DateId ?? 0;
            MstRenewDate? d = effectiveDateId > 0
                ? await context.RenewDates.AsNoTracking().FirstOrDefaultAsync(x => x.Id == effectiveDateId)
                : null;

            int effectiveMax = basic.MaxSeats > 0 ? basic.MaxSeats : (d?.MaxSeats ?? 0);
            bool effectiveWaitlist = basic.MaxSeats > 0
                ? basic.WaitlistEnabled
                : (basic.WaitlistEnabled || (d?.WaitlistEnabled ?? false));

            var itemName = d != null ? $"{basic.CourseName} ({d.CourseDateDisplay})" : basic.CourseName;
            if (effectiveMax <= 0)
            {
                return new SeatAllocationResultDto
                {
                    ItemType = "basic",
                    ItemId = courseId,
                    ItemName = itemName,
                    MaxSeats = 0,
                    SeatStatus = "confirmed",
                    WaitlistPosition = null
                };
            }

            var existingOtherEnrollments = await context.PersonCourses
                .Where(pc => !string.IsNullOrEmpty(pc.NationId)
                    && pc.NationId != cleanNationId
                    && pc.CourseId == courseId
                    && (!basic.DateId.HasValue || pc.CourseDateId == basic.DateId || pc.CourseDateId == null))
                .Select(pc => new { pc.NationId, pc.SeatStatus, pc.WaitlistPosition })
                .ToListAsync();

            int confirmedCnt = existingOtherEnrollments
                .Where(x => !IsWaitlistStatus(x.SeatStatus))
                .Select(x => x.NationId!)
                .Distinct()
                .Count();

            if (confirmedCnt < effectiveMax)
            {
                return new SeatAllocationResultDto
                {
                    ItemType = "basic",
                    ItemId = courseId,
                    ItemName = itemName,
                    MaxSeats = effectiveMax,
                    SeatStatus = "confirmed",
                    WaitlistPosition = null
                };
            }

            if (!effectiveWaitlist)
            {
                throw new SeatCapacityExceededException(courseId, itemName, effectiveMax, confirmedCnt);
            }

            int maxWaitPos = existingOtherEnrollments
                .Where(x => IsWaitlistStatus(x.SeatStatus))
                .Select(x => x.WaitlistPosition ?? 0)
                .DefaultIfEmpty(0)
                .Max();
            int waitlistCnt = existingOtherEnrollments
                .Where(x => IsWaitlistStatus(x.SeatStatus))
                .Select(x => x.NationId!)
                .Distinct()
                .Count();

            return new SeatAllocationResultDto
            {
                ItemType = "basic",
                ItemId = courseId,
                ItemName = itemName,
                MaxSeats = effectiveMax,
                SeatStatus = "waitlist",
                WaitlistPosition = Math.Max(maxWaitPos, waitlistCnt) + 1
            };
        }

        public static async Task<SeatAllocationResultDto> ReserveRenewOtherSeatAsync(
            AppDbContext context,
            string cleanNationId,
            int renewOtherId)
        {
            var ro = await context.RenewOthers.AsNoTracking().FirstOrDefaultAsync(o => o.Id == renewOtherId);
            if (ro == null)
            {
                return new SeatAllocationResultDto { ItemType = "renew4", ItemId = renewOtherId, ItemName = $"Subject #{renewOtherId}" };
            }

            var d = await context.RenewDates.AsNoTracking().FirstOrDefaultAsync(x => x.Id == ro.DateId);
            var subj = await context.RenewCourses.AsNoTracking().FirstOrDefaultAsync(c => c.Id == ro.SubjectId);
            var itemName = $"[{d?.CourseDateDisplay ?? "-"}] {subj?.Name ?? $"วิชา #{ro.SubjectId}"}";

            int effectiveMax = ro.MaxSeats > 0 ? ro.MaxSeats : (d?.MaxSeats ?? 0);
            bool effectiveWaitlist = ro.MaxSeats > 0
                ? ro.WaitlistEnabled
                : (ro.WaitlistEnabled || (d?.WaitlistEnabled ?? false));

            if (effectiveMax <= 0)
            {
                return new SeatAllocationResultDto
                {
                    ItemType = "renew4",
                    ItemId = renewOtherId,
                    ItemName = itemName,
                    MaxSeats = 0,
                    SeatStatus = "confirmed",
                    WaitlistPosition = null
                };
            }

            var existingOtherEnrollments = await context.PersonCourses
                .Where(pc => !string.IsNullOrEmpty(pc.NationId)
                    && pc.NationId != cleanNationId
                    && pc.RenewOtherId == renewOtherId)
                .Select(pc => new { pc.NationId, pc.SeatStatus, pc.WaitlistPosition })
                .ToListAsync();

            int confirmedCnt = existingOtherEnrollments
                .Where(x => !IsWaitlistStatus(x.SeatStatus))
                .Select(x => x.NationId!)
                .Distinct()
                .Count();

            if (confirmedCnt < effectiveMax)
            {
                return new SeatAllocationResultDto
                {
                    ItemType = "renew4",
                    ItemId = renewOtherId,
                    ItemName = itemName,
                    MaxSeats = effectiveMax,
                    SeatStatus = "confirmed",
                    WaitlistPosition = null
                };
            }

            if (!effectiveWaitlist)
            {
                throw new SeatCapacityExceededException(renewOtherId, itemName, effectiveMax, confirmedCnt);
            }

            int maxWaitPos = existingOtherEnrollments
                .Where(x => IsWaitlistStatus(x.SeatStatus))
                .Select(x => x.WaitlistPosition ?? 0)
                .DefaultIfEmpty(0)
                .Max();
            int waitlistCnt = existingOtherEnrollments
                .Where(x => IsWaitlistStatus(x.SeatStatus))
                .Select(x => x.NationId!)
                .Distinct()
                .Count();

            return new SeatAllocationResultDto
            {
                ItemType = "renew4",
                ItemId = renewOtherId,
                ItemName = itemName,
                MaxSeats = effectiveMax,
                SeatStatus = "waitlist",
                WaitlistPosition = Math.Max(maxWaitPos, waitlistCnt) + 1
            };
        }
    }
}
