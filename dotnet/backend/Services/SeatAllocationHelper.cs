using System;
using System.Collections.Generic;
using System.Data;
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

        public static async Task<Dictionary<int, SeatStatsDto>> GetBasicCourseSeatStatsAsync(
            AppDbContext context,
            string? excludeNationId = null)
        {
            var basics = await context.RenewBasics.AsNoTracking().ToListAsync();
            var dates = await context.RenewDates.AsNoTracking().ToDictionaryAsync(d => d.Id, d => d);

            var enrollments = await context.PersonCourses
                .AsNoTracking()
                .Where(pc => !string.IsNullOrEmpty(pc.NationId) && pc.CourseId.HasValue && pc.CourseId != 9 && pc.CourseId != 10)
                .Select(pc => new { pc.NationId, pc.CourseId, pc.CourseDateId, pc.SeatStatus })
                .ToListAsync();

            var result = new Dictionary<int, SeatStatsDto>();
            foreach (var b in basics)
            {
                dates.TryGetValue(b.DateId ?? 0, out var d);
                int effectiveMax = b.MaxSeats > 0 ? b.MaxSeats : (d?.MaxSeats ?? 0);
                bool effectiveWaitlist = b.MaxSeats > 0
                    ? b.WaitlistEnabled
                    : (b.WaitlistEnabled || (d?.WaitlistEnabled ?? false));

                var matched = enrollments.Where(pc =>
                    pc.CourseId == b.Id &&
                    (!b.DateId.HasValue || pc.CourseDateId == b.DateId || pc.CourseDateId == null));

                if (!string.IsNullOrEmpty(excludeNationId))
                {
                    matched = matched.Where(pc => !string.Equals(pc.NationId, excludeNationId, StringComparison.OrdinalIgnoreCase));
                }

                var list = matched.ToList();
                int confirmedCnt = list.Where(x => !IsWaitlistStatus(x.SeatStatus)).Select(x => x.NationId!).Distinct().Count();
                int waitlistCnt = list.Where(x => IsWaitlistStatus(x.SeatStatus)).Select(x => x.NationId!).Distinct().Count();

                result[b.Id] = BuildStats(effectiveMax, effectiveWaitlist, confirmedCnt, waitlistCnt);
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
                        Confirmed: g.Where(x => !IsWaitlistStatus(x.SeatStatus)).Select(x => x.NationId!).Distinct().Count(),
                        Waitlist: g.Where(x => IsWaitlistStatus(x.SeatStatus)).Select(x => x.NationId!).Distinct().Count()
                    ));

            var result = new Dictionary<int, SeatStatsDto>();
            foreach (var o in others)
            {
                dates.TryGetValue(o.DateId, out var d);
                int effectiveMax = o.MaxSeats > 0 ? o.MaxSeats : (d?.MaxSeats ?? 0);
                bool effectiveWaitlist = o.MaxSeats > 0
                    ? o.WaitlistEnabled
                    : (o.WaitlistEnabled || (d?.WaitlistEnabled ?? false));

                grouped.TryGetValue(o.Id, out var counts);
                result[o.Id] = BuildStats(effectiveMax, effectiveWaitlist, counts.Confirmed, counts.Waitlist);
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

                int confirmedCnt = matched.Where(x => !IsWaitlistStatus(x.SeatStatus)).Select(x => x.NationId!).Distinct().Count();
                int waitlistCnt = matched.Where(x => IsWaitlistStatus(x.SeatStatus)).Select(x => x.NationId!).Distinct().Count();

                result[d.Id] = BuildStats(d.MaxSeats, d.WaitlistEnabled, confirmedCnt, waitlistCnt);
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
