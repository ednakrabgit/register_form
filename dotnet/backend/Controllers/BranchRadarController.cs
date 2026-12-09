using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using ClosedXML.Excel;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using backend.Common;
using backend.Data;
using backend.Models;
using backend.Services;

namespace backend.Controllers
{
    [Route("api/branch-radar")]
    [ApiController]
    [Authorize]
    public class BranchRadarController : ControllerBase
    {
        private readonly AppDbContext _context;

        public BranchRadarController(AppDbContext context)
        {
            _context = context;
        }

        private static DateTime GetBangkokToday()
        {
            try
            {
                var tz = TimeZoneInfo.FindSystemTimeZoneById("Asia/Bangkok");
                return TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, tz).Date;
            }
            catch
            {
                return DateTime.UtcNow.AddHours(7).Date;
            }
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

        public class CalendarSessionDto
        {
            public string SessionId { get; set; } = string.Empty;
            public string SessionType { get; set; } = "basic"; // "basic" | "renew4"
            public int ItemId { get; set; }
            public int? DateId { get; set; }
            public DateTime CourseDate { get; set; }
            public string DateDisplay { get; set; } = string.Empty;
            public int Year { get; set; }
            public int Month { get; set; }
            public int? PillarId { get; set; }
            public string? PillarName { get; set; }
            public string CourseName { get; set; } = string.Empty;
            public string AgentType { get; set; } = "both";
            public int MaxSeats { get; set; }
            public bool WaitlistEnabled { get; set; }
            public int EnrolledCount { get; set; }
            public int WaitlistCount { get; set; }
            public int? RemainingSeats { get; set; }
            public bool IsFull { get; set; }
            public string SeatStatus { get; set; } = "unlimited"; // "available" | "almost_full" | "full" | "unlimited"
            public string SeatStatusLabel { get; set; } = "ไม่จำกัดที่นั่ง";
            public int BranchRegisteredCount { get; set; }
        }

        [HttpGet("calendar")]
        public async Task<IActionResult> GetCalendar(
            [FromQuery] int? year = null,
            [FromQuery] int? month = null,
            [FromQuery] string courseCategory = "all", // "all" | "basic" | "renew4"
            [FromQuery] string agentType = "all",      // "all" | "agent" | "broker"
            [FromQuery] string status = "all",         // "all" | "available" | "full"
            [FromQuery] int? branchId = null)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงปฏิทินรอบอบรมสำหรับเจ้าหน้าที่/ผู้จัดการสาขา" });
            }

            var today = GetBangkokToday();
            var dates = await _context.RenewDates.AsNoTracking()
                .Where(d => d.Status == "active")
                .OrderBy(d => d.CourseDate)
                .ToListAsync();
            var dateMap = dates.ToDictionary(d => d.Id, d => d);

            var basics = await _context.RenewBasics.AsNoTracking()
                .Where(b => b.Status == "active")
                .OrderBy(b => b.Id)
                .ToListAsync();

            var renewOthers = await _context.RenewOthers.AsNoTracking()
                .Where(o => o.Status == "active")
                .OrderBy(o => o.PillarId)
                .ThenBy(o => o.DisplayOrder)
                .ToListAsync();

            var coursesDict = await _context.RenewCourses.AsNoTracking()
                .ToDictionaryAsync(c => c.Id, c => c.Name);
            var pillarsDict = await _context.RenewPillars.AsNoTracking()
                .ToDictionaryAsync(p => p.Id, p => p.Name);

            var basicSeatMap = await SeatAllocationHelper.GetBasicCourseSeatStatsAsync(_context);
            var roSeatMap = await SeatAllocationHelper.GetRenewOtherSeatStatsAsync(_context);

            // Compute branch-scoped trainee registrations per course/session
            HashSet<string>? targetNationIds = null;
            if (caller.IsBranchScoped)
            {
                var scopeBranches = branchId.HasValue && caller.AllowedBranchIds.Contains(branchId.Value)
                    ? new HashSet<int> { branchId.Value }
                    : caller.AllowedBranchIds;
                targetNationIds = await BranchScopeHelper.GetAllowedNationIdsAsync(_context, scopeBranches);
            }
            else if (branchId.HasValue)
            {
                targetNationIds = await BranchScopeHelper.GetAllowedNationIdsAsync(_context, new HashSet<int> { branchId.Value });
            }

