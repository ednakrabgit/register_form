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
    }
}
