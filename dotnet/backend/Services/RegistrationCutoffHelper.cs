using System;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using backend.Data;

namespace backend.Services
{
    public class RegistrationClosedException : Exception
    {
        public string ItemName { get; }
        public DateTime CourseDate { get; }
        public DateTime CloseDate { get; }
        public int AdvanceDays { get; }

        public RegistrationClosedException(string itemName, DateTime courseDate, DateTime closeDate, int advanceDays)
            : base($"ขออภัย รอบอบรม \"{itemName}\" (วันอบรมจริง {courseDate:dd/MM/yyyy}) ปิดรับลงทะเบียนแล้ว เนื่องจากระบบกำหนดให้ต้องลงทะเบียนล่วงหน้าอย่างน้อย {advanceDays} วันก่อนวันอบรมจริง (ปิดรับลงทะเบียนหลังวันที่ {closeDate:dd/MM/yyyy})")
        {
            ItemName = itemName;
            CourseDate = courseDate;
            CloseDate = closeDate;
            AdvanceDays = advanceDays;
        }
    }

    public static class RegistrationCutoffHelper
    {
        public const string ConfigKey = "RENEW_COURSE_EXPIRY_DAYS_ADVANCE";
        public const int DefaultAdvanceDays = 30;
        public const int MinAdvanceDays = 0;
        public const int MaxAdvanceDays = 365;

        public static DateTime GetBangkokToday()
        {
            try
            {
                var tz = TimeZoneInfo.FindSystemTimeZoneById("Asia/Bangkok");
                return TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, tz).Date;
            }
            catch
            {
                try
                {
                    var tz = TimeZoneInfo.FindSystemTimeZoneById("SE Asia Standard Time");
                    return TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, tz).Date;
                }
                catch
                {
                    return DateTime.UtcNow.AddHours(7).Date;
                }
            }
        }

        public static async Task<int> GetAdvanceDaysAsync(AppDbContext context)
        {
            var config = await context.SysConfigs
                .AsNoTracking()
                .FirstOrDefaultAsync(c => c.Key == ConfigKey);

            if (config != null && int.TryParse(config.Value?.Trim(), out int days))
            {
                return Math.Clamp(days, MinAdvanceDays, MaxAdvanceDays);
            }

            return DefaultAdvanceDays;
        }

        public static DateTime GetCutoffDate(int advanceDays, DateTime? referenceToday = null)
        {
            var today = referenceToday?.Date ?? GetBangkokToday();
            return today.AddDays(Math.Clamp(advanceDays, MinAdvanceDays, MaxAdvanceDays));
        }

        public static DateTime GetRegistrationCloseDate(DateTime courseDate, int advanceDays)
        {
            return courseDate.Date.AddDays(-Math.Clamp(advanceDays, MinAdvanceDays, MaxAdvanceDays));
        }

        public static bool IsRoundClosed(DateTime? courseDate, int advanceDays, DateTime? referenceToday = null)
        {
            return courseDate.HasValue && courseDate.Value.Date < GetCutoffDate(advanceDays, referenceToday);
        }

        /// <summary>
        /// Computes the default Frontend active window for a training round:
        /// - Start: Jan 15 (00:00) of the course year, or today (00:00) if added after Jan 15.
        /// - End: X days before the course date (23:59) per config, capped at Dec 31 (23:59) of that year.
        /// - Clamps start &lt;= end if an early-January round closes before the start date.
        /// </summary>
        public static (DateTime StartActiveDatetime, DateTime EndActiveDatetime) GetDefaultActiveWindow(
            DateTime courseDate,
            int advanceDays,
            DateTime? referenceToday = null)
        {
            var clampedAdvance = Math.Clamp(advanceDays, MinAdvanceDays, MaxAdvanceDays);
            var today = (referenceToday ?? GetBangkokToday()).Date;
            var year = courseDate.Year;

            var jan15 = new DateTime(year, 1, 15, 0, 0, 0);
            var dec31End = new DateTime(year, 12, 31, 23, 59, 0);

            var rawEndDate = courseDate.Date.AddDays(-clampedAdvance);
            var rawEnd = new DateTime(rawEndDate.Year, rawEndDate.Month, rawEndDate.Day, 23, 59, 0);
            var end = rawEnd > dec31End ? dec31End : rawEnd;

            var startDate = today > jan15.Date ? today : jan15.Date;
            var start = new DateTime(startDate.Year, startDate.Month, startDate.Day, 0, 0, 0);

            if (start > end)
            {
                var clampedStartDate = today <= end.Date ? today : end.Date;
                start = new DateTime(clampedStartDate.Year, clampedStartDate.Month, clampedStartDate.Day, 0, 0, 0);
            }

            return (start, end);
        }
    }
}