            var basicBranchNations = new Dictionary<int, HashSet<string>>();
            var roBranchNations = new Dictionary<int, HashSet<string>>();
            if (targetNationIds != null && targetNationIds.Count > 0)
            {
                var scopedEnrollments = await _context.PersonCourses.AsNoTracking()
                    .Where(pc => pc.NationId != null && targetNationIds.Contains(pc.NationId))
                    .Select(pc => new { pc.NationId, pc.CourseId, pc.CourseDateId, pc.RenewOtherId })
                    .ToListAsync();

                var basicNameById = basics.ToDictionary(x => x.Id, x => (x.CourseName ?? string.Empty).Trim());
                foreach (var b in basics)
                {
                    var bName = (b.CourseName ?? string.Empty).Trim();
                    var matchedNations = scopedEnrollments
                        .Where(e => !e.RenewOtherId.HasValue && e.CourseId.HasValue && (
                            (e.CourseId == b.Id && (!b.DateId.HasValue || e.CourseDateId == b.DateId || e.CourseDateId == null)) ||
                            (b.DateId.HasValue && e.CourseDateId == b.DateId
                                && basicNameById.TryGetValue(e.CourseId.Value, out var eName)
                                && !string.IsNullOrEmpty(bName)
                                && string.Equals(eName, bName, StringComparison.OrdinalIgnoreCase))))
                        .Select(e => e.NationId!)
                        .ToHashSet(StringComparer.Ordinal);
                    if (matchedNations.Count > 0) basicBranchNations[b.Id] = matchedNations;
                }

                foreach (var g in scopedEnrollments
                    .Where(e => e.RenewOtherId.HasValue)
                    .GroupBy(e => e.RenewOtherId!.Value))
                {
                    roBranchNations[g.Key] = g.Select(x => x.NationId!).ToHashSet(StringComparer.Ordinal);
                }

                // Also merge stamped TrainingResults belonging to targetNationIds
                var roByDateAndSubject = renewOthers
                    .Where(o => dateMap.ContainsKey(o.DateId))
                    .GroupBy(o => (dateMap[o.DateId].CourseDate.Date, o.SubjectId))
                    .ToDictionary(g => g.Key, g => g.Select(x => x.Id).ToList());

                if (roByDateAndSubject.Count > 0)
                {
                    var allRenewCourses = await _context.RenewCourses.AsNoTracking().ToListAsync();
                    var allCurriculums = await _context.CourseCurriculums.AsNoTracking().ToListAsync();
                    var scopedStamps = await _context.TrainingResults.AsNoTracking()
                        .Where(t => t.NationId != null && targetNationIds.Contains(t.NationId) && !string.IsNullOrEmpty(t.TrainingDateDisplay))
                        .Select(t => new { t.NationId, t.TrainingDateDisplay, t.TrainingCourseCode, t.SubjectNames, t.TrainingCourseName })
                        .ToListAsync();

                    foreach (var sig in scopedStamps.GroupBy(t => (
                        DateDisp: t.TrainingDateDisplay ?? string.Empty,
                        Code: t.TrainingCourseCode ?? string.Empty,
                        Subj: t.SubjectNames ?? string.Empty,
                        Name: t.TrainingCourseName ?? string.Empty)))
                    {
                        if (!SeatAllocationHelper.TryParseTrainingDate(sig.Key.DateDisp, out var trDate)) continue;
                        var effDate = SeatAllocationHelper.ResolveEffectiveRoundDate(trDate, sig.Key.Name);
                        var matchedSids = TrainingImportService.MatchRenewCourseIds(
                            sig.Key.Code, sig.Key.Subj, sig.Key.Name, allRenewCourses, allCurriculums);
                        if (matchedSids.Count == 0) continue;

                        var nids = sig.Select(x => x.NationId!).ToList();
                        foreach (var sid in matchedSids)
                        {
                            if (!roByDateAndSubject.TryGetValue((effDate, sid), out var roIds)) continue;
                            foreach (var roId in roIds)
                            {
                                if (!roBranchNations.TryGetValue(roId, out var set))
                                {
                                    set = new HashSet<string>(StringComparer.Ordinal);
                                    roBranchNations[roId] = set;
                                }
                                foreach (var nid in nids) set.Add(nid);
                            }
                        }
                    }
                }
            }

            var allSessions = new List<CalendarSessionDto>();

            foreach (var b in basics)
            {
                if (!b.DateId.HasValue || !dateMap.TryGetValue(b.DateId.Value, out var d)) continue;
                var st = basicSeatMap.GetValueOrDefault(b.Id)
                    ?? SeatAllocationHelper.BuildStats(b.MaxSeats > 0 ? b.MaxSeats : d.MaxSeats, b.WaitlistEnabled || d.WaitlistEnabled, 0, 0);

                var dt = d.CourseDate.Date;
                var seatCode = ResolveSeatStatusCode(st);
                int branchCnt = basicBranchNations.TryGetValue(b.Id, out var bSet) ? bSet.Count : 0;

                allSessions.Add(new CalendarSessionDto
                {
                    SessionId = $"basic_{b.Id}",
                    SessionType = "basic",
                    ItemId = b.Id,
                    DateId = d.Id,
                    CourseDate = dt,
                    DateDisplay = !string.IsNullOrWhiteSpace(d.CourseDateDisplay) ? d.CourseDateDisplay : dt.ToString("yyyy-MM-dd"),
                    Year = dt.Year,
                    Month = dt.Month,
                    PillarId = null,
                    PillarName = "หลักสูตรขอรับ / ขอต่อครั้งที่ 1-3",
                    CourseName = b.CourseName,
                    AgentType = string.IsNullOrWhiteSpace(b.AgentType) ? "both" : b.AgentType.Trim().ToLowerInvariant(),
                    MaxSeats = st.MaxSeats,
                    WaitlistEnabled = st.WaitlistEnabled,
                    EnrolledCount = st.EnrolledCount,
                    WaitlistCount = st.WaitlistCount,
                    RemainingSeats = st.RemainingSeats,
                    IsFull = st.IsFull,
                    SeatStatus = seatCode,
                    SeatStatusLabel = st.SeatStatusLabel,
                    BranchRegisteredCount = branchCnt
                });
            }

            foreach (var ro in renewOthers)
            {
                if (!dateMap.TryGetValue(ro.DateId, out var d)) continue;
                var st = roSeatMap.GetValueOrDefault(ro.Id)
                    ?? SeatAllocationHelper.BuildStats(ro.MaxSeats > 0 ? ro.MaxSeats : d.MaxSeats, ro.WaitlistEnabled || d.WaitlistEnabled, 0, 0);

                var dt = d.CourseDate.Date;
                var seatCode = ResolveSeatStatusCode(st);
                var subName = coursesDict.GetValueOrDefault(ro.SubjectId) ?? $"วิชา #{ro.SubjectId}";
                var pilName = pillarsDict.GetValueOrDefault(ro.PillarId) ?? $"Pillar {ro.PillarId}";
                int branchCnt = roBranchNations.TryGetValue(ro.Id, out var rSet) ? rSet.Count : 0;

                allSessions.Add(new CalendarSessionDto
                {
                    SessionId = $"renew4_{ro.Id}",
                    SessionType = "renew4",
                    ItemId = ro.Id,
                    DateId = d.Id,
                    CourseDate = dt,
                    DateDisplay = !string.IsNullOrWhiteSpace(d.CourseDateDisplay) ? d.CourseDateDisplay : dt.ToString("yyyy-MM-dd"),
                    Year = dt.Year,
                    Month = dt.Month,
                    PillarId = ro.PillarId,
                    PillarName = pilName,
                    CourseName = subName,
                    AgentType = "both",
                    MaxSeats = st.MaxSeats,
                    WaitlistEnabled = st.WaitlistEnabled,
                    EnrolledCount = st.EnrolledCount,
                    WaitlistCount = st.WaitlistCount,
                    RemainingSeats = st.RemainingSeats,
                    IsFull = st.IsFull,
                    SeatStatus = seatCode,
                    SeatStatusLabel = st.SeatStatusLabel,
                    BranchRegisteredCount = branchCnt
                });
            }

            var availableYears = allSessions
                .Select(s => s.Year)
                .Distinct()
                .OrderByDescending(y => y)
                .ToList();

            int targetYear = year ?? (availableYears.Contains(today.Year) ? today.Year : (availableYears.FirstOrDefault() > 0 ? availableYears.First() : today.Year));

            var catNorm = (courseCategory ?? "all").Trim().ToLowerInvariant();
            var agentNorm = (agentType ?? "all").Trim().ToLowerInvariant();
            var statusNorm = (status ?? "all").Trim().ToLowerInvariant();

            var yearFiltered = allSessions.Where(s => s.Year == targetYear).ToList();

            if (catNorm is "basic" or "renew4")
            {
                yearFiltered = yearFiltered.Where(s => s.SessionType == catNorm).ToList();
            }

            if (agentNorm is "agent" or "broker")
            {
                yearFiltered = yearFiltered.Where(s =>
                    s.AgentType == "both" ||
                    s.AgentType == agentNorm ||
                    (agentNorm == "agent" && s.CourseName.Contains("ตัวแทน")) ||
                    (agentNorm == "broker" && s.CourseName.Contains("นายหน้า"))
                ).ToList();
            }

            if (statusNorm == "available")
            {
                yearFiltered = yearFiltered.Where(s => !s.IsFull).ToList();
            }
            else if (statusNorm == "full")
            {
                yearFiltered = yearFiltered.Where(s => s.IsFull).ToList();
            }

            var thaiMonths = new[]
            {
                "", "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
                "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
            };

            var monthlySummary = Enumerable.Range(1, 12).Select(m =>
            {
                var mItems = yearFiltered.Where(s => s.Month == m).ToList();
                return new
                {
                    Month = m,
                    MonthNameTh = thaiMonths[m],
                    TotalSessions = mItems.Count,
                    AvailableSessions = mItems.Count(s => !s.IsFull && s.MaxSeats > 0 && s.SeatStatus == "available"),
                    AlmostFullSessions = mItems.Count(s => s.SeatStatus == "almost_full"),
                    FullSessions = mItems.Count(s => s.IsFull),
                    UnlimitedSessions = mItems.Count(s => s.MaxSeats == 0),
                    TotalConfirmed = mItems.Sum(s => s.EnrolledCount),
                    TotalWaitlist = mItems.Sum(s => s.WaitlistCount),
                    BranchRegisteredCount = mItems.Sum(s => s.BranchRegisteredCount)
                };
            }).ToList();

            var sessions = (month.HasValue && month.Value >= 1 && month.Value <= 12
                    ? yearFiltered.Where(s => s.Month == month.Value)
                    : yearFiltered)
                .OrderBy(s => s.CourseDate)
                .ThenBy(s => s.SessionType)
                .ThenBy(s => s.PillarId ?? 0)
                .ThenBy(s => s.CourseName)
                .ToList();

            var summary = new
            {
                Year = targetYear,
                YearBe = targetYear + 543,
                TotalSessions = yearFiltered.Count,
                AvailableSessions = yearFiltered.Count(s => !s.IsFull && s.MaxSeats > 0 && s.SeatStatus == "available"),
                AlmostFullSessions = yearFiltered.Count(s => s.SeatStatus == "almost_full"),
                FullSessions = yearFiltered.Count(s => s.IsFull),
                UnlimitedSessions = yearFiltered.Count(s => s.MaxSeats == 0),
                TotalConfirmed = yearFiltered.Sum(s => s.EnrolledCount),
                TotalWaitlist = yearFiltered.Sum(s => s.WaitlistCount),
                BranchTotalEnrolled = yearFiltered.Sum(s => s.BranchRegisteredCount),
                IsBranchFiltered = caller.IsBranchScoped || branchId.HasValue
            };

            return Ok(new
            {
                availableYears,
                selectedYear = targetYear,
                summary,
                monthlySummary,
                sessions
            });
        }

        private static string ResolveSeatStatusCode(SeatStatsDto st)
        {
            if (st.MaxSeats <= 0) return "unlimited";
            if (st.IsFull) return "full";
            int rem = st.RemainingSeats ?? 0;
            if (rem <= 5 || (double)rem / st.MaxSeats <= 0.2) return "almost_full";
            return "available";
        }

        public class ExpiryRadarItemDto
        {
            public string NationId { get; set; } = string.Empty;
            public string FullName { get; set; } = string.Empty;
            public string Phone { get; set; } = string.Empty;
            public string LineId { get; set; } = string.Empty;
            public string ViriyahAgentCode { get; set; } = string.Empty;
            public int? BranchId { get; set; }
            public string BranchName { get; set; } = "-";
            public int? RegionId { get; set; }
            public string RegionName { get; set; } = "-";
            public string LicenseNo { get; set; } = string.Empty;
            public string LicenseType { get; set; } = string.Empty;
            public string LicenseExpiryDate { get; set; } = string.Empty;
            public int DaysUntilExpiry { get; set; }
            public string UrgencyTier { get; set; } = "watch_90"; // "expired" | "urgent_30" | "warn_60" | "watch_90" | "later"
            public string UrgencyLabel { get; set; } = string.Empty;
            public bool IsRegisteredUpcoming { get; set; }
            public string UpcomingTrainingDate { get; set; } = string.Empty;
            public bool IsRenew4 { get; set; }
            public string AgentRoleType { get; set; } = "broker"; // "agent" | "broker"
            public bool HasHourDiscount { get; set; }
            public double TargetHours { get; set; }
            public double PassedHours { get; set; }
            public double RemainingHours { get; set; }
            public double Pillar1Hours { get; set; }
            public double Pillar3Hours { get; set; }
            public bool IsRenew4Complete { get; set; }
            public string RecommendedAction { get; set; } = string.Empty;
        }

        private async Task<(List<ExpiryRadarItemDto> Items, object Summary, List<object> Regions, List<object> Branches)> BuildExpiryRadarDataAsync(
            CallerContextInfo caller,
            int windowDays,
            int? regionId,
            int? branchId,
            string riskFilter,
            string? search)
        {
            int clampedWindow = Math.Clamp(windowDays, 7, 365);
            var today = GetBangkokToday();

            var allBranches = await _context.AgentBranches.AsNoTracking().OrderBy(b => b.Name).ToListAsync();
            var allRegions = await _context.AgentRegions.AsNoTracking().OrderBy(r => r.Id).ToListAsync();
            var branchDict = allBranches.ToDictionary(b => b.Id, b => b);
            var regionDict = allRegions.ToDictionary(r => r.Id, r => r.Name);

            var scopedBranches = caller.IsBranchScoped
                ? allBranches.Where(b => caller.AllowedBranchIds.Contains(b.Id)).ToList()
                : allBranches;

            // Load licenses and keep latest normalized expiry per NationId
            var rawLicenses = await _context.PersonLicenses.AsNoTracking()
                .Where(l => l.NationId != null && l.LicenseExpiryDate != null)
                .Select(l => new { l.Id, l.NationId, l.LicenseNo, l.LicenseExpiryDate, l.CourseType })
                .ToListAsync();

            var licByNation = new Dictionary<string, (string LicenseNo, DateTime ExpiryDate, string CourseType)>(StringComparer.Ordinal);
            foreach (var l in rawLicenses)
            {
                var nid = (l.NationId ?? string.Empty).Replace("-", "").Trim();
                if (string.IsNullOrEmpty(nid)) continue;

                var rawDt = l.LicenseExpiryDate!.Value.Date;
                DateTime normDt = rawDt;
                if (rawDt.Year > 2400)
                {
                    try
                    {
                        int ceYear = rawDt.Year - 543;
                        normDt = new DateTime(ceYear, rawDt.Month, Math.Min(rawDt.Day, DateTime.DaysInMonth(ceYear, rawDt.Month)));
                    }
                    catch { continue; }
                }
                if (normDt.Year < 2000 || normDt.Year > 2060) continue;

                if (!licByNation.TryGetValue(nid, out var prev) || normDt > prev.ExpiryDate)
                {
                    licByNation[nid] = (l.LicenseNo?.Trim() ?? "", normDt, l.CourseType?.Trim() ?? "");
                }
            }

            // Narrow to persons expiring within windowDays OR expired within last 365 days
            var daysMap = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var kv in licByNation)
            {
                int diff = (kv.Value.ExpiryDate - today).Days;
                if (diff >= -365 && diff <= clampedWindow)
                {
                    daysMap[kv.Key] = diff;
                }
            }

            if (daysMap.Count == 0)
            {
                return (
                    new List<ExpiryRadarItemDto>(),
                    new
                    {
                        totalAtRisk = 0,
                        expiredCount = 0,
                        urgent30Count = 0,
                        warn60Count = 0,
                        watch90Count = 0,
                        unregisteredCount = 0,
                        incompleteRenew4Count = 0,
                        windowDays = clampedWindow
                    },
                    allRegions.Select(r => (object)new { r.Id, r.Name }).ToList(),
                    scopedBranches.Select(b => (object)new { b.Id, b.Name, b.RegionId }).ToList()
                );
            }

            var candidateNids = daysMap.Keys.ToList();

            var affList = await _context.PersonAffiliations.AsNoTracking()
                .Where(a => a.NationId != null && candidateNids.Contains(a.NationId))
                .Select(a => new { a.Id, a.NationId, a.BranchId, a.RegionId, a.ViriyahAgentCode })
                .ToListAsync();

            var affByNation = affList
                .GroupBy(a => a.NationId!.Trim())
                .ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.Id).First());

            // Apply branch / region access filters before loading heavy tables
            var filteredNids = new List<string>();
            foreach (var nid in candidateNids)
            {
                affByNation.TryGetValue(nid, out var aff);
                int? bId = aff?.BranchId;
                int? rId = aff?.RegionId ?? (bId.HasValue && branchDict.TryGetValue(bId.Value, out var brObj) ? brObj.RegionId : null);

                if (caller.IsBranchScoped)
                {
                    if (!bId.HasValue || !caller.AllowedBranchIds.Contains(bId.Value)) continue;
                }
                if (branchId.HasValue && bId != branchId.Value) continue;
                if (regionId.HasValue && rId != regionId.Value) continue;

                filteredNids.Add(nid);
            }

            if (filteredNids.Count == 0)
            {
                return (
                    new List<ExpiryRadarItemDto>(),
                    new
                    {
                        totalAtRisk = 0,
                        expiredCount = 0,
                        urgent30Count = 0,
                        warn60Count = 0,
                        watch90Count = 0,
                        unregisteredCount = 0,
                        incompleteRenew4Count = 0,
                        windowDays = clampedWindow
                    },
                    allRegions.Select(r => (object)new { r.Id, r.Name }).ToList(),
                    scopedBranches.Select(b => (object)new { b.Id, b.Name, b.RegionId }).ToList()
                );
            }

            var personsDict = await _context.Persons.AsNoTracking()
                .Where(p => p.NationId != null && filteredNids.Contains(p.NationId))
                .ToDictionaryAsync(p => p.NationId!);

            var personRegs = await _context.PersonRegistrations.AsNoTracking()
                .Where(r => r.NationId != null && filteredNids.Contains(r.NationId))
                .Select(r => new { r.Id, r.NationId, r.DeductionPrivilege })
                .ToListAsync();
            var regByNation = personRegs
                .GroupBy(r => r.NationId!)
                .ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.Id).First());

            var legacyRegs = await _context.Registers.AsNoTracking()
                .Where(r => r.NationalId != null && filteredNids.Contains(r.NationalId))
                .Select(r => new { r.Id, r.NationalId, r.CourseType, r.DeductionPrivilege })
                .ToListAsync();
            var legacyByNation = legacyRegs
                .GroupBy(r => r.NationalId!)
                .ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.Id).First());

            var personCourses = await _context.PersonCourses.AsNoTracking()
                .Where(pc => pc.NationId != null && filteredNids.Contains(pc.NationId))
                .Select(pc => new { pc.NationId, pc.CourseId, pc.CourseDateId, pc.RenewOtherId })
                .ToListAsync();
            var coursesByNation = personCourses
                .GroupBy(pc => pc.NationId!)
                .ToDictionary(g => g.Key, g => g.ToList());

            var renewDates = await _context.RenewDates.AsNoTracking().ToDictionaryAsync(d => d.Id, d => d);
            var renewOthers = await _context.RenewOthers.AsNoTracking().ToDictionaryAsync(o => o.Id, o => o);
            var renewBasics = await _context.RenewBasics.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b);

            var trainingResults = await _context.TrainingResults.AsNoTracking()
                .Where(t => t.NationId != null && filteredNids.Contains(t.NationId))
                .ToListAsync();
            var stampsByNation = trainingResults
                .GroupBy(t => t.NationId!)
                .ToDictionary(g => g.Key, g => g.ToList());

            var recorded5y = await _context.PersonTrainings5y.AsNoTracking()
                .Where(t => t.NationId != null && filteredNids.Contains(t.NationId) && t.CourseId != null)
                .Select(t => new { t.NationId, CourseId = t.CourseId!.Value })
                .ToListAsync();
            var recorded5yByNation = recorded5y
                .GroupBy(x => x.NationId!)
                .ToDictionary(g => g.Key, g => g.Select(x => x.CourseId).ToHashSet());

            var pillars = await _context.RenewPillars.AsNoTracking().ToListAsync();
            var renewCourses = await _context.RenewCourses.AsNoTracking().ToListAsync();
            var curList = await _context.CourseCurriculums.AsNoTracking().ToListAsync();
            var subDetails = await _context.CourseSubDetails.AsNoTracking().ToListAsync();

            var subHoursByCur = subDetails
                .GroupBy(s => s.CurriculumId)
                .ToDictionary(g => g.Key, g => g.Sum(x => (double)(x.Hours ?? 0)));

            var hoursByCourseId = new Dictionary<int, double>();
            foreach (var cur in curList.Where(c => string.Equals(c.CourseType, "renew", StringComparison.OrdinalIgnoreCase)))
            {
                if (subHoursByCur.TryGetValue(cur.Id, out var hrs) && hrs > 0)
                {
                    if (!hoursByCourseId.TryGetValue(cur.CourseId, out var curBest) || hrs > curBest)
                        hoursByCourseId[cur.CourseId] = hrs;
                }
            }

            var nonOicPillarIds = pillars
                .Where(p => TrainingHoursHelper.IsNonOicPillar(p.Id, p.Name))
                .Select(p => p.Id)
                .ToHashSet();

            var coursePillarMap = renewCourses.ToDictionary(c => c.Id, c => c.DefaultPillarId ?? 1);

            var allItems = new List<ExpiryRadarItemDto>();

            foreach (var nid in filteredNids)
            {
                personsDict.TryGetValue(nid, out var p);
                if (p == null) continue;

                var lic = licByNation[nid];
                int diff = daysMap[nid];
                affByNation.TryGetValue(nid, out var aff);
                int? bId = aff?.BranchId;
                int? rId = aff?.RegionId ?? (bId.HasValue && branchDict.TryGetValue(bId.Value, out var bObj) ? bObj.RegionId : null);
                string branchName = bId.HasValue && branchDict.TryGetValue(bId.Value, out var brNameObj) ? brNameObj.Name : "-";
                string regionName = rId.HasValue && regionDict.TryGetValue(rId.Value, out var rgName) ? rgName : "-";

                // Upcoming registration check
                DateTime? earliestUpcomingDate = null;
                if (coursesByNation.TryGetValue(nid, out var pCourses))
                {
                    foreach (var pc in pCourses)
                    {
                        MstRenewDate? rd = null;
                        if (pc.CourseDateId.HasValue && renewDates.TryGetValue(pc.CourseDateId.Value, out var directRd))
                            rd = directRd;
                        else if (pc.RenewOtherId.HasValue && renewOthers.TryGetValue(pc.RenewOtherId.Value, out var roObj) && renewDates.TryGetValue(roObj.DateId, out var roRd))
                            rd = roRd;
                        else if (pc.CourseId.HasValue && renewBasics.TryGetValue(pc.CourseId.Value, out var rbObj) && rbObj.DateId.HasValue && renewDates.TryGetValue(rbObj.DateId.Value, out var rbRd))
                            rd = rbRd;

                        if (rd != null && rd.CourseDate.Date >= today)
                        {
                            if (!earliestUpcomingDate.HasValue || rd.CourseDate.Date < earliestUpcomingDate.Value)
                                earliestUpcomingDate = rd.CourseDate.Date;
                        }
                    }
                }

                // Determine Renew4 + Agent vs Broker + Hour discount
                regByNation.TryGetValue(nid, out var preg);
                legacyByNation.TryGetValue(nid, out var lreg);
                stampsByNation.TryGetValue(nid, out var pStamps);
                pStamps ??= new List<TrnTrainingResult>();

                bool hasRenew4Course = pCourses != null && pCourses.Any(c => c.CourseId == 9 || c.CourseId == 10 || c.RenewOtherId.HasValue);
                bool hasExplicitNonRenew4 = pCourses != null && pCourses.Any(c => c.CourseId.HasValue) && !hasRenew4Course;
                bool hasRenew4Reg = lreg?.CourseType == "9" || lreg?.CourseType == "10";
                bool hasRenew4Stamp = !hasExplicitNonRenew4 && pStamps.Any(tr =>
                    (tr.TrainingCourseCode ?? "").StartsWith("ตนว4", StringComparison.OrdinalIgnoreCase) ||
                    (tr.TrainingCourseCode ?? "").StartsWith("A4", StringComparison.OrdinalIgnoreCase) ||
                    (tr.TrainingCourseCode ?? "").StartsWith("B4", StringComparison.OrdinalIgnoreCase) ||
                    (tr.TrainingCourseName ?? "").Contains("ครั้งที่ 4") ||
                    (tr.TrainingCourseName ?? "").Contains("ตนว.4"));
                bool hasRenew4Type = lic.CourseType.Contains("4") || hasRenew4Course || hasRenew4Reg || hasRenew4Stamp;

                string roleText = $"{lic.CourseType} {pStamps.Select(s => $"{s.VerifiedApplicantType} {s.VerifiedLicenseType} {s.TrainingCourseCode} {s.TrainingCourseName}").FirstOrDefault() ?? ""}";
                string agentRoleType = (roleText.Contains("ตัวแทน") || roleText.Contains("ตว") || roleText.Contains("A4", StringComparison.OrdinalIgnoreCase))
                    && !roleText.Contains("นายหน้า")
                    ? "agent"
                    : "broker";

                bool hasDiscount = TrainingHoursHelper.HasDeductionPrivilege(preg?.DeductionPrivilege)
                    || TrainingHoursHelper.HasDeductionPrivilege(lreg?.DeductionPrivilege)
                    || pStamps.Any(s => string.Equals(s.DeductionPrivilege?.Trim(), "Y", StringComparison.OrdinalIgnoreCase));

                double baseTarget = agentRoleType == "agent" ? TrainingHoursHelper.AgentTargetHours5y : TrainingHoursHelper.BrokerTargetHours5y;
                double targetHours = hasDiscount ? Math.Round(baseTarget / 2.0, 1) : baseTarget;

                // Calculate 5-year Renew 4+ passed hours in current cycle
                double totalPassedHours = 0;
                double p1Hours = 0;
                double p3Hours = 0;
                if (hasRenew4Type)
                {
                    var passedSubjectIds = new HashSet<int>();
                    if (recorded5yByNation.TryGetValue(nid, out var r5))
                    {
                        foreach (var cid in r5) passedSubjectIds.Add(cid);
                    }

                    DateTime? resetAt = p.TrainingCycleResetAt;
                    foreach (var tr in pStamps)
                    {
                        if (!TrainingImportService.IsTrainingPassed(tr.TrainingStatus)) continue;
                        if (resetAt.HasValue && tr.StampDate <= resetAt.Value) continue;
                        var matched = TrainingImportService.MatchRenewCourseIds(tr.TrainingCourseCode, tr.SubjectNames, tr.TrainingCourseName, renewCourses, curList);
                        foreach (var cid in matched) passedSubjectIds.Add(cid);
                    }

                    foreach (var cid in passedSubjectIds)
                    {
                        int pId = coursePillarMap.GetValueOrDefault(cid, 1);
                        if (nonOicPillarIds.Contains(pId)) continue;
                        double hrs = hoursByCourseId.TryGetValue(cid, out var h) && h > 0 ? h : TrainingHoursHelper.DefaultHoursPerSubject;
                        totalPassedHours += hrs;
                        if (pId == 1) p1Hours += hrs;
                        else if (pId == 3) p3Hours += hrs;
                    }
                }

                bool isRenew4Complete = !hasRenew4Type || (totalPassedHours >= targetHours && p1Hours >= TrainingHoursHelper.Pillar1MinHours && p3Hours >= TrainingHoursHelper.Pillar3MinHours);
                double remainingHours = hasRenew4Type ? Math.Max(0, Math.Round(targetHours - totalPassedHours, 1)) : 0;

                var (tier, tierLabel) = diff switch
                {
                    < 0 => ("expired", $"หมดอายุแล้ว {Math.Abs(diff)} วัน"),
                    <= 30 => ("urgent_30", $"ด่วน! เหลือ {diff} วัน"),
                    <= 60 => ("warn_60", $"ใกล้หมดอายุ ({diff} วัน)"),
                    <= 90 => ("watch_90", $"เฝ้าระวัง ({diff} วัน)"),
                    _ => ("later", $"อีก {diff} วัน")
                };

                bool isRegUpcoming = earliestUpcomingDate.HasValue;
                string actionText;
                if (diff < 0 && !isRegUpcoming)
                    actionText = "ใบอนุญาตหมดอายุ — เร่งติดต่อและลงทะเบียนทันที";
                else if (hasRenew4Type && !isRenew4Complete && !isRegUpcoming)
                    actionText = $"ยังไม่ลงทะเบียน & ชั่วโมง ตนว.4 ขาด {remainingHours:0.#} ชม.";
                else if (!isRegUpcoming)
                    actionText = "ยังไม่ได้ลงทะเบียนรอบอบรมถัดไป — กรุณาแจ้งตัวแทน";
                else if (hasRenew4Type && !isRenew4Complete)
                    actionText = $"ลงทะเบียนแล้ว ({earliestUpcomingDate:dd/MM/yyyy}) • สะสมขาดอีก {remainingHours:0.#} ชม.";
                else
                    actionText = $"ลงทะเบียนรอบอบรมแล้ว ({earliestUpcomingDate:dd/MM/yyyy})";

                var fullName = $"{p.TitleTh}{p.FirstNameTh} {p.LastNameTh}".Trim();
                allItems.Add(new ExpiryRadarItemDto
                {
                    NationId = nid,
                    FullName = fullName,
                    Phone = p.PhoneOtp ?? "",
                    LineId = p.LineId ?? "",
                    ViriyahAgentCode = aff?.ViriyahAgentCode ?? "",
                    BranchId = bId,
                    BranchName = branchName,
                    RegionId = rId,
                    RegionName = regionName,
                    LicenseNo = lic.LicenseNo,
                    LicenseType = string.IsNullOrWhiteSpace(lic.CourseType) ? (hasRenew4Type ? "ต่อ 4 (ตนว.4)" : "-") : lic.CourseType,
                    LicenseExpiryDate = lic.ExpiryDate.ToString("yyyy-MM-dd"),
                    DaysUntilExpiry = diff,
                    UrgencyTier = tier,
                    UrgencyLabel = tierLabel,
                    IsRegisteredUpcoming = isRegUpcoming,
                    UpcomingTrainingDate = earliestUpcomingDate?.ToString("yyyy-MM-dd") ?? "",
                    IsRenew4 = hasRenew4Type,
                    AgentRoleType = agentRoleType,
                    HasHourDiscount = hasDiscount,
                    TargetHours = hasRenew4Type ? targetHours : 0,
                    PassedHours = hasRenew4Type ? totalPassedHours : 0,
                    RemainingHours = remainingHours,
                    Pillar1Hours = p1Hours,
                    Pillar3Hours = p3Hours,
                    IsRenew4Complete = isRenew4Complete,
                    RecommendedAction = actionText
                });
            }

            if (!string.IsNullOrWhiteSpace(search))
            {
                var q = search.Trim().ToLowerInvariant();
                allItems = allItems.Where(x =>
                    x.NationId.Contains(q, StringComparison.OrdinalIgnoreCase) ||
                    x.FullName.ToLowerInvariant().Contains(q) ||
                    x.LicenseNo.ToLowerInvariant().Contains(q) ||
                    x.ViriyahAgentCode.ToLowerInvariant().Contains(q) ||
                    x.BranchName.ToLowerInvariant().Contains(q) ||
                    x.Phone.Contains(q, StringComparison.OrdinalIgnoreCase)
                ).ToList();
            }

            var summary = new
            {
                totalAtRisk = allItems.Count,
                expiredCount = allItems.Count(x => x.DaysUntilExpiry < 0),
                urgent30Count = allItems.Count(x => x.DaysUntilExpiry >= 0 && x.DaysUntilExpiry <= 30),
                warn60Count = allItems.Count(x => x.DaysUntilExpiry > 30 && x.DaysUntilExpiry <= 60),
                watch90Count = allItems.Count(x => x.DaysUntilExpiry > 60 && x.DaysUntilExpiry <= 90),
                unregisteredCount = allItems.Count(x => !x.IsRegisteredUpcoming),
                incompleteRenew4Count = allItems.Count(x => x.IsRenew4 && !x.IsRenew4Complete),
                windowDays = clampedWindow
            };

            var rf = (riskFilter ?? "all").Trim().ToLowerInvariant();
            IEnumerable<ExpiryRadarItemDto> filteredItems = allItems;
            filteredItems = rf switch
            {
                "expired" => filteredItems.Where(x => x.DaysUntilExpiry < 0),
                "urgent_30" => filteredItems.Where(x => x.DaysUntilExpiry >= 0 && x.DaysUntilExpiry <= 30),
                "warn_60" => filteredItems.Where(x => x.DaysUntilExpiry > 30 && x.DaysUntilExpiry <= 60),
                "watch_90" => filteredItems.Where(x => x.DaysUntilExpiry > 60 && x.DaysUntilExpiry <= 90),
                "unregistered" => filteredItems.Where(x => !x.IsRegisteredUpcoming),
                "incomplete_renew4" => filteredItems.Where(x => x.IsRenew4 && !x.IsRenew4Complete),
                _ => filteredItems
            };

            var finalItems = filteredItems
                .OrderBy(x => x.DaysUntilExpiry)
                .ThenBy(x => x.BranchName)
                .ToList();

            return (
                finalItems,
                summary,
                allRegions.Select(r => (object)new { r.Id, r.Name }).ToList(),
                scopedBranches.Select(b => (object)new { b.Id, b.Name, b.RegionId }).ToList()
            );
        }

        [HttpGet("expiry-radar")]
        public async Task<IActionResult> GetExpiryRadar(
            [FromQuery] int windowDays = 90,
            [FromQuery] int? regionId = null,
            [FromQuery] int? branchId = null,
            [FromQuery] string riskFilter = "all",
            [FromQuery] string? search = null)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงตรวจสอบติดตามใบอนุญาตใกล้หมดอายุ" });
            }

            var (items, summary, regions, branches) = await BuildExpiryRadarDataAsync(caller, windowDays, regionId, branchId, riskFilter, search);
            return Ok(new { summary, regions, branches, items });
        }

        [HttpGet("expiry-radar/export")]
        public async Task<IActionResult> ExportExpiryRadar(
            [FromQuery] int windowDays = 90,
            [FromQuery] int? regionId = null,
            [FromQuery] int? branchId = null,
            [FromQuery] string riskFilter = "all",
            [FromQuery] string? search = null,
            [FromQuery] string format = "xlsx")
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ส่งออกข้อมูลตรวจสอบใบอนุญาต" });
            }

            var (items, _, _, _) = await BuildExpiryRadarDataAsync(caller, windowDays, regionId, branchId, riskFilter, search);
            bool isCsv = string.Equals(format?.Trim(), "csv", StringComparison.OrdinalIgnoreCase);
            string stamp = DateTime.Now.ToString("yyyyMMdd_HHmm");
            string fileName = isCsv ? $"Branch_Expiry_Radar_{stamp}.csv" : $"Branch_Expiry_Radar_{stamp}.xlsx";
            string branchScope = caller.IsBranchScoped
                ? string.Join(",", caller.AllowedBranchIds)
                : (branchId?.ToString() ?? "ALL");

            await ExportTrackingController.RecordExportLogAsync(
                _context,
                HttpContext,
                caller,
                reportSource: "branch_expiry_radar",
                reportTitle: "ตรวจสอบติดตามใบอนุญาตใกล้หมดอายุ (Branch Expiry Radar)",
                fileFormat: isCsv ? "csv" : "xlsx",
                fileName: fileName,
                rowCount: items.Count,
                columnMode: "standard",
                filterCriteria: new { windowDays, regionId, branchId, riskFilter, search },
                filterSummary: $"ช่วงวัน={windowDays} | สถานะ={riskFilter}",
                branchScope: branchScope);

            var headers = new[]
            {
                "ลำดับ", "เลขประจำตัวประชาชน", "ชื่อ-นามสกุล", "รหัสตัวแทนวิริยะ", "สาขา", "ภาค",
                "โทรศัพท์", "LINE ID", "เลขที่ใบอนุญาต", "ประเภทใบอนุญาต", "วันหมดอายุใบอนุญาต",
                "คงเหลือ (วัน)", "ระดับความเร่งด่วน", "ลงทะเบียนรอบถัดไป", "วันที่อบรมที่ลงไว้",
                "ตนว.4", "ชั่วโมงสะสม", "ชั่วโมงเป้าหมาย", "ยังขาด (ชม.)", "คำแนะนำในการติดตาม"
            };

            if (isCsv)
            {
                var sb = new StringBuilder();
                sb.AppendLine(string.Join(",", headers.Select(CsvEscape)));
                int seq = 1;
                foreach (var it in items)
                {
                    var cols = new[]
                    {
                        seq++.ToString(CultureInfo.InvariantCulture),
                        $"=\"{it.NationId}\"",
                        it.FullName,
                        it.ViriyahAgentCode,
                        it.BranchName,
                        it.RegionName,
                        $"=\"{it.Phone}\"",
                        it.LineId,
                        it.LicenseNo,
                        it.LicenseType,
                        it.LicenseExpiryDate,
                        it.DaysUntilExpiry.ToString(CultureInfo.InvariantCulture),
                        it.UrgencyLabel,
                        it.IsRegisteredUpcoming ? "ลงทะเบียนแล้ว" : "ยังไม่ลงทะเบียน",
                        it.UpcomingTrainingDate,
                        it.IsRenew4 ? "ตนว.4" : "-",
                        it.IsRenew4 ? it.PassedHours.ToString("0.#", CultureInfo.InvariantCulture) : "-",
                        it.IsRenew4 ? it.TargetHours.ToString("0.#", CultureInfo.InvariantCulture) : "-",
                        it.IsRenew4 ? it.RemainingHours.ToString("0.#", CultureInfo.InvariantCulture) : "-",
                        it.RecommendedAction
                    };
                    sb.AppendLine(string.Join(",", cols.Select(CsvEscape)));
                }
                var bom = new UTF8Encoding(encoderShouldEmitUTF8Identifier: true);
                return File(bom.GetBytes(sb.ToString()), "text/csv; charset=utf-8", fileName);
            }

            using var wb = new XLWorkbook();
            var ws = wb.Worksheets.Add("ExpiryRadar");
            for (int c = 0; c < headers.Length; c++)
            {
                var cell = ws.Cell(1, c + 1);
                cell.Value = headers[c];
                cell.Style.Font.Bold = true;
                cell.Style.Fill.BackgroundColor = XLColor.FromHtml("#0033A0");
                cell.Style.Font.FontColor = XLColor.White;
            }

            for (int r = 0; r < items.Count; r++)
            {
                var it = items[r];
                int rowNum = r + 2;
                ws.Cell(rowNum, 1).Value = r + 1;
                ws.Cell(rowNum, 2).SetValue(XLCellValue.FromObject(it.NationId)).Style.NumberFormat.Format = "@";
                ws.Cell(rowNum, 3).Value = it.FullName;
                ws.Cell(rowNum, 4).SetValue(XLCellValue.FromObject(it.ViriyahAgentCode)).Style.NumberFormat.Format = "@";
                ws.Cell(rowNum, 5).Value = it.BranchName;
                ws.Cell(rowNum, 6).Value = it.RegionName;
                ws.Cell(rowNum, 7).SetValue(XLCellValue.FromObject(it.Phone)).Style.NumberFormat.Format = "@";
                ws.Cell(rowNum, 8).Value = it.LineId;
                ws.Cell(rowNum, 9).SetValue(XLCellValue.FromObject(it.LicenseNo)).Style.NumberFormat.Format = "@";
                ws.Cell(rowNum, 10).Value = it.LicenseType;
                ws.Cell(rowNum, 11).Value = it.LicenseExpiryDate;
                ws.Cell(rowNum, 12).Value = it.DaysUntilExpiry;
                ws.Cell(rowNum, 13).Value = it.UrgencyLabel;
                ws.Cell(rowNum, 14).Value = it.IsRegisteredUpcoming ? "ลงทะเบียนแล้ว" : "ยังไม่ลงทะเบียน";
                ws.Cell(rowNum, 15).Value = it.UpcomingTrainingDate;
                ws.Cell(rowNum, 16).Value = it.IsRenew4 ? "ตนว.4" : "-";
                ws.Cell(rowNum, 17).Value = it.IsRenew4 ? it.PassedHours : 0;
                ws.Cell(rowNum, 18).Value = it.IsRenew4 ? it.TargetHours : 0;
                ws.Cell(rowNum, 19).Value = it.IsRenew4 ? it.RemainingHours : 0;
                ws.Cell(rowNum, 20).Value = it.RecommendedAction;
            }
            ws.Columns().AdjustToContents();

            using var ms = new MemoryStream();
            wb.SaveAs(ms);
            return File(ms.ToArray(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fileName);
        }
    }
}
