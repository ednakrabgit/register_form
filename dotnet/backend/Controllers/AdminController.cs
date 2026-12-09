using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using backend.Repositories;
using backend.Models;
using backend.Data;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text.Json;

namespace backend.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    // [Authorize(Roles = "Admin,Viewer")] // Uncomment when JWT is fully set up in Program.cs
    public class AdminController : ControllerBase
    {
        private readonly IRegisterRepository _repository;

        public AdminController(IRegisterRepository repository)
        {
            _repository = repository;
        }

        private (string? Role, string? Username, string? NationId, string? Email) GetCallerInfo(AppDbContext context)
        {
            var authHeader = Request.Headers["Authorization"].FirstOrDefault();
            if (string.IsNullOrEmpty(authHeader) || !authHeader.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            {
                return (null, null, null, null);
            }

            var tokenStr = authHeader.Substring("Bearer ".Length).Trim();
            try
            {
                var handler = new JwtSecurityTokenHandler();
                if (handler.CanReadToken(tokenStr))
                {
                    var jwt = handler.ReadJwtToken(tokenStr);
                    var role = jwt.Claims.FirstOrDefault(c => c.Type == ClaimTypes.Role || c.Type == "role")?.Value;
                    var username = jwt.Claims.FirstOrDefault(c => c.Type == ClaimTypes.Name || c.Type == "unique_name")?.Value;
                    var nationId = jwt.Claims.FirstOrDefault(c => c.Type == "NationId" || c.Type == "nationId")?.Value;
                    var email = jwt.Claims.FirstOrDefault(c => c.Type == ClaimTypes.Email || c.Type == "email")?.Value;

                    if (string.IsNullOrEmpty(nationId) && !string.IsNullOrEmpty(username))
                    {
                        var user = context.Users.FirstOrDefault(u => u.Username == username);
                        if (user != null)
                        {
                            nationId = user.NationId;
                            email = user.Email ?? email;
                            role = user.Role ?? role;
                        }
                    }

                    return (role, username, nationId, email);
                }
            }
            catch { }

            return (null, null, null, null);
        }

        [HttpGet("dashboard-stats")]
        public async Task<IActionResult> GetDashboardStats(
            [FromServices] AppDbContext context,
            [FromQuery] string? trendStartDate = null,
            [FromQuery] string? trendEndDate = null,
            [FromQuery] string? courseStartDate = null,
            [FromQuery] string? courseEndDate = null)
        {
            try
            {
                var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, context);
                HashSet<string>? allowedNationIds = null;
                if (caller.IsBranchScoped)
                {
                    allowedNationIds = await backend.Common.BranchScopeHelper.GetAllowedNationIdsAsync(context, caller.AllowedBranchIds);
                }

                var personsBaseQuery = context.Persons.AsNoTracking().AsQueryable();
                var regsBaseQuery = context.PersonRegistrations.AsNoTracking().AsQueryable();
                var licensesBaseQuery = context.PersonLicenses.AsNoTracking().AsQueryable();

                if (allowedNationIds != null)
                {
                    personsBaseQuery = personsBaseQuery.Where(p => p.NationId != null && allowedNationIds.Contains(p.NationId));
                    regsBaseQuery = regsBaseQuery.Where(r => r.NationId != null && allowedNationIds.Contains(r.NationId));
                    licensesBaseQuery = licensesBaseQuery.Where(l => l.NationId != null && allowedNationIds.Contains(l.NationId));
                }

                var totalApplicants = await personsBaseQuery.CountAsync();
                
                var today = DateTime.UtcNow.Date;
                var tomorrow = today.AddDays(1);
                var startOfMonth = new DateTime(today.Year, today.Month, 1);

                // Today registrations
                var todayApplicants = await regsBaseQuery
                    .Where(r => r.start_time != null && r.start_time.Value >= today && r.start_time.Value < tomorrow)
                    .Select(r => r.NationId)
                    .Distinct()
                    .CountAsync();

                var thisMonthApplicants = await regsBaseQuery
                    .Where(r => r.start_time != null && r.start_time.Value >= startOfMonth)
                    .Select(r => r.NationId)
                    .Distinct()
                    .CountAsync();

                var confirmedCount = await regsBaseQuery
                    .Where(r => r.confirmed == true)
                    .Select(r => r.NationId)
                    .Distinct()
                    .CountAsync();

                var pendingCount = totalApplicants - confirmedCount;
                if (pendingCount < 0) pendingCount = 0;

                // License Type Breakdown
                var agentCount = await licensesBaseQuery
                    .Where(l => l.CourseType != null && (l.CourseType.ToLower().Contains("agent") || l.CourseType.Contains("ตัวแทน")))
                    .Select(l => l.NationId)
                    .Distinct()
                    .CountAsync();

                var brokerCount = await licensesBaseQuery
                    .Where(l => l.CourseType != null && (l.CourseType.ToLower().Contains("broker") || l.CourseType.Contains("นายหน้า")))
                    .Select(l => l.NationId)
                    .Distinct()
                    .CountAsync();

                // Course & Subject Distribution (สัดส่วนแยกตามวิชา / หลักสูตร พร้อม Filter ช่วงวันที่)
                var renewBasics = await context.RenewBasics.ToListAsync();
                var basicDict = renewBasics.ToDictionary(b => b.Id, b => b.CourseName ?? $"หลักสูตร {b.Id}");

                var renewOthers = await context.RenewOthers.ToListAsync();
                var renewCourses = await context.RenewCourses.ToListAsync();
                var renewPillars = await context.RenewPillars.ToListAsync();
                var renewDates = await context.RenewDates.ToListAsync();

                var allPersonCourses = await context.PersonCourses.AsNoTracking().ToListAsync();
                if (allowedNationIds != null)
                {
                    allPersonCourses = allPersonCourses.Where(pc => pc.NationId != null && allowedNationIds.Contains(pc.NationId)).ToList();
                }
                
                // Filter by Course Date Range if specified
                int baseApplicantsForPercentage = totalApplicants;
                if (DateTime.TryParse(courseStartDate, out var cStart) && DateTime.TryParse(courseEndDate, out var cEnd))
                {
                    cStart = cStart.Date;
                    var cEndNext = cEnd.Date.AddDays(1);
                    var filteredNations = await regsBaseQuery
                        .Where(r => r.start_time != null && r.start_time.Value >= cStart && r.start_time.Value < cEndNext)
                        .Select(r => r.NationId)
                        .Distinct()
                        .ToListAsync();

                    allPersonCourses = allPersonCourses.Where(pc => filteredNations.Contains(pc.NationId)).ToList();
                    baseApplicantsForPercentage = filteredNations.Count;
                }

                var subjectGroups = new Dictionary<string, (string Name, HashSet<string> Nations)>();

                foreach (var pc in allPersonCourses)
                {
                    if (string.IsNullOrEmpty(pc.NationId)) continue;
                    string? sKey = null;
                    string? sName = null;

                    if (pc.RenewOtherId.HasValue)
                    {
                        sKey = $"subj_{pc.RenewOtherId.Value}";
                        var ro = renewOthers.FirstOrDefault(x => x.Id == pc.RenewOtherId.Value);
                        if (ro != null)
                        {
                            var sObj = renewCourses.FirstOrDefault(c => c.Id == ro.SubjectId);
                            var pObj = renewPillars.FirstOrDefault(p => p.Id == ro.PillarId);
                            sName = !string.IsNullOrEmpty(pObj?.Name) ? $"[{pObj.Name}] {sObj?.Name ?? $"วิชา {ro.SubjectId}"}" : (sObj?.Name ?? $"วิชา {ro.SubjectId}");
                        }
                        else
                        {
                            var sObj = renewCourses.FirstOrDefault(c => c.Id == pc.RenewOtherId.Value);
                            sName = sObj?.Name ?? $"วิชาที่ {pc.RenewOtherId.Value}";
                        }
                    }
                    else if (pc.CourseId.HasValue)
                    {
                        sKey = $"course_{pc.CourseId.Value}";
                        if (basicDict.ContainsKey(pc.CourseId.Value))
                        {
                            sName = basicDict[pc.CourseId.Value];
                        }
                        else
                        {
                            var sObj = renewCourses.FirstOrDefault(c => c.Id == pc.CourseId.Value);
                            sName = sObj?.Name ?? $"หลักสูตรที่ {pc.CourseId.Value}";
                        }
                    }
                    else if (pc.CourseDateId.HasValue)
                    {
                        sKey = $"date_{pc.CourseDateId.Value}";
                        sName = renewDates.FirstOrDefault(d => d.Id == pc.CourseDateId.Value)?.CourseDateDisplay ?? $"รอบอบรม {pc.CourseDateId.Value}";
                    }

                    if (!string.IsNullOrEmpty(sKey) && !string.IsNullOrEmpty(sName))
                    {
                        if (!subjectGroups.ContainsKey(sKey))
                        {
                            subjectGroups[sKey] = (sName, new HashSet<string>());
                        }
                        subjectGroups[sKey].Nations.Add(pc.NationId);
                    }
                }

                var courseDistribution = subjectGroups.Select(sg => new
                {
                    courseId = sg.Key,
                    courseName = sg.Value.Name,
                    count = sg.Value.Nations.Count,
                    percentage = baseApplicantsForPercentage > 0 ? Math.Round((double)sg.Value.Nations.Count * 100 / baseApplicantsForPercentage, 1) : 0
                }).OrderByDescending(x => x.count).ToList();

                // Daily Trend (รองรับการเลือกช่วงวันที่ และ Scroll เลื่อนดู)
                DateTime tStart = today.AddDays(-29);
                DateTime tEnd = today;

                if (DateTime.TryParse(trendStartDate, out var parsedTStart)) tStart = parsedTStart.Date;
                if (DateTime.TryParse(trendEndDate, out var parsedTEnd)) tEnd = parsedTEnd.Date;

                if (tEnd < tStart)
                {
                    var temp = tStart;
                    tStart = tEnd;
                    tEnd = temp;
                }

                // Max 180 days range
                if ((tEnd - tStart).TotalDays > 180)
                {
                    tStart = tEnd.AddDays(-180);
                }

                var daysCount = (int)(tEnd - tStart).TotalDays + 1;
                var daysList = Enumerable.Range(0, daysCount)
                    .Select(i => tStart.AddDays(i))
                    .ToList();

                var tEndNext = tEnd.AddDays(1);
                var regDatesRaw = await regsBaseQuery
                    .Where(r => r.start_time != null && r.start_time.Value >= tStart && r.start_time.Value < tEndNext)
                    .Select(r => new { r.NationId, Date = r.start_time!.Value.Date })
                    .ToListAsync();

                var thaiMonths = new[] { "", "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค." };

                var dailyTrend = daysList.Select(d => {
                    var count = regDatesRaw.Where(r => r.Date == d).Select(r => r.NationId).Distinct().Count();
                    var label = $"{d.Day} {thaiMonths[d.Month]}";
                    return new {
                        Date = d.ToString("yyyy-MM-dd"),
                        Label = label,
                        Count = count
                    };
                }).ToList();

                // Recent Registrations (latest 7)
                var recentRegs = await regsBaseQuery
                    .Where(r => r.start_time != null)
                    .OrderByDescending(r => r.start_time)
                    .Take(20)
                    .ToListAsync();

                var recentNationIds = recentRegs.Select(r => r.NationId).Where(n => !string.IsNullOrEmpty(n)).Distinct().Take(7).ToList();

                var recentPersons = await context.Persons
                    .Where(p => recentNationIds.Contains(p.NationId))
                    .ToListAsync();

                var recentCourses = await context.PersonCourses
                    .Where(c => recentNationIds.Contains(c.NationId))
                    .ToListAsync();

                var recentRegistrations = recentNationIds.Select(nid => {
                    var p = recentPersons.FirstOrDefault(x => x.NationId == nid);
                    var reg = recentRegs.FirstOrDefault(r => r.NationId == nid);
                    var crs = recentCourses.Where(c => c.NationId == nid).OrderByDescending(c => c.PersonCourseId).FirstOrDefault();
                    string? cName = null;
                    if (crs?.RenewOtherId.HasValue == true)
                    {
                        var ro = renewOthers.FirstOrDefault(x => x.Id == crs.RenewOtherId.Value);
                        if (ro != null)
                        {
                            var sObj = renewCourses.FirstOrDefault(c => c.Id == ro.SubjectId);
                            var pObj = renewPillars.FirstOrDefault(p => p.Id == ro.PillarId);
                            cName = !string.IsNullOrEmpty(pObj?.Name) ? $"[{pObj.Name}] {sObj?.Name ?? $"วิชา {ro.SubjectId}"}" : (sObj?.Name ?? $"วิชา {ro.SubjectId}");
                        }
                        else
                        {
                            var sObj = renewCourses.FirstOrDefault(c => c.Id == crs.RenewOtherId.Value);
                            cName = sObj?.Name ?? $"วิชาที่ {crs.RenewOtherId.Value}";
                        }
                    }
                    else if (crs?.CourseId.HasValue == true && basicDict.ContainsKey(crs.CourseId.Value))
                    {
                        cName = basicDict[crs.CourseId.Value];
                    }

                    return new {
                        NationId = nid,
                        Name = p != null ? $"{p.FirstNameTh} {p.LastNameTh}".Trim() : "-",
                        CourseName = cName ?? "ไม่ระบุหลักสูตร/วิชา",
                        Date = reg?.start_time?.ToString("yyyy-MM-dd HH:mm") ?? "-",
                        Confirmed = reg?.confirmed ?? false,
                        Phone = p?.PhoneOtp ?? "-"
                    };
                }).ToList();

            // Training Results Analytics from trn_training_result
            var rawTrainingResults = await context.TrainingResults.AsNoTracking().ToListAsync();
            if (allowedNationIds != null)
            {
                rawTrainingResults = rawTrainingResults
                    .Where(r => r.NationId != null && allowedNationIds.Contains(r.NationId))
                    .ToList();
            }
            // Deduplicate per trainee per file/course to guarantee no duplicate counting
            var trainingResults = rawTrainingResults
                .GroupBy(r => new { r.NationId, r.ImportFileName })
                .Select(g => g.OrderByDescending(r => r.Id).First())
                .ToList();
            var totalTrainingRecords = trainingResults.Count;
            var passedResults = trainingResults.Where(r => IsTrainingPassed(r.TrainingStatus)).ToList();
            var failedResults = trainingResults.Where(r => !IsTrainingPassed(r.TrainingStatus)).ToList();
            var totalPassedCount = passedResults.Count;
            var totalFailedCount = failedResults.Count;
            var overallPassRate = totalTrainingRecords > 0 ? Math.Round((double)totalPassedCount * 100 / totalTrainingRecords, 1) : 0;
            var totalUniquePassedTrainees = passedResults.Select(r => r.NationId).Where(n => !string.IsNullOrEmpty(n)).Distinct().Count();
            var totalUniqueTrainingTrainees = trainingResults.Select(r => r.NationId).Where(n => !string.IsNullOrEmpty(n)).Distinct().Count();
            var mismatchCount = trainingResults.Count(r => r.IsDataMismatch == "Y");

            var thaiMonthNames = new[] {
                "", "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
                "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
            };

            // Group by Course Code + Course Name + Training Date Display (วิชาไหนที่ลงวันไหนผ่าน)
            var courseDateCompletion = trainingResults
                .GroupBy(r => new {
                    CourseCode = r.TrainingCourseCode ?? "UNKNOWN",
                    CourseName = r.TrainingCourseName ?? "-",
                    DateDisplay = backend.Services.TrainingImportService.NormalizeToStartDate(r.TrainingCourseName, r.TrainingDateDisplay ?? "-")
                })
                .Select(g => {
                    var total = g.Count();
                    var passed = g.Count(r => IsTrainingPassed(r.TrainingStatus));
                    var failed = g.Count(r => !IsTrainingPassed(r.TrainingStatus));
                    var rate = total > 0 ? Math.Round((double)passed * 100 / total, 1) : 0;

                    int yearNum = 0;
                    int monthNum = 0;
                    int dayNum = 0;
                    string yearDisplay = "ไม่ระบุปี";
                    string monthDisplay = "ไม่ระบุเดือน";
                    string dStr = (g.Key.DateDisplay ?? "").Trim();
                    if (!string.IsNullOrEmpty(dStr) && dStr.Contains('/'))
                    {
                        var parts = dStr.Split('/');
                        if (parts.Length == 3)
                        {
                            int.TryParse(parts[0], out dayNum);
                            int.TryParse(parts[1], out monthNum);
                            int.TryParse(parts[2], out yearNum);
                            if (yearNum > 0) yearDisplay = yearNum > 2400 ? $"พ.ศ. {yearNum}" : $"ค.ศ. {yearNum}";
                            if (monthNum >= 1 && monthNum <= 12) monthDisplay = thaiMonthNames[monthNum];
                        }
                    }
                    else if (!string.IsNullOrEmpty(dStr) && dStr.Contains('-'))
                    {
                        var parts = dStr.Split('-');
                        if (parts.Length == 3)
                        {
                            int.TryParse(parts[0], out yearNum);
                            int.TryParse(parts[1], out monthNum);
                            int.TryParse(parts[2], out dayNum);
                            if (yearNum > 0) yearDisplay = yearNum > 2400 ? $"พ.ศ. {yearNum}" : $"ค.ศ. {yearNum}";
                            if (monthNum >= 1 && monthNum <= 12) monthDisplay = thaiMonthNames[monthNum];
                        }
                    }
                    int dateSortKey = yearNum * 10000 + monthNum * 100 + dayNum;
                    var realSubjectName = g
                        .Select(r => r.SubjectNames)
                        .FirstOrDefault(s => !string.IsNullOrWhiteSpace(s) && s != "-") 
                        ?? g.Key.CourseName;

                    return new {
                        courseCode = g.Key.CourseCode,
                        courseName = g.Key.CourseName,
                        realSubjectName = realSubjectName,
                        trainingDate = g.Key.DateDisplay,
                        yearNum = yearNum,
                        monthNum = monthNum,
                        dayNum = dayNum,
                        yearDisplay = yearDisplay,
                        monthDisplay = monthDisplay,
                        dateSortKey = dateSortKey,
                        totalEnrolled = total,
                        passedCount = passed,
                        failedCount = failed,
                        passRatePercent = rate,
                        mismatchCount = g.Count(r => r.IsDataMismatch == "Y"),
                        lastStampDate = g.Max(r => r.StampDate).ToString("yyyy-MM-dd HH:mm")
                    };
                })
                .OrderByDescending(x => x.dateSortKey)
                .ThenBy(x => x.courseCode)
                .ToList();

            // Recent 15 Training Results with Trainee Details
            var recentTrainingStamps = trainingResults
                .OrderByDescending(r => r.StampDate)
                .Take(15)
                .Select(r => new {
                    id = r.Id,
                    nationId = r.NationId,
                    traineeName = !string.IsNullOrEmpty(r.VerifiedFirstNameTh) 
                        ? $"{r.VerifiedTitleTh}{r.VerifiedFirstNameTh} {r.VerifiedLastNameTh}".Trim()
                        : "-",
                    licenseNo = r.VerifiedLicenseNo ?? r.OriginalLicenseNo ?? "-",
                    courseCode = r.TrainingCourseCode ?? "-",
                    courseName = r.TrainingCourseName ?? "-",
                    trainingDate = r.TrainingDateDisplay ?? "-",
                    trainingStatus = r.TrainingStatus ?? "-",
                    isPassed = IsTrainingPassed(r.TrainingStatus),
                    progressPercent = r.ProgressPercent ?? "-",
                    scorePercent = r.ScorePercent ?? "-",
                    stampDate = r.StampDate.ToString("yyyy-MM-dd HH:mm"),
                    isMismatch = r.IsDataMismatch == "Y"
                })
                .ToList();

            // 2-Perspective Course & Multi-Round Analytics (สรุปรายวิชา และ เจาะลึกรายรอบ)
            var courseHierarchyAnalytics = trainingResults
                .GroupBy(r => {
                    var name = !string.IsNullOrWhiteSpace(r.TrainingCourseName) ? r.TrainingCourseName.Trim() : (r.TrainingCourseCode ?? "ไม่ระบุวิชา");
                    return name;
                })
                .Select(cg => {
                    var courseName = cg.Key;
                    var realSubjectName = cg
                        .Select(r => r.SubjectNames)
                        .FirstOrDefault(s => !string.IsNullOrWhiteSpace(s) && s != "-") 
                        ?? courseName;
                    var courseCodes = cg.Select(r => r.TrainingCourseCode).Where(c => !string.IsNullOrEmpty(c)).Distinct().ToList();
                    var courseCodeDisplay = string.Join(", ", courseCodes);
                    
                    var totalEnrolled = cg.Count();
                    var totalPassed = cg.Count(r => IsTrainingPassed(r.TrainingStatus));
                    var totalFailed = cg.Count(r => !IsTrainingPassed(r.TrainingStatus));
                    var overallPassRate = totalEnrolled > 0 ? Math.Round((double)totalPassed * 100 / totalEnrolled, 1) : 0;

                    // Group by Training Date (Rounds)
                    var rounds = cg
                        .GroupBy(r => r.TrainingDateDisplay ?? "-")
                        .Select((rg, rIdx) => {
                            var rEnrolled = rg.Count();
                            var rPassed = rg.Count(r => IsTrainingPassed(r.TrainingStatus));
                            var rFailed = rg.Count(r => !IsTrainingPassed(r.TrainingStatus));
                            var rPassRate = rEnrolled > 0 ? Math.Round((double)rPassed * 100 / rEnrolled, 1) : 0;
                            var rCodes = string.Join(", ", rg.Select(r => r.TrainingCourseCode).Where(c => !string.IsNullOrEmpty(c)).Distinct());
                            var rRealSubjectName = rg
                                .Select(r => r.SubjectNames)
                                .FirstOrDefault(s => !string.IsNullOrWhiteSpace(s) && s != "-") 
                                ?? realSubjectName;

                            return new {
                                roundDate = rg.Key,
                                courseCodes = rCodes,
                                realSubjectName = rRealSubjectName,
                                enrolledCount = rEnrolled,
                                passedCount = rPassed,
                                failedCount = rFailed,
                                passRatePercent = rPassRate,
                                lastStampDate = rg.Max(r => r.StampDate).ToString("yyyy-MM-dd HH:mm"),
                                mismatchCount = rg.Count(r => r.IsDataMismatch == "Y")
                            };
                        })
                        .OrderBy(r => r.roundDate)
                        .ToList();

                    var distinctDates = rounds
                        .Select(r => r.roundDate)
                        .Where(d => !string.IsNullOrEmpty(d) && d != "-")
                        .Distinct()
                        .ToList();
                    var trainingDateDisplay = distinctDates.Count > 0 
                        ? string.Join(", ", distinctDates) 
                        : (cg.Select(r => r.TrainingDateDisplay).FirstOrDefault(d => !string.IsNullOrEmpty(d)) ?? "-");

                    return new {
                        courseName,
                        realSubjectName,
                        courseCode = courseCodeDisplay,
                        courseCodes,
                        trainingDateDisplay,
                        trainingDates = distinctDates,
                        totalRounds = rounds.Count,
                        totalEnrolled,
                        totalPassed,
                        totalFailed,
                        overallPassRate,
                        rounds
                    };
                })
                .OrderByDescending(c => c.totalEnrolled)
                .ThenByDescending(c => c.totalPassed)
                .ToList();

            // Registration & System Matching Analytics (วิชาและผู้สมัครที่ยังไม่ประทับ / ยังไม่ผ่าน)
            var rawPersonCourses = await context.PersonCourses.AsNoTracking().ToListAsync();
            var allTrainings5y = await context.PersonTrainings5y.AsNoTracking().ToListAsync();
            if (allowedNationIds != null)
            {
                rawPersonCourses = rawPersonCourses.Where(pc => pc.NationId != null && allowedNationIds.Contains(pc.NationId)).ToList();
                allTrainings5y = allTrainings5y.Where(t => t.NationId != null && allowedNationIds.Contains(t.NationId)).ToList();
            }
            var allCurriculums = await context.CourseCurriculums.ToListAsync();
            var roSubjectDict = renewOthers.ToDictionary(ro => ro.Id, ro => ro.SubjectId);
            var train5yByNation = allTrainings5y
                .Where(t => !string.IsNullOrEmpty(t.NationId) && t.CourseId.HasValue)
                .GroupBy(t => t.NationId!)
                .ToDictionary(g => g.Key, g => g.Select(x => x.CourseId!.Value).ToHashSet());

            var passedStampsByNation = trainingResults
                .Where(tr => !string.IsNullOrEmpty(tr.NationId) && IsTrainingPassed(tr.TrainingStatus))
                .GroupBy(tr => tr.NationId!)
                .ToDictionary(g => g.Key, g => g.ToList());

            var stampedSubjectsByNation = new Dictionary<string, HashSet<int>>();
            foreach (var tr in trainingResults.Where(r => IsTrainingPassed(r.TrainingStatus) && !string.IsNullOrEmpty(r.NationId)))
            {
                if (!stampedSubjectsByNation.TryGetValue(tr.NationId!, out var subSet))
                {
                    subSet = new HashSet<int>();
                    stampedSubjectsByNation[tr.NationId!] = subSet;
                }

                var matchedIds = backend.Services.TrainingImportService.MatchRenewCourseIds(tr.TrainingCourseCode, tr.SubjectNames, tr.TrainingCourseName, renewCourses, allCurriculums);
                foreach (var id in matchedIds)
                {
                    subSet.Add(id);
                }
            }

            int totalRegisteredCourses = 0;
            int passedRegisteredCourses = 0;
            int unstampedRegisteredCourses = 0;

            var traineeCourseStatus = new Dictionary<string, (int total, int passed)>();

            foreach (var pc in rawPersonCourses)
            {
                if (string.IsNullOrEmpty(pc.NationId)) continue;
                bool isRenew4 = (pc.CourseId == 9 || pc.CourseId == 10) || pc.RenewOtherId.HasValue;
                if (isRenew4 && !pc.RenewOtherId.HasValue)
                {
                    // Skip parent category header
                    continue;
                }

                totalRegisteredCourses++;
                bool isPassed = false;
                if (isRenew4 && pc.RenewOtherId.HasValue && roSubjectDict.TryGetValue(pc.RenewOtherId.Value, out var sid))
                {
                    bool passedFromStamps = stampedSubjectsByNation.TryGetValue(pc.NationId, out var sSubIds) && sSubIds.Contains(sid);
                    bool passedFrom5y = train5yByNation.TryGetValue(pc.NationId, out var passedSubIds) && passedSubIds.Contains(sid);
                    if (passedFromStamps || passedFrom5y)
                    {
                        isPassed = true;
                    }
                }
                else
                {
                    if (pc.CourseId.HasValue && basicDict.TryGetValue(pc.CourseId.Value, out var basicName))
                    {
                        if (passedStampsByNation.TryGetValue(pc.NationId, out var pStamps) &&
                            pStamps.Any(tr => IsBasicCourseMatch(pc.CourseId.Value, basicName, tr.TrainingCourseName ?? "", tr.TrainingCourseCode ?? "")))
                        {
                            isPassed = true;
                        }
                    }
                }

                if (isPassed) passedRegisteredCourses++;
                else unstampedRegisteredCourses++;

                if (!traineeCourseStatus.TryGetValue(pc.NationId, out var cur))
                {
                    cur = (0, 0);
                }
                traineeCourseStatus[pc.NationId] = (cur.total + 1, cur.passed + (isPassed ? 1 : 0));
            }

            int fullyPassedApplicants = traineeCourseStatus.Values.Count(v => v.passed >= v.total && v.total > 0);
            int incompleteApplicants = traineeCourseStatus.Values.Count(v => v.passed < v.total) + Math.Max(0, totalApplicants - traineeCourseStatus.Count);
            double coursePassRate = totalRegisteredCourses > 0 ? Math.Round((double)passedRegisteredCourses * 100 / totalRegisteredCourses, 1) : 0;

            var trainingOverview = new
            {
                // Stamp-level metrics (ผลจากการนำเข้า Excel)
                totalTrainingRecords,
                totalPassedCount,
                totalFailedCount,
                overallPassRate,
                totalUniquePassedTrainees,
                totalUniqueTrainingTrainees,
                mismatchCount,
                totalCourseDateRounds = courseDateCompletion.Count,
                totalCoursesCount = courseHierarchyAnalytics.Count,

                // Course & Registration Level Metrics (วิชาที่ลงทะเบียนในระบบ & รายการที่ยังไม่ประทับ)
                totalRegisteredCourses,
                passedRegisteredCourses,
                unstampedRegisteredCourses,
                coursePassRate,
                totalApplicants,
                fullyPassedApplicants,
                incompleteApplicants
            };

                var allowedBranchDetails = caller.IsBranchScoped
                    ? await backend.Common.BranchScopeHelper.GetBranchDetailsAsync(context, caller.AllowedBranchIds)
                    : new List<object>();

                return Ok(new
                {
                    totalApplicants,
                    todayApplicants,
                    thisMonthApplicants,
                    confirmedCount,
                    pendingCount,
                    agentCount,
                    brokerCount,
                    courseDistribution,
                    dailyTrend,
                    recentRegistrations,
                    trainingOverview,
                    courseDateCompletion,
                    courseHierarchyAnalytics,
                    recentTrainingStamps,
                    branchScope = new
                    {
                        isBranchScoped = caller.IsBranchScoped,
                        allowedBranchIds = caller.AllowedBranchIds.OrderBy(x => x).ToList(),
                        allowedBranches = allowedBranchDetails
                    }
                });
            }
            catch (Exception ex)
            {
                Serilog.Log.Error(ex, "Error in GetDashboardStats: {Message}", ex.Message);
                return StatusCode(500, new { message = "Error loading dashboard stats: " + ex.Message });
            }
        }

        [HttpGet("trainee-training-status")]
        public async Task<IActionResult> GetTraineeTrainingStatus(
            [FromServices] AppDbContext context,
            [FromQuery] string? search = null)
        {
            if (string.IsNullOrWhiteSpace(search))
            {
                return Ok(new List<object>());
            }

            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, context);
            HashSet<string>? allowedNationIds = null;
            if (caller.IsBranchScoped)
            {
                allowedNationIds = await backend.Common.BranchScopeHelper.GetAllowedNationIdsAsync(context, caller.AllowedBranchIds);
                if (allowedNationIds.Count == 0)
                {
                    return Ok(new List<object>());
                }
            }

            var cleanSearch = search.Trim();
            var query = context.Persons
                .Include(p => p.Registrations)
                .Include(p => p.Licenses)
                .Include(p => p.Courses)
                .Include(p => p.Trainings)
                .Include(p => p.TrainingResults)
                .AsQueryable();

            if (allowedNationIds != null)
            {
                query = query.Where(p => p.NationId != null && allowedNationIds.Contains(p.NationId));
            }

            query = query.Where(p => 
                p.NationId.Contains(cleanSearch) || 
                (p.FirstNameTh != null && p.FirstNameTh.Contains(cleanSearch)) || 
                (p.LastNameTh != null && p.LastNameTh.Contains(cleanSearch)) || 
                p.Licenses.Any(l => l.LicenseNo != null && l.LicenseNo.Contains(cleanSearch)) ||
                p.TrainingResults.Any(t => (t.VerifiedLicenseNo != null && t.VerifiedLicenseNo.Contains(cleanSearch)) || (t.OriginalLicenseNo != null && t.OriginalLicenseNo.Contains(cleanSearch)))
            );

            var renewBasics = await context.RenewBasics.ToListAsync();
            var basicDict = renewBasics.ToDictionary(b => b.Id, b => b.CourseName ?? $"หลักสูตร {b.Id}");
            var renewCourses = await context.RenewCourses.ToListAsync();
            var renewOthers = await context.RenewOthers.ToListAsync();
            var renewPillars = await context.RenewPillars.ToListAsync();
            var renewDates = await context.RenewDates.ToListAsync();
            var allCurriculums = await context.CourseCurriculums.ToListAsync();

            var persons = await query.Take(20).ToListAsync();

            var personNationIds = persons.Select(p => p.NationId).ToList();
            var rawRegisters = await context.Registers
                .Where(r => personNationIds.Contains(r.NationalId!))
                .Select(r => new {
                    r.Id,
                    r.NationalId,
                    r.RenewOther,
                    r.TrainingDate,
                    r.CompletionTime,
                    r.CreatedAt,
                    r.CourseType
                })
                .ToListAsync();
            var registerDict = rawRegisters
                .GroupBy(r => r.NationalId!)
                .ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.Id).First());

            var result = persons.Select(p => {
                var reg = p.Registrations.OrderByDescending(r => r.Id).FirstOrDefault();
                var lic = p.Licenses.FirstOrDefault();

                // Deduplicate stamped results: group by (courseName, subjectNames, trainingDate)
                var stampedList = p.TrainingResults
                    .GroupBy(tr => {
                        var normalizedDate = backend.Services.TrainingImportService.NormalizeToStartDate(tr.TrainingCourseName, tr.TrainingDateDisplay ?? "-");
                        return new {
                            CourseName = tr.TrainingCourseName ?? "-",
                            Subject = !string.IsNullOrEmpty(tr.SubjectNames) ? tr.SubjectNames : (tr.TrainingCourseName ?? "-"),
                            Date = normalizedDate
                        };
                    })
                    .Select(g => {
                        var tr = g.OrderByDescending(r => IsTrainingPassed(r.TrainingStatus) ? 1 : 0).ThenByDescending(r => r.Id).First();
                        var normalizedDate = backend.Services.TrainingImportService.NormalizeToStartDate(tr.TrainingCourseName, tr.TrainingDateDisplay ?? "-");
                        return new {
                            id = tr.Id,
                            source = "stamp",
                            is5YearHistory = false,
                            courseCode = tr.TrainingCourseCode ?? "-",
                            courseName = tr.TrainingCourseName ?? "-",
                            subjectNames = !string.IsNullOrEmpty(tr.SubjectNames) ? tr.SubjectNames : tr.TrainingCourseName,
                            trainingDate = normalizedDate,
                            status = tr.TrainingStatus ?? "-",
                            isPassed = IsTrainingPassed(tr.TrainingStatus),
                            progressPercent = tr.ProgressPercent,
                            scorePercent = tr.ScorePercent,
                            stampDate = tr.StampDate.ToString("yyyy-MM-dd HH:mm"),
                            verifiedName = $"{tr.VerifiedTitleTh}{tr.VerifiedFirstNameTh} {tr.VerifiedLastNameTh}".Trim(),
                            verifiedLicenseNo = tr.VerifiedLicenseNo
                        };
                    })
                    .OrderByDescending(tr => tr.id)
                    .ToList();
                
                // Determine if this is a Renew 4+ registration (complex course with multiple subjects)
                var hasRenewOther = p.Courses.Any(pc => pc.RenewOtherId.HasValue);
                var isRenew4Plus = hasRenewOther || 
                                   p.Courses.Any(pc => pc.CourseId == 9 || pc.CourseId == 10) || 
                                   (p.Courses.Count == 0 && p.TrainingResults.Any(tr => tr.TrainingCourseCode == "ตนว4642037" || (tr.TrainingCourseName != null && (tr.TrainingCourseName.Contains("นว.4") || tr.TrainingCourseName.Contains("ตว.4")))));

                // Identify all passed RenewCourse IDs from CURRENT-CYCLE stamped results (respecting 5-year reset)
                var passedRenewCourseIdsFromStamps = new HashSet<int>();
                var resetAt = p.TrainingCycleResetAt;
                foreach (var trRaw in p.TrainingResults.Where(tr => IsTrainingPassed(tr.TrainingStatus) && (!resetAt.HasValue || tr.StampDate > resetAt.Value)))
                {
                    var matchedIds = backend.Services.TrainingImportService.MatchRenewCourseIds(
                        trRaw.TrainingCourseCode, trRaw.SubjectNames, trRaw.TrainingCourseName, renewCourses, allCurriculums);
                    foreach (var id in matchedIds)
                    {
                        passedRenewCourseIdsFromStamps.Add(id);
                    }
                }

                // Deduplicate and combine genuine 5-year accumulated training courses from persontraining5y (p.Trainings)
                var used5YearCourseIds = new HashSet<int>(passedRenewCourseIdsFromStamps);
                foreach (var trRaw in p.TrainingResults.Where(tr => !resetAt.HasValue || tr.StampDate > resetAt.Value))
                {
                    var stMatchedIds = backend.Services.TrainingImportService.MatchRenewCourseIds(
                        trRaw.TrainingCourseCode, trRaw.SubjectNames, trRaw.TrainingCourseName, renewCourses, allCurriculums);
                    foreach (var id in stMatchedIds)
                    {
                        used5YearCourseIds.Add(id);
                    }
                }

                var additional5YearList = new List<dynamic>();
                if (isRenew4Plus)
                {
                    additional5YearList = p.Trainings
                        .Where(t => t.CourseId.HasValue && !used5YearCourseIds.Contains(t.CourseId.Value))
                        .Select(t => {
                            var rc = renewCourses.FirstOrDefault(c => c.Id == t.CourseId!.Value);
                            var pl = rc != null ? renewPillars.FirstOrDefault(plItem => plItem.Id == rc.DefaultPillarId) : null;
                            var sName = rc != null ? (!string.IsNullOrEmpty(pl?.Name) ? $"[{pl.Name}] {rc.Name}" : rc.Name) : $"วิชา {t.CourseId}";
                            return (dynamic)new {
                                id = -(t.CourseId!.Value),
                                source = "5year",
                                is5YearHistory = true,
                                courseCode = "ข้อมูลจากผู้อบรม",
                                courseName = "วิชาที่เคยเข้าอบรมในรอบการสะสมชั่วโมงอบรมปัจจุบัน (5 ปี)",
                                subjectNames = sName,
                                trainingDate = "ข้อมูลจากผู้อบรม",
                                status = "ผ่านแล้ว (ข้อมูลจากผู้อบรม)",
                                isPassed = true,
                                progressPercent = "100%",
                                scorePercent = "1/1 วิชา",
                                stampDate = "ข้อมูลจากผู้อบรม",
                                verifiedName = $"{p.TitleTh}{p.FirstNameTh} {p.LastNameTh}".Trim(),
                                verifiedLicenseNo = lic?.LicenseNo ?? "-"
                            };
                        }).ToList();
                }

                var trainingResultsList = stampedList.Cast<dynamic>().Concat(additional5YearList).ToList();

                // Build registered courses list with dates and registration timestamp
                registerDict.TryGetValue(p.NationId, out var regRaw);

                string? registeredAtDisplay = null;
                DateTime? compTime = regRaw?.CompletionTime ?? regRaw?.CreatedAt ?? reg?.completion_time ?? reg?.start_time;
                if (compTime.HasValue)
                {
                    var parsedDt = compTime.Value;
                    var yTh = parsedDt.Year < 2500 ? parsedDt.Year + 543 : parsedDt.Year;
                    var mTh = parsedDt.Month switch {
                        1 => "ม.ค.", 2 => "ก.พ.", 3 => "มี.ค.", 4 => "เม.ย.",
                        5 => "พ.ค.", 6 => "มิ.ย.", 7 => "ก.ค.", 8 => "ส.ค.",
                        9 => "ก.ย.", 10 => "ต.ค.", 11 => "พ.ย.", 12 => "ธ.ค.",
                        _ => ""
                    };
                    registeredAtDisplay = $"{parsedDt.Day} {mTh} {yTh} {parsedDt:HH:mm}";
                }

                var rawRoDates = new Dictionary<string, string>();
                if (!string.IsNullOrEmpty(regRaw?.RenewOther))
                {
                    foreach (var part in regRaw.RenewOther.Split(';'))
                    {
                        var match = System.Text.RegularExpressions.Regex.Match(part, @"\[([^\]]+)\]\s*:\s*(.+)$");
                        if (match.Success)
                        {
                            var dVal = match.Groups[1].Value.Trim();
                            var sVal = match.Groups[2].Value.Trim();
                            rawRoDates[sVal] = dVal;
                        }
                    }
                }

                // Filter out the parent course category header row (e.g. CourseId 9 or 10 with RenewOtherId == null)
                // because it is NOT an individual course subject.
                var targetCourses = p.Courses.Where(pc => {
                    if (isRenew4Plus)
                    {
                        return pc.RenewOtherId.HasValue;
                    }
                    return true;
                }).ToList();

                var coursesList = targetCourses.Select(pc => {
                    string? cName = null;
                    string? cDate = null;
                    int? subjectId = null;
                    if (pc.CourseDateId.HasValue)
                    {
                        cDate = renewDates.FirstOrDefault(d => d.Id == pc.CourseDateId.Value)?.CourseDateDisplay;
                    }

                    if (pc.RenewOtherId.HasValue)
                    {
                        var ro = renewOthers.FirstOrDefault(x => x.Id == pc.RenewOtherId.Value);
                        if (ro != null)
                        {
                            subjectId = ro.SubjectId;
                            var sObj = renewCourses.FirstOrDefault(c => c.Id == ro.SubjectId);
                            var pObj = renewPillars.FirstOrDefault(pl => pl.Id == ro.PillarId);
                            cName = !string.IsNullOrEmpty(pObj?.Name) ? $"[{pObj.Name}] {sObj?.Name ?? $"วิชา {ro.SubjectId}"}" : (sObj?.Name ?? $"วิชา {ro.SubjectId}");

                            // 1. Resolve date from ro.DateId
                            if (string.IsNullOrEmpty(cDate) && ro.DateId > 0)
                            {
                                cDate = renewDates.FirstOrDefault(d => d.Id == ro.DateId)?.CourseDateDisplay;
                            }

                            // 2. Resolve date from register.renew_other parsed dates
                            if (string.IsNullOrEmpty(cDate) && sObj?.Name != null && rawRoDates.TryGetValue(sObj.Name, out var pDate))
                            {
                                cDate = pDate;
                            }
                        }
                    }
                    else if (pc.CourseId.HasValue)
                    {
                        subjectId = pc.CourseId.Value;
                        if (basicDict.ContainsKey(pc.CourseId.Value))
                        {
                            cName = basicDict[pc.CourseId.Value];
                        }

                        if (string.IsNullOrEmpty(cDate) && !string.IsNullOrEmpty(regRaw?.TrainingDate))
                        {
                            cDate = regRaw.TrainingDate;
                        }
                    }

                    // Check if this specific registered course has been passed:
                    // 1. For Renew 4+ courses: check if passed in stamped results OR exists in genuine 5-year past training (p.Trainings)
                    // 2. For basic courses (ขอรับ, ขอต่อ 1-3): check if stamped result exists and is passed
                    bool isPassed = false;
                    dynamic? matchedTr = null;
                    if (isRenew4Plus)
                    {
                        if (subjectId.HasValue)
                        {
                            if (passedRenewCourseIdsFromStamps.Contains(subjectId.Value))
                            {
                                isPassed = true;
                                matchedTr = stampedList.FirstOrDefault(tr => tr.isPassed && backend.Services.TrainingImportService.MatchRenewCourseIds(tr.courseCode, tr.subjectNames, tr.courseName, renewCourses, allCurriculums).Contains(subjectId.Value));
                            }
                            else if (p.Trainings.Any(t => t.CourseId == subjectId.Value))
                            {
                                isPassed = true;
                                matchedTr = additional5YearList.FirstOrDefault(t => t.id == -(subjectId.Value));
                            }
                        }
                    }
                    else
                    {
                        var foundStamp = stampedList.FirstOrDefault(tr => tr.isPassed && IsBasicCourseMatch(pc.CourseId, cName, tr.courseName ?? "", tr.courseCode ?? ""));
                        if (foundStamp != null)
                        {
                            isPassed = true;
                            matchedTr = foundStamp;
                        }
                    }

                    var resolvedDate = !string.IsNullOrEmpty(cDate) && cDate != "-" ? cDate : "ข้อมูลจากผู้อบรม";
                    return new {
                        courseId = pc.CourseId,
                        renewOtherId = pc.RenewOtherId,
                        courseDateId = pc.CourseDateId,
                        subjectId = subjectId,
                        courseName = cName ?? "วิชาที่ลงทะเบียน",
                        courseDateDisplay = resolvedDate,
                        registeredAt = registeredAtDisplay ?? "-",
                        isPassed = isPassed,
                        matchingResult = matchedTr
                    };
                }).ToList();

                var passedCoursesCount = coursesList.Count(c => c.isPassed);
                var registeredCoursesCount = isRenew4Plus ? (coursesList.Count >= 6 ? 6 : coursesList.Count) : coursesList.Count;
                var passedRoundsCount = trainingResultsList.Count(tr => tr.isPassed);
                var totalRoundsCount = trainingResultsList.Count;

                int totalPassed;
                int totalResults;

                if (coursesList.Count > 0)
                {
                    totalPassed = passedCoursesCount;
                    totalResults = registeredCoursesCount;
                }
                else
                {
                    var targetTotal = isRenew4Plus ? 6 : Math.Max(1, totalRoundsCount);
                    totalPassed = Math.Min(targetTotal, passedRoundsCount);
                    totalResults = targetTotal;
                }

                return new {
                    nationId = p.NationId,
                    fullName = $"{p.TitleTh}{p.FirstNameTh} {p.LastNameTh}".Trim(),
                    licenseNo = lic?.LicenseNo ?? p.TrainingResults.FirstOrDefault()?.VerifiedLicenseNo ?? "-",
                    phone = p.PhoneOtp ?? "-",
                    registeredDate = registeredAtDisplay ?? reg?.start_time?.ToString("yyyy-MM-dd HH:mm") ?? "-",
                    registeredAt = registeredAtDisplay ?? "-",
                    confirmed = reg?.confirmed ?? false,
                    registeredCourses = coursesList,
                    trainingResults = trainingResultsList,
                    totalPassed = totalPassed,
                    totalResults = totalResults,
                    passedCoursesCount = passedCoursesCount,
                    registeredCoursesCount = registeredCoursesCount,
                    passedRoundsCount = passedRoundsCount,
                    totalRoundsCount = totalRoundsCount
                };
            }).ToList();

            return Ok(result);
        }

        [HttpGet("trainees")]
        public async Task<IActionResult> GetTrainees(
            [FromServices] AppDbContext context,
            [FromQuery] string? search,
            [FromQuery] string? idRanges,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 10,
            [FromQuery] string sortBy = "date",
            [FromQuery] string sortDir = "desc",
            [FromQuery] string? status = null)
        {
            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, context);

            var query = context.Persons
                .Include(p => p.Registrations)
                .Include(p => p.Licenses)
                .Include(p => p.Addresses)
                .Include(p => p.Affiliations)
                .Include(p => p.Courses)
                .Include(p => p.RegistrationHistories)
                .AsQueryable();

            // Strict Scope: If caller is Applicant, force filter to ONLY their own record!
            if (caller.Role?.ToLower() == "applicant")
            {
                var cleanNationId = caller.NationId?.Replace("-", "");
                if (!string.IsNullOrEmpty(cleanNationId))
                {
                    query = query.Where(p => p.NationId == cleanNationId);
                }
                else if (!string.IsNullOrEmpty(caller.Email))
                {
                    var email = caller.Email.ToLower();
                    query = query.Where(p => p.EmailAlt != null && p.EmailAlt.ToLower() == email);
                }
            }
            else if (caller.IsBranchScoped)
            {
                var allowedNationIds = await backend.Common.BranchScopeHelper.GetAllowedNationIdsAsync(context, caller.AllowedBranchIds);
                query = query.Where(p => p.NationId != null && allowedNationIds.Contains(p.NationId));
            }

            if (!string.IsNullOrEmpty(search))
            {
                var s = search.ToLower().Trim().Replace("สาขา ", "สาขา").Replace("ภาค ", "ภาค");
                var sNoSpace = s.Replace(" ", "");
                
                int? minAge = null;
                int? maxAge = null;
                var parts = s.Split('-');
                if (parts.Length == 2 && int.TryParse(parts[0].Trim(), out int min) && int.TryParse(parts[1].Trim(), out int max))
                {
                    minAge = min;
                    maxAge = max;
                }

                query = query.Where(p => 
                    (p.FirstNameTh != null && p.FirstNameTh.ToLower().Contains(s)) ||
                    (p.LastNameTh != null && p.LastNameTh.ToLower().Contains(s)) ||
                    (p.NationId != null && p.NationId.Contains(s)) ||
                    (p.PhoneOtp != null && p.PhoneOtp.Contains(s)) ||
                    (p.EmailAlt != null && p.EmailAlt.ToLower().Contains(s)) ||
                    (p.LineId != null && p.LineId.ToLower().Contains(s)) ||
                    
                    (s == "ชาย" && p.GenderId == 1) ||
                    (s == "หญิง" && p.GenderId == 2) ||

                    (minAge.HasValue && maxAge.HasValue && p.BirthDate.HasValue && 
                     (DateTime.Now.Year - p.BirthDate.Value.Year) >= minAge.Value && 
                     (DateTime.Now.Year - p.BirthDate.Value.Year) <= maxAge.Value) ||

                    p.Licenses.Any(l => (l.LicenseNo != null && l.LicenseNo.ToLower().Contains(s)) || (l.CourseType != null && l.CourseType.ToLower().Contains(s))) ||
                    
                    p.Affiliations.Any(a => 
                        (a.BrokerBranch != null && a.BrokerBranch.ToLower().Contains(s)) || 
                        (a.BrokerType != null && a.BrokerType.ToLower().Contains(s))
                    ) ||
                    
                    context.Provinces.Any(pv => p.Addresses.Any(a => a.AddressType == "A" && a.ProvinceId == pv.Id) && pv.ProvinceThai != null && pv.ProvinceThai.ToLower().Contains(s)) ||
                    
                    context.AgentRegions.Any(r => p.Affiliations.Any(a => a.RegionId == r.Id) && r.Name != null && r.Name.ToLower().Replace(" ", "").Contains(sNoSpace)) ||
                    
                    context.AgentBranches.Any(ab => p.Affiliations.Any(a => a.BranchId == ab.Id) && ab.Name != null && ("สาขา" + ab.Name.ToLower()).Contains(s)) ||

                    context.RenewBasics.Any(rb => p.Courses.Any(c => c.CourseId == rb.Id) && rb.CourseName != null && rb.CourseName.ToLower().Contains(s)) ||
                    
                    context.RenewDates.Any(rd => p.Courses.Any(c => c.CourseDateId == rd.Id) && rd.CourseDateDisplay != null && rd.CourseDateDisplay.ToLower().Contains(s))
                );
            }

            var personsList = await query.ToListAsync();

            if (!string.IsNullOrEmpty(idRanges))
            {
                var ranges = idRanges.Split(',', StringSplitOptions.RemoveEmptyEntries);
                var validRecords = new List<Person>();
                foreach (var person in personsList)
                {
                    bool match = false;
                    foreach (var rangeStr in ranges)
                    {
                        var cleanStr = rangeStr.Replace("{", "").Replace("}", "").Trim();
                        var subParts = cleanStr.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                        
                        foreach (var subPart in subParts)
                        {
                            var parts = subPart.Split('-');
                            if (parts.Length == 2 && int.TryParse(parts[0], out int min) && int.TryParse(parts[1], out int max))
                            {
                                if (person.Registrations.Any(r => r.Id >= min && r.Id <= max)) { match = true; break; }
                            }
                            else if (parts.Length == 1 && int.TryParse(parts[0], out int eq))
                            {
                                if (person.Registrations.Any(r => r.Id == eq)) { match = true; break; }
                            }
                        }
                        if (match) break;
                    }
                    if (match) validRecords.Add(person);
                }
                personsList = validRecords;
            }

            var total = personsList.Count;

            var renewBasicsDict = await context.RenewBasics.ToDictionaryAsync(rb => rb.Id, rb => rb.CourseName);
            var renewDatesDict = await context.RenewDates.ToDictionaryAsync(rd => rd.Id, rd => rd.CourseDateDisplay);

            var projectedAll = personsList.Select(p => {
                var latestRegistration = p.Registrations.OrderByDescending(r => r.Id).FirstOrDefault();
                var latestLicense = p.Licenses.OrderByDescending(l => l.Id).FirstOrDefault();
                var latestCourse = p.Courses.OrderByDescending(c => c.PersonCourseId).FirstOrDefault();
                
                var renewCourseName = latestCourse?.CourseId != null && renewBasicsDict.ContainsKey(latestCourse.CourseId.Value) ? renewBasicsDict[latestCourse.CourseId.Value] : null;
                var renewDateDisplay = latestCourse?.CourseDateId != null && renewDatesDict.ContainsKey(latestCourse.CourseDateId.Value) ? renewDatesDict[latestCourse.CourseDateId.Value] : null;

                return new
                {
                    RegistrationId = latestRegistration?.Id,
                    NationId = p.NationId,
                    Name = $"{p.FirstNameTh} {p.LastNameTh}",
                    IdCard = p.NationId,
                    Course = renewCourseName ?? latestLicense?.CourseType ?? "ไม่ระบุ",
                    Date = renewDateDisplay ?? latestRegistration?.start_time?.ToString("yyyy-MM-dd") ?? "",
                    Status = (latestRegistration?.confirmed ?? false) ? "ยืนยันแล้ว" : "รอยืนยัน",
                    
                    HistoryRegistrations = p.Registrations.OrderByDescending(r => r.Id).Select(r => new { r.Id, r.start_time, r.confirmed }).ToList(),
                    HistoryCourses = p.Courses.OrderByDescending(c => c.PersonCourseId).Select(c => {
                        var rcName = c.CourseId != null && renewBasicsDict.ContainsKey(c.CourseId.Value) ? renewBasicsDict[c.CourseId.Value] : null;
                        var rdDisplay = c.CourseDateId != null && renewDatesDict.ContainsKey(c.CourseDateId.Value) ? renewDatesDict[c.CourseDateId.Value] : null;
                        return new { c.PersonCourseId, CourseName = rcName, DateDisplay = rdDisplay };
                    }).ToList(),
                    Transactions = p.RegistrationHistories.OrderByDescending(h => h.Id).Select(h => new {
                        Id = h.Id,
                        CreatedAt = h.CreatedAt?.ToString("yyyy-MM-dd HH:mm:ss"),
                        NewData = h.NewData
                    }).ToList()
                };
            }).ToList();

            var totalPersons = projectedAll.Count;
            var confirmedCount = projectedAll.Count(x => x.Status == "ยืนยันแล้ว");
            var pendingCount = projectedAll.Count(x => x.Status != "ยืนยันแล้ว");
            var totalRegistrations = personsList.Sum(p => p.Registrations.Count);
            var totalCourses = personsList.Sum(p => p.Courses.Count);

            var statusFilterNorm = status?.Trim().ToLowerInvariant();
            var filteredList = statusFilterNorm switch
            {
                "confirmed" => projectedAll.Where(x => x.Status == "ยืนยันแล้ว").ToList(),
                "pending" => projectedAll.Where(x => x.Status != "ยืนยันแล้ว").ToList(),
                _ => projectedAll
            };

            total = filteredList.Count;
            var sortedList = sortDir.ToLower() == "desc"
                ? sortBy.ToLower() switch {
                    "registrationid" => filteredList.OrderByDescending(x => x.RegistrationId),
                    "name" => filteredList.OrderByDescending(x => x.Name),
                    "idcard" => filteredList.OrderByDescending(x => x.IdCard),
                    "course" => filteredList.OrderByDescending(x => x.Course),
                    "date" => filteredList.OrderByDescending(x => x.Date),
                    "status" => filteredList.OrderByDescending(x => x.Status),
                    _ => filteredList.OrderByDescending(x => x.Date)
                }
                : sortBy.ToLower() switch {
                    "registrationid" => filteredList.OrderBy(x => x.RegistrationId),
                    "name" => filteredList.OrderBy(x => x.Name),
                    "idcard" => filteredList.OrderBy(x => x.IdCard),
                    "course" => filteredList.OrderBy(x => x.Course),
                    "date" => filteredList.OrderBy(x => x.Date),
                    "status" => filteredList.OrderBy(x => x.Status),
                    _ => filteredList.OrderBy(x => x.Date)
                };

            var pagedData = sortedList
                .Skip(pageSize > 0 ? (page - 1) * pageSize : 0)
                .Take(pageSize > 0 ? pageSize : Math.Max(1, total))
                .ToList();

            return Ok(new
            {
                data = pagedData,
                total,
                page,
                pageSize = pageSize > 0 ? pageSize : total,
                summary = new
                {
                    totalPersons,
                    confirmedCount,
                    pendingCount,
                    totalRegistrations,
                    totalCourses
                }
            });
        }

        [HttpGet("trainees/{nationId}/full")]
        public async Task<IActionResult> GetTraineeFull(string nationId, [FromServices] AppDbContext context)
        {
            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, context);
            if (caller.Role?.ToLower() == "applicant")
            {
                var cleanCallerNationId = caller.NationId?.Replace("-", "");
                var cleanTargetNationId = nationId.Replace("-", "");
                if (cleanCallerNationId != cleanTargetNationId)
                {
                    return StatusCode(403, new { message = "ผู้สมัครสามารถดูข้อมูลได้เฉพาะของตนเองเท่านั้น" });
                }
            }
            else if (caller.IsBranchScoped)
            {
                var inBranch = await backend.Common.BranchScopeHelper.IsPersonInAllowedBranchesAsync(context, nationId, caller.AllowedBranchIds);
                if (!inBranch)
                {
                    return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์ดูข้อมูลผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
                }
            }

            var p = await context.Persons
                .Include(x => x.Registrations)
                .Include(x => x.Licenses)
                .Include(x => x.Addresses)
                .Include(x => x.Affiliations)
                .Include(x => x.Courses)
                .Include(x => x.Trainings)
                .Include(x => x.TrainingResults)
                .Include(x => x.Others).ThenInclude(o => o.SalesAreas)
                .Include(x => x.Others).ThenInclude(o => o.OtherCompanies)
                .Include(x => x.Others).ThenInclude(o => o.Specialties)
                .FirstOrDefaultAsync(x => x.NationId == nationId);
                
            if (p == null) return NotFound();

            if (string.IsNullOrEmpty(p.Remark))
            {
                var reg = await context.Registers.Where(r => r.NationalId == nationId).OrderByDescending(r => r.Id).FirstOrDefaultAsync();
                if (reg != null && !string.IsNullOrEmpty(reg.Remark))
                {
                    p.Remark = reg.Remark;
                }
            }

            // Auto-merge any passed courses from TrainingResults into Trainings (5-year accumulated trainings)
            if (p.TrainingResults.Any(t => IsTrainingPassed(t.TrainingStatus)))
            {
                var allRenewCourses = await context.RenewCourses.ToListAsync();
                var allCurriculums = await context.CourseCurriculums.ToListAsync();
                var passedIds = new HashSet<int>();

                foreach (var tr in p.TrainingResults.Where(t => IsTrainingPassed(t.TrainingStatus)))
                {
                    var matched = backend.Services.TrainingImportService.MatchRenewCourseIds(tr.TrainingCourseCode, tr.SubjectNames, tr.TrainingCourseName, allRenewCourses, allCurriculums);
                    foreach (var m in matched) passedIds.Add(m);
                }

                foreach (var cid in passedIds)
                {
                    if (!p.Trainings.Any(t => t.CourseId == cid))
                    {
                        p.Trainings.Add(new PersonTraining5y
                        {
                            NationId = p.NationId,
                            CourseId = cid
                        });
                    }
                }
            }
            
            return Ok(p);
        }

        [HttpPut("trainees/{nationId}")]
        public async Task<IActionResult> UpdateTraineeFull(string nationId, [FromBody] Person updatedPerson, [FromServices] AppDbContext context)
        {
            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, context);
            bool isApplicantCaller = string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase);

            if (!isApplicantCaller && !await backend.Common.BranchScopeHelper.HasMenuPermissionAsync(context, caller, "trainees", requireEdit: true))
            {
                return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์แก้ไขข้อมูลผู้สมัคร/ผู้อบรม" });
            }

            if (caller.IsBranchScoped)
            {
                var inBranch = await backend.Common.BranchScopeHelper.IsPersonInAllowedBranchesAsync(context, nationId, caller.AllowedBranchIds);
                if (!inBranch)
                {
                    return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์แก้ไขข้อมูลผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
                }

                if (updatedPerson.Affiliations != null &&
                    updatedPerson.Affiliations.Any(a => a.BranchId.HasValue && !caller.AllowedBranchIds.Contains(a.BranchId.Value)))
                {
                    return StatusCode(403, new { message = "ไม่สามารถย้ายผู้สมัครไปสาขานอกเหนือสิทธิ์ที่ได้รับมอบหมายได้" });
                }
            }

            // If caller is Applicant, ensure they can ONLY edit their own nationId
            if (caller.Role?.ToLower() == "applicant")
            {
                var cleanCallerNationId = caller.NationId?.Replace("-", "");
                var cleanTargetNationId = nationId.Replace("-", "");
                if (cleanCallerNationId != cleanTargetNationId)
                {
                    return StatusCode(403, new { message = "ผู้สมัครสามารถแก้ไขได้เฉพาะข้อมูลของตนเองเท่านั้น" });
                }
            }

            var p = await context.Persons
                .Include(x => x.Registrations)
                .Include(x => x.Licenses)
                .Include(x => x.Addresses)
                .Include(x => x.Affiliations)
                .Include(x => x.Courses)
                .Include(x => x.Trainings)
                .Include(x => x.Others).ThenInclude(o => o.SalesAreas)
                .Include(x => x.Others).ThenInclude(o => o.OtherCompanies)
                .Include(x => x.Others).ThenInclude(o => o.Specialties)
                .FirstOrDefaultAsync(x => x.NationId == nationId);
                
            if (p == null) return NotFound();

            if (string.IsNullOrEmpty(p.Remark))
            {
                var reg = await context.Registers.Where(r => r.NationalId == nationId).OrderByDescending(r => r.Id).FirstOrDefaultAsync();
                if (reg != null && !string.IsNullOrEmpty(reg.Remark))
                {
                    p.Remark = reg.Remark;
                }
            }

            if (updatedPerson.Licenses != null)
            {
                foreach (var lItem in updatedPerson.Licenses)
                {
                    if (!string.IsNullOrWhiteSpace(lItem.LicenseNo))
                    {
                        var cleanLic = lItem.LicenseNo.Trim();
                        if (!System.Text.RegularExpressions.Regex.IsMatch(cleanLic, @"^\d{2}(02|04|06)\d{6}$"))
                        {
                            return BadRequest(new { message = "เลขที่ใบอนุญาตต้องเป็นตัวเลข 10 หลัก และหลักที่ 3 และ 4 ต้องเป็น 02, 04 หรือ 06 เท่านั้น" });
                        }
                    }
                }
            }

            // 1. Snapshot OLD Data for History
            var oldSnapshotDict = BuildPersonSnapshotDict(p, "ก่อนแก้ไขข้อมูลผู้สมัคร/ผู้อบรม");

            // 2. Update scalar fields of Person
            context.Entry(p).CurrentValues.SetValues(updatedPerson);

            var roleLower = (caller.Role ?? "").ToLower();
            bool canManageRemark = roleLower == "superadmin"
                || roleLower.StartsWith("admin")
                || await backend.Common.BranchScopeHelper.HasMenuPermissionAsync(context, caller, "trainees", requireEdit: true);
            if (!canManageRemark)
            {
                p.Remark = oldSnapshotDict.TryGetValue("Remark", out var oldR) ? oldR?.ToString() : p.Remark;
            }
            else
            {
                var reg = await context.Registers.Where(r => r.NationalId == nationId).OrderByDescending(r => r.Id).FirstOrDefaultAsync();
                if (reg != null)
                {
                    reg.Remark = p.Remark;
                }
            }
            
            // Registrations
            foreach(var r in updatedPerson.Registrations) {
                var existing = p.Registrations.FirstOrDefault(e => e.Id == r.Id);
                if (existing != null) context.Entry(existing).CurrentValues.SetValues(r);
            }
            
            // Licenses
            foreach(var l in updatedPerson.Licenses) {
                var existing = p.Licenses.FirstOrDefault(e => e.Id == l.Id);
                if (existing != null) context.Entry(existing).CurrentValues.SetValues(l);
            }

            // Addresses
            context.PersonAddresses.RemoveRange(p.Addresses);
            if (updatedPerson.Addresses != null) {
                foreach(var a in updatedPerson.Addresses) {
                    a.Id = 0;
                    a.NationId = nationId;
                    p.Addresses.Add(a);
                }
            }
            
            // Affiliations (preserve allowed BranchId when a branch-scoped user leaves BranchId null)
            var preservedBranchId = caller.IsBranchScoped
                ? p.Affiliations.FirstOrDefault(a => a.BranchId.HasValue && caller.AllowedBranchIds.Contains(a.BranchId.Value))?.BranchId
                : null;
            context.PersonAffiliations.RemoveRange(p.Affiliations);
            if (updatedPerson.Affiliations != null) {
                foreach(var a in updatedPerson.Affiliations) {
                    a.Id = 0;
                    a.NationId = nationId;
                    if (caller.IsBranchScoped && !a.BranchId.HasValue && preservedBranchId.HasValue)
                    {
                        a.BranchId = preservedBranchId;
                    }
                    p.Affiliations.Add(a);
                }
            }

            // Registrations
            if (updatedPerson.Registrations != null && updatedPerson.Registrations.Any()) {
                var firstReg = updatedPerson.Registrations.First();
                var existing = p.Registrations?.FirstOrDefault();
                if (existing != null) {
                    existing.DeductionPrivilege = firstReg.DeductionPrivilege;
                    existing.MasterDegreeStatus = firstReg.MasterDegreeStatus;
                } else {
                    firstReg.Id = 0;
                    firstReg.NationId = nationId;
                    p.Registrations.Add(firstReg);
                }
            }
            
            // Courses
            context.PersonCourses.RemoveRange(p.Courses);
            if (updatedPerson.Courses != null) {
                foreach(var c in updatedPerson.Courses) {
                    if (c.CourseId.HasValue || c.CourseDateId.HasValue || c.RenewOtherId.HasValue) {
                        c.PersonCourseId = 0; // Ensure EF treats as new
                        c.NationId = nationId;
                        p.Courses.Add(c);
                    }
                }
            }

            // Trainings (5y) — deduplicate submitted selections AND always preserve passed Renew 4+ stamps
            context.PersonTrainings5y.RemoveRange(p.Trainings);
            var kept5yIds = new HashSet<int>();
            if (updatedPerson.Trainings != null) {
                foreach(var t in updatedPerson.Trainings) {
                    if (t.CourseId.HasValue && kept5yIds.Add(t.CourseId.Value)) {
                        t.Id = 0;
                        t.NationId = nationId;
                        p.Trainings.Add(t);
                    }
                }
            }

            var personStamps = await context.TrainingResults
                .AsNoTracking()
                .Where(tr => tr.NationId == nationId)
                .ToListAsync();
            var resetCutoff = p.TrainingCycleResetAt;
            var activeStamps = personStamps
                .Where(tr => IsTrainingPassed(tr.TrainingStatus) && (!resetCutoff.HasValue || tr.StampDate > resetCutoff.Value))
                .ToList();
            if (activeStamps.Any())
            {
                var allRenewCoursesFor5y = await context.RenewCourses.AsNoTracking().ToListAsync();
                var allCurriculumsFor5y = await context.CourseCurriculums.AsNoTracking().ToListAsync();
                foreach (var tr in activeStamps)
                {
                    var matchedIds = backend.Services.TrainingImportService.MatchRenewCourseIds(
                        tr.TrainingCourseCode, tr.SubjectNames, tr.TrainingCourseName, allRenewCoursesFor5y, allCurriculumsFor5y);
                    foreach (var cid in matchedIds)
                    {
                        if (kept5yIds.Add(cid))
                        {
                            p.Trainings.Add(new PersonTraining5y
                            {
                                NationId = nationId,
                                CourseId = cid
                            });
                        }
                    }
                }
            }

            // Others
            foreach(var other in p.Others) {
                context.PersonOtherSalesAreas.RemoveRange(other.SalesAreas);
                context.PersonOtherCompanies.RemoveRange(other.OtherCompanies);
                context.PersonOtherSpecialties.RemoveRange(other.Specialties);
            }
            context.PersonOthers.RemoveRange(p.Others);

            if (updatedPerson.Others != null) {
                foreach(var other in updatedPerson.Others) {
                    other.id = 0;
                    other.NationId = nationId;
                    
                    if (other.SalesAreas != null) {
                        foreach(var sa in other.SalesAreas) { sa.Id = 0; }
                    }
                    if (other.OtherCompanies != null) {
                        foreach(var oc in other.OtherCompanies) { oc.Id = 0; }
                    }
                    if (other.Specialties != null) {
                        foreach(var sp in other.Specialties) { sp.Id = 0; }
                    }
                    
                    p.Others.Add(other);
                }
            }

            // 3. Record RegisterHistory & RegistrationHistoryModel
            var newSnapshotDict = BuildPersonSnapshotDict(p, "แก้ไขข้อมูลผู้สมัคร/ผู้อบรม");

            var jsonOptions = new System.Text.Json.JsonSerializerOptions
            {
                Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
                WriteIndented = false
            };

            var oldHistoryJson = JsonSerializer.Serialize(oldSnapshotDict, jsonOptions);
            var newHistoryJson = JsonSerializer.Serialize(newSnapshotDict, jsonOptions);

            var regId = p.Registrations.FirstOrDefault()?.Id ?? 0;
            var historyRecord = new RegisterHistory
            {
                RegisterId = regId,
                EditedByType = caller.Role?.ToLower() ?? "applicant",
                CreatedBy = caller.Username ?? "user",
                OldData = oldHistoryJson,
                NewData = newHistoryJson,
                CreatedAt = DateTime.UtcNow
            };
            context.RegisterHistories.Add(historyRecord);

            var historyRecordNew = new RegistrationHistoryModel
            {
                RegisterId = regId,
                NationId = nationId,
                EditedByType = caller.Role?.ToLower() ?? "applicant",
                CreatedBy = caller.Username ?? "user",
                OldData = oldHistoryJson,
                NewData = newHistoryJson,
                CreatedAt = DateTime.UtcNow
            };
            context.RegistrationHistoriesNew.Add(historyRecordNew);

            // 5. Sync with admin_users if corresponding user exists
            var matchedUser = await context.Users.FirstOrDefaultAsync(u => u.NationId == nationId || (u.Email != null && u.Email.ToLower() == p.EmailAlt.ToLower()));
            if (matchedUser != null)
            {
                if (!string.IsNullOrEmpty(p.FirstNameTh)) matchedUser.FullName = $"{p.FirstNameTh} {p.LastNameTh}".Trim();
                if (!string.IsNullOrEmpty(p.PhoneOtp)) matchedUser.Phone = p.PhoneOtp;
                if (!string.IsNullOrEmpty(p.EmailAlt)) matchedUser.Email = p.EmailAlt;
                matchedUser.UpdatedAt = DateTime.UtcNow;
            }

            await context.SaveChangesAsync();
            return Ok(p);
        }

        [HttpPut("trainees/{nationId}/remark")]
        public async Task<IActionResult> UpdateTraineeRemark(string nationId, [FromBody] TraineeRemarkDto dto, [FromServices] AppDbContext context)
        {
            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, context);
            var roleLower = (caller.Role ?? "").ToLower();
            bool canManageRemark = roleLower == "superadmin"
                || roleLower.StartsWith("admin")
                || await backend.Common.BranchScopeHelper.HasMenuPermissionAsync(context, caller, "trainees", requireEdit: true);
            if (!canManageRemark)
            {
                return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์แก้ไขหมายเหตุ" });
            }
            if (caller.IsBranchScoped)
            {
                var inBranch = await backend.Common.BranchScopeHelper.IsPersonInAllowedBranchesAsync(context, nationId, caller.AllowedBranchIds);
                if (!inBranch)
                {
                    return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์แก้ไขหมายเหตุผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
                }
            }

            var cleanNationId = (nationId ?? "").Replace("-", "").Trim();
            var p = await context.Persons
                .Include(x => x.Registrations)
                .FirstOrDefaultAsync(x => x.NationId == cleanNationId || x.NationId == nationId);
                
            if (p == null) return NotFound(new { message = "ไม่พบข้อมูลผู้สมัคร" });

            var oldSnapshotDict = BuildPersonSnapshotDict(p, "ก่อนแก้ไขหมายเหตุ");
            var oldRemark = p.Remark;
            p.Remark = dto?.Remark ?? "";

            // Sync to Register table
            var regs = await context.Registers.Where(r => r.NationalId == cleanNationId || r.NationalId == nationId).ToListAsync();
            foreach (var reg in regs)
            {
                reg.Remark = p.Remark;
            }

            // Save history
            var newSnapshotDict = BuildPersonSnapshotDict(p, "แก้ไขหมายเหตุ");
            var jsonOptions = new System.Text.Json.JsonSerializerOptions
            {
                Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
                WriteIndented = false
            };
            var oldHistoryJson = JsonSerializer.Serialize(oldSnapshotDict, jsonOptions);
            var newHistoryJson = JsonSerializer.Serialize(newSnapshotDict, jsonOptions);

            var regId = p.Registrations?.FirstOrDefault()?.Id ?? regs.FirstOrDefault()?.Id ?? 0;
            var historyRecord = new RegisterHistory
            {
                RegisterId = regId,
                EditedByType = caller.Role?.ToLower() ?? "admin",
                CreatedBy = caller.Username ?? "Admin",
                OldData = oldHistoryJson,
                NewData = newHistoryJson,
                CreatedAt = DateTime.UtcNow
            };
            context.RegisterHistories.Add(historyRecord);

            var historyRecordNew = new RegistrationHistoryModel
            {
                RegisterId = regId,
                NationId = p.NationId,
                EditedByType = caller.Role?.ToLower() ?? "admin",
                CreatedBy = caller.Username ?? "Admin",
                OldData = oldHistoryJson,
                NewData = newHistoryJson,
                CreatedAt = DateTime.UtcNow
            };
            context.RegistrationHistoriesNew.Add(historyRecordNew);

            await context.SaveChangesAsync();
            return Ok(new { message = "บันทึกหมายเหตุเรียบร้อยแล้ว", remark = p.Remark });
        }

        // [Authorize(Roles = "Admin")] // Only full admins can delete
        [HttpDelete("trainees/{id}")]
        public async Task<IActionResult> DeleteTrainee(int id, [FromServices] AppDbContext context)
        {
            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, context);
            if (!await backend.Common.BranchScopeHelper.HasMenuPermissionAsync(context, caller, "trainees", requireEdit: true))
            {
                return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์ลบข้อมูลผู้สมัคร/ผู้อบรม" });
            }

            if (caller.IsBranchScoped)
            {
                var reg = await context.Registers.AsNoTracking().FirstOrDefaultAsync(r => r.Id == id);
                var preg = reg == null ? await context.PersonRegistrations.AsNoTracking().FirstOrDefaultAsync(r => r.Id == id) : null;
                var targetNid = reg?.NationalId ?? preg?.NationId;
                if (string.IsNullOrWhiteSpace(targetNid) ||
                    !await backend.Common.BranchScopeHelper.IsPersonInAllowedBranchesAsync(context, targetNid, caller.AllowedBranchIds))
                {
                    return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์ลบข้อมูลผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
                }
            }

            await _repository.DeleteAsync(id);
            return NoContent();
        }

        [HttpGet("trainees/{nationId}/documents")]
        public async Task<IActionResult> GetTraineeDocuments(string nationId, [FromServices] AppDbContext context)
        {
            var cleanNationId = nationId.Replace("-", "");
            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, context);
            if (caller.IsBranchScoped)
            {
                var inBranch = await backend.Common.BranchScopeHelper.IsPersonInAllowedBranchesAsync(context, cleanNationId, caller.AllowedBranchIds);
                if (!inBranch)
                {
                    return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์ดูเอกสารผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
                }
            }

            var rawDocs = await context.PersonDocuments
                .Where(d => d.NationId == cleanNationId)
                .Select(d => new
                {
                    d.Id,
                    d.DocumentType,
                    d.FilePath,
                    d.UploadedAt,
                    d.VerifyStatus,
                    d.RejectReason,
                    d.VerifiedBy,
                    d.VerifiedAt
                })
                .ToListAsync();

            var scheme = Request.Headers["X-Forwarded-Proto"].FirstOrDefault() ?? Request.Scheme;
            var host = Request.Headers["X-Forwarded-Host"].FirstOrDefault() ?? Request.Host.Value;

            var documents = rawDocs.Select(d =>
            {
                var apiPath = $"/api/admin/documents/{d.Id}/file";
                var isExternalUrl = !string.IsNullOrWhiteSpace(d.FilePath) &&
                    (d.FilePath.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
                     d.FilePath.StartsWith("http://", StringComparison.OrdinalIgnoreCase));
                var publicUrl = isExternalUrl
                    ? d.FilePath!
                    : $"{scheme}://{host}{apiPath}";

                return new
                {
                    d.Id,
                    d.DocumentType,
                    DocumentTypeLabel = DocumentVerificationController.GetDocumentTypeLabel(d.DocumentType),
                    FilePath = apiPath,
                    PublicUrl = publicUrl,
                    StorageProvider = isExternalUrl ? "gcs" : "local",
                    d.UploadedAt,
                    VerifyStatus = string.IsNullOrWhiteSpace(d.VerifyStatus) ? "Pending" : d.VerifyStatus,
                    d.RejectReason,
                    d.VerifiedBy,
                    d.VerifiedAt
                };
            }).ToList();

            return Ok(documents);
        }

        [HttpGet("documents/{id}/file")]
        [AllowAnonymous]
        public async Task<IActionResult> GetDocumentFile(int id, [FromServices] AppDbContext context, [FromServices] IWebHostEnvironment env)
        {
            var doc = await context.PersonDocuments.FindAsync(id);
            if (doc == null)
                return NotFound("Document file not found");

            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, context);
            if (caller.IsBranchScoped)
            {
                var inBranch = await backend.Common.BranchScopeHelper.IsPersonInAllowedBranchesAsync(context, doc.NationId, caller.AllowedBranchIds);
                if (!inBranch)
                {
                    return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์ดูเอกสารผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
                }
            }

            if (!string.IsNullOrEmpty(doc.FilePath) &&
                (doc.FilePath.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
                 doc.FilePath.StartsWith("http://", StringComparison.OrdinalIgnoreCase)))
            {
                return Redirect(doc.FilePath);
            }

            if (doc.FileData != null && doc.FileData.Length > 0)
            {
                var contentType = string.IsNullOrEmpty(doc.ContentType) ? "image/jpeg" : doc.ContentType;
                return File(doc.FileData, contentType);
            }

            if (!string.IsNullOrEmpty(doc.FilePath))
            {
                var fullPath = Path.Combine(env.ContentRootPath, doc.FilePath);
                if (System.IO.File.Exists(fullPath))
                {
                    var ext = Path.GetExtension(doc.FilePath).ToLower();
                    var contentType = ext switch
                    {
                        ".png" => "image/png",
                        ".jpg" or ".jpeg" => "image/jpeg",
                        ".gif" => "image/gif",
                        ".pdf" => "application/pdf",
                        _ => "application/octet-stream"
                    };
                    return PhysicalFile(fullPath, contentType);
                }
            }

            return NotFound("Document file not found");
        }

        private static Dictionary<string, object?> BuildPersonSnapshotDict(Person? p, string actionName = "แก้ไขข้อมูลผู้สมัคร/ผู้อบรม")
        {
            if (p == null) return new Dictionary<string, object?>();

            var addrA = p.Addresses?.FirstOrDefault(a => a.AddressType != null && a.AddressType.ToUpper() == "A") 
                        ?? p.Addresses?.FirstOrDefault();
            var addrC = p.Addresses?.FirstOrDefault(a => a.AddressType != null && (a.AddressType.ToUpper() == "C" || a.AddressType.ToUpper() == "M")) 
                        ?? p.Addresses?.LastOrDefault(a => a.AddressType != null && (a.AddressType.ToUpper() == "C" || a.AddressType.ToUpper() == "M"));
            var affil = p.Affiliations?.FirstOrDefault() ?? p.Affiliations?.LastOrDefault();
            var lic = p.Licenses?.FirstOrDefault() ?? p.Licenses?.LastOrDefault();
            var course = p.Courses?.FirstOrDefault() ?? p.Courses?.LastOrDefault();
            var otherObj = p.Others?.FirstOrDefault() ?? p.Others?.LastOrDefault();
            var salesAreas = otherObj?.SalesAreas?.Select(s => s.TerritoriesId?.ToString()).Where(s => !string.IsNullOrEmpty(s)).Select(s => s!).Distinct().OrderBy(x => x).ToList() ?? new List<string>();
            var companies = otherObj?.OtherCompanies?.Select(c => c.CompanyId?.ToString()).Where(s => !string.IsNullOrEmpty(s)).Select(s => s!).Distinct().OrderBy(x => x).ToList() ?? new List<string>();
            var specialties = otherObj?.Specialties?.Select(s => s.ExpertiseId?.ToString()).Where(s => !string.IsNullOrEmpty(s)).Select(s => s!).Distinct().OrderBy(x => x).ToList() ?? new List<string>();
            var prevTrainings = p.Trainings?.Select(t => t.CourseId?.ToString()).Where(s => !string.IsNullOrEmpty(s)).Select(s => s!).Distinct().OrderBy(x => x).ToList() ?? new List<string>();
            var selectedSubjs = p.Courses?.Select(c => c.RenewOtherId?.ToString()).Where(s => !string.IsNullOrEmpty(s)).Select(s => s!).Distinct().OrderBy(x => x).ToList() ?? new List<string>();
            var regObj = p.Registrations?.FirstOrDefault();

            return new Dictionary<string, object?>
            {
                ["NationId"] = p.NationId,
                ["TitleTh"] = p.TitleTh,
                ["FirstNameTh"] = p.FirstNameTh,
                ["MiddleNameTh"] = p.MiddleNameTh,
                ["LastNameTh"] = p.LastNameTh,
                ["TitleOldTh"] = p.TitleOldTh,
                ["FirstNameOldTh"] = p.FirstNameOldTh,
                ["MiddleNameOldTh"] = p.MiddleNameOldTh,
                ["LastNameOldTh"] = p.LastNameOldTh,
                ["BirthDate"] = p.BirthDate?.ToString("yyyy-MM-dd"),
                ["IdCardExpiry"] = p.IdCardExpiry?.ToString("yyyy-MM-dd"),
                ["GenderId"] = p.GenderId,
                ["ReligionId"] = p.ReligionId,
                ["BloodGroupId"] = p.BloodGroupId,
                ["FoodAllergy"] = p.FoodAllergy,
                ["MedicalCondition"] = p.MedicalCondition,
                ["PhoneOtp"] = p.PhoneOtp,
                ["EmailAlt"] = p.EmailAlt,
                ["LineId"] = p.LineId,
                ["Facebook"] = p.Facebook,
                ["Instagram"] = p.Instagram,
                ["EmergencyContactName"] = p.EmergencyContactName,
                ["EmergencyContactPhone"] = p.EmergencyContactPhone,
                ["Remark"] = p.Remark,
                ["HouseNo"] = addrA?.HouseNo,
                ["Moo"] = addrA?.Moo,
                ["Village"] = addrA?.Village,
                ["Soi"] = addrA?.Soi,
                ["Road"] = addrA?.Road,
                ["ProvinceId"] = addrA?.ProvinceId,
                ["DistrictId"] = addrA?.DistrictId,
                ["SubDistrictId"] = addrA?.SubDistrictId,
                ["Postcode"] = addrA?.Postcode,
                ["ContactHouseNo"] = addrC?.HouseNo,
                ["ContactMoo"] = addrC?.Moo,
                ["ContactVillage"] = addrC?.Village,
                ["ContactSoi"] = addrC?.Soi,
                ["ContactRoad"] = addrC?.Road,
                ["ContactProvinceId"] = addrC?.ProvinceId,
                ["ContactDistrictId"] = addrC?.DistrictId,
                ["ContactSubDistrictId"] = addrC?.SubDistrictId,
                ["ContactPostcode"] = addrC?.Postcode,
                ["AgentBranch"] = affil?.BranchId,
                ["BrokerType"] = affil?.BrokerType,
                ["BrokerCompany"] = affil?.BrokerCompany,
                ["BrokerBranch"] = affil?.BrokerBranch,
                ["viriyahAgentCode"] = affil?.ViriyahAgentCode,
                ["oldAgentCodeVoluntary"] = affil?.OldAgentCodeVoluntary,
                ["oldAgentCodeCompulsory"] = affil?.OldAgentCodeCompulsory,
                ["AgentType"] = lic?.CourseType ?? "agent",
                ["LicenseNo"] = lic?.LicenseNo,
                ["LicenseIssueDate"] = lic?.LicenseIssueDate?.ToString("yyyy-MM-dd"),
                ["LicenseExpiryDate"] = lic?.LicenseExpiryDate?.ToString("yyyy-MM-dd"),
                ["CourseType"] = course?.CourseId?.ToString(),
                ["CourseId"] = course?.CourseId,
                ["CourseDateId"] = course?.CourseDateId,
                ["PreviousCourses"] = string.Join(",", prevTrainings),
                ["SelectedSubjects"] = string.Join(",", selectedSubjs),
                ["SalesArea"] = string.Join(",", salesAreas),
                ["InsuranceSpecialty"] = string.Join(",", specialties),
                ["OtherInsuranceCompanies"] = string.Join(",", companies),
                ["MainBusiness"] = otherObj?.OtherBusiness,
                ["InsuranceExperienceYears"] = otherObj?.InsuranceExperienceYears?.ToString(),
                ["DeductionPrivilege"] = regObj?.DeductionPrivilege,
                ["MasterDegreeStatus"] = regObj?.MasterDegreeStatus,
                ["Action"] = actionName
            };
        }

        private static bool IsTrainingPassed(string? status)
        {
            if (string.IsNullOrWhiteSpace(status)) return false;
            var s = status.Trim().ToLowerInvariant();
            if (s.StartsWith("ไม่ผ่าน") || s.StartsWith("ไม่สำเร็จ") || s == "failed" || s == "fail") return false;
            if (s.Contains("1/2") || s.Contains("0 วิชา")) return false;
            return s.Contains("ครบทุกวิชา") || s == "ผ่าน" || s.StartsWith("อนุมัติ") || s == "passed" || s == "pass" || s == "approved" || s == "สำเร็จ";
        }

        public static bool IsBasicCourseMatch(int? courseId, string? courseName, string stampCourseName, string stampCourseCode)
        {
            var target = $"{stampCourseName} {stampCourseCode}".ToLowerInvariant();

            int cid = courseId ?? 0;
            if (cid == 0 && !string.IsNullOrEmpty(courseName))
            {
                var cn = courseName.ToLowerInvariant();
                if (cn.Contains("ขอรับ") && cn.Contains("ตัวแทน")) cid = 1;
                else if (cn.Contains("1") && cn.Contains("ตัวแทน")) cid = 2;
                else if (cn.Contains("2") && cn.Contains("ตัวแทน")) cid = 3;
                else if (cn.Contains("3") && cn.Contains("ตัวแทน")) cid = 4;
                else if (cn.Contains("ขอรับ") && cn.Contains("นายหน้า")) cid = 5;
                else if (cn.Contains("1") && cn.Contains("นายหน้า")) cid = 6;
                else if (cn.Contains("2") && cn.Contains("นายหน้า")) cid = 7;
                else if (cn.Contains("3") && cn.Contains("นายหน้า")) cid = 8;
            }

            switch (cid)
            {
                case 1:
                    return target.Contains("ตว0") || target.Contains("ตว.0") || (target.Contains("ขอรับ") && target.Contains("ตัวแทน"));
                case 2:
                    return target.Contains("ตว1") || target.Contains("ตว.1") || (target.Contains("1") && target.Contains("ตัวแทน"));
                case 3:
                    return target.Contains("ตว2") || target.Contains("ตว.2") || (target.Contains("2") && target.Contains("ตัวแทน"));
                case 4:
                    return target.Contains("ตว3") || target.Contains("ตว.3") || (target.Contains("3") && target.Contains("ตัวแทน"));
                case 5:
                case 11:
                    return target.Contains("นว0") || target.Contains("นว.0") || (target.Contains("ขอรับ") && target.Contains("นายหน้า"));
                case 6:
                    return target.Contains("นว1") || target.Contains("นว.1") || (target.Contains("1") && target.Contains("นายหน้า"));
                case 7:
                    return target.Contains("นว2") || target.Contains("นว.2") || (target.Contains("2") && target.Contains("นายหน้า"));
                case 8:
                    return target.Contains("นว3") || target.Contains("นว.3") || (target.Contains("3") && target.Contains("นายหน้า"));
                default:
                    return false;
            }
        }

        /// <summary>
        /// แจ้งเตือนตัวแทน/นายหน้าที่ใบอนุญาตใกล้หมดอายุ (30 / 60 / 90 วัน หรือหมดอายุแล้ว)
        /// รองรับการจำกัดสิทธิ์ตามสาขาของ branch.manager อัตโนมัติ
        /// </summary>
        [HttpGet("license-expiry-alerts")]
        public async Task<IActionResult> GetLicenseExpiryAlerts(
            [FromServices] AppDbContext context,
            [FromQuery] string window = "90",          // "30" | "60" | "90" | "expired"
            [FromQuery] string filter = "not_passed",  // "not_passed" | "incomplete_50h" | "all"
            [FromQuery] int? branchId = null,
            [FromQuery] string? search = null)
        {
            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, context);
            if (string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงรายงานใบอนุญาตใกล้หมดอายุ" });
            }

            HashSet<string>? allowedNationIds = null;
            if (caller.IsBranchScoped)
            {
                allowedNationIds = await backend.Common.BranchScopeHelper.GetAllowedNationIdsAsync(context, caller.AllowedBranchIds);
            }

            // Use Bangkok date for consistent Thai calendar day countdown
            DateTime today;
            try
            {
                var tz = TimeZoneInfo.FindSystemTimeZoneById("Asia/Bangkok");
                today = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, tz).Date;
            }
            catch
            {
                today = DateTime.UtcNow.AddHours(7).Date;
            }

            var licenses = await context.PersonLicenses
                .AsNoTracking()
                .Where(l => l.NationId != null && l.LicenseExpiryDate != null)
                .Select(l => new { l.NationId, l.LicenseNo, l.LicenseExpiryDate, l.CourseType })
                .ToListAsync();

            // Keep latest/best expiry per NationId (normalized for Buddhist year typos > 2400)
            var licByNation = new Dictionary<string, (string LicenseNo, DateTime ExpiryDate, string CourseType)>(StringComparer.Ordinal);
            foreach (var l in licenses)
            {
                var nid = l.NationId!.Trim();
                if (allowedNationIds != null && !allowedNationIds.Contains(nid)) continue;
                var rawDt = l.LicenseExpiryDate!.Value.Date;
                DateTime normDt = rawDt;
                if (rawDt.Year > 2400)
                {
                    try { normDt = new DateTime(rawDt.Year - 543, rawDt.Month, Math.Min(rawDt.Day, DateTime.DaysInMonth(rawDt.Year - 543, rawDt.Month))); }
                    catch { continue; }
                }
                if (normDt.Year < 2000 || normDt.Year > 2060) continue;

                if (!licByNation.TryGetValue(nid, out var prev) || normDt > prev.ExpiryDate)
                {
                    licByNation[nid] = (l.LicenseNo?.Trim() ?? "", normDt, l.CourseType?.Trim() ?? "");
                }
            }

            // Narrow to persons expiring within <= 90 days OR expired within last 365 days
            var relevantNids = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var kv in licByNation)
            {
                var diff = (kv.Value.ExpiryDate - today).Days;
                if (diff >= -365 && diff <= 90)
                {
                    relevantNids[kv.Key] = diff;
                }
            }

            var relevantIdList = relevantNids.Keys.ToList();

            var personsDict = relevantIdList.Count > 0
                ? await context.Persons
                    .AsNoTracking()
                    .Where(p => p.NationId != null && relevantIdList.Contains(p.NationId))
                    .ToDictionaryAsync(p => p.NationId!)
                : new Dictionary<string, Person>();

            var affList = relevantIdList.Count > 0
                ? await context.PersonAffiliations
                    .AsNoTracking()
                    .Where(a => a.NationId != null && relevantIdList.Contains(a.NationId))
                    .Select(a => new { a.NationId, a.BranchId, a.ViriyahAgentCode })
                    .ToListAsync()
                : new();

            var affByNation = affList
                .GroupBy(a => a.NationId!)
                .ToDictionary(g => g.Key, g => g.First());

            var branchesDict = await context.AgentBranches
                .AsNoTracking()
                .ToDictionaryAsync(b => b.Id, b => b.Name);

            var stampsList = relevantIdList.Count > 0
                ? await context.TrainingResults
                    .AsNoTracking()
                    .Where(t => t.NationId != null && relevantIdList.Contains(t.NationId))
                    .Select(t => new { t.NationId, t.TrainingStatus, t.StampDate })
                    .ToListAsync()
                : new();

            var passedStampsByNation = stampsList
                .Where(t => backend.Services.TrainingImportService.IsTrainingPassed(t.TrainingStatus))
                .GroupBy(t => t.NationId!)
                .ToDictionary(g => g.Key, g => new { Count = g.Count(), LastStamp = g.Max(x => x.StampDate) });

            var t5yList = relevantIdList.Count > 0
                ? await context.PersonTrainings5y
                    .AsNoTracking()
                    .Where(t => t.NationId != null && relevantIdList.Contains(t.NationId) && t.CourseId != null)
                    .Select(t => new { t.NationId, CourseId = t.CourseId!.Value })
                    .ToListAsync()
                : new();

            var t5yCountByNation = t5yList
                .GroupBy(t => t.NationId!)
                .ToDictionary(g => g.Key, g => g.Select(x => x.CourseId).Distinct().Count());

            var thaiMonths = new[] { "", "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค." };
            string FormatThaiShort(DateTime dt) => $"{dt.Day} {thaiMonths[dt.Month]} {dt.Year + 543}";

            // Summary counters across the caller's branch scope (before window/filter/search narrowing)
            int exp30 = 0, exp30NotPassed = 0;
            int exp60 = 0, exp60NotPassed = 0;
            int exp90 = 0, exp90NotPassed = 0;
            int expired365 = 0, expired365NotPassed = 0;
            var branchOptionsMap = new Dictionary<int, (string Name, int Count)>();

            var allRecords = new List<(
                string NationId,
                string FullName,
                string Phone,
                string Email,
                string LicenseNo,
                string LicenseType,
                int? BranchId,
                string BranchName,
                string AgentCode,
                DateTime ExpiryDate,
                string ExpiryThai,
                int DaysRemaining,
                string Urgency,
                int PassedStampsCount,
                int Passed5ySubjects,
                double Hours5y,
                bool HasPassedTraining,
                DateTime? LastStampDate
            )>();

            foreach (var kv in relevantNids)
            {
                var nid = kv.Key;
                var diff = kv.Value;
                if (!personsDict.TryGetValue(nid, out var person)) continue;
                var lic = licByNation[nid];

                affByNation.TryGetValue(nid, out var aff);
                int? bId = aff?.BranchId;
                string bName = bId.HasValue && branchesDict.TryGetValue(bId.Value, out var bn) ? bn : "ไม่ระบุสาขา";

                // Optional branch filter for non-branch-scoped users (for branch.manager, already restricted)
                if (!caller.IsBranchScoped && branchId.HasValue && bId != branchId.Value)
                {
                    // Still collect branch dropdown options before skipping
                    if (bId.HasValue)
                    {
                        branchOptionsMap[bId.Value] = branchOptionsMap.TryGetValue(bId.Value, out var bo)
                            ? (bo.Name, bo.Count + 1)
                            : (bName, 1);
                    }
                    continue;
                }

                if (bId.HasValue)
                {
                    branchOptionsMap[bId.Value] = branchOptionsMap.TryGetValue(bId.Value, out var bo)
                        ? (bo.Name, bo.Count + 1)
                        : (bName, 1);
                }

                passedStampsByNation.TryGetValue(nid, out var stInfo);
                int passedStamps = stInfo?.Count ?? 0;
                int subjects5y = t5yCountByNation.GetValueOrDefault(nid, 0);
                double hours5y = Math.Round(subjects5y * backend.Services.TrainingHoursHelper.DefaultHoursPerSubject, 1);
                bool hasPassed = passedStamps > 0;

                if (diff < 0)
                {
                    expired365++;
                    if (!hasPassed) expired365NotPassed++;
                }
                else
                {
                    if (diff <= 30) { exp30++; if (!hasPassed) exp30NotPassed++; }
                    if (diff <= 60) { exp60++; if (!hasPassed) exp60NotPassed++; }
                    if (diff <= 90) { exp90++; if (!hasPassed) exp90NotPassed++; }
                }

                string urgency = diff < 0 ? "expired"
                    : (diff <= 30 ? "critical_30"
                    : (diff <= 60 ? "warning_60" : "notice_90"));

                var fullName = $"{person.TitleTh}{person.FirstNameTh} {person.LastNameTh}".Trim();
                allRecords.Add((
                    nid,
                    fullName,
                    person.PhoneOtp?.Trim() ?? "",
                    person.EmailAlt?.Trim() ?? "",
                    lic.LicenseNo,
                    lic.CourseType,
                    bId,
                    bName,
                    aff?.ViriyahAgentCode?.Trim() ?? "",
                    lic.ExpiryDate,
                    FormatThaiShort(lic.ExpiryDate),
                    diff,
                    urgency,
                    passedStamps,
                    subjects5y,
                    hours5y,
                    hasPassed,
                    stInfo?.LastStamp
                ));
            }

            // Apply requested window filter
            var win = (window ?? "90").Trim().ToLowerInvariant();
            IEnumerable<dynamic> filtered = allRecords
                .Where(r => win switch
                {
                    "30" => r.DaysRemaining >= 0 && r.DaysRemaining <= 30,
                    "60" => r.DaysRemaining >= 0 && r.DaysRemaining <= 60,
                    "expired" => r.DaysRemaining < 0,
                    _ => r.DaysRemaining >= 0 && r.DaysRemaining <= 90
                })
                .Where(r =>
                {
                    var f = (filter ?? "not_passed").Trim().ToLowerInvariant();
                    if (f == "not_passed") return !r.HasPassedTraining;
                    if (f == "incomplete_50h") return r.Hours5y < backend.Services.TrainingHoursHelper.TargetHours5y;
                    return true;
                })
                .Where(r =>
                {
                    if (string.IsNullOrWhiteSpace(search)) return true;
                    var kw = search.Trim().ToLowerInvariant();
                    return r.NationId.Contains(kw) ||
                           r.FullName.ToLowerInvariant().Contains(kw) ||
                           r.LicenseNo.ToLowerInvariant().Contains(kw) ||
                           r.Phone.Contains(kw) ||
                           r.BranchName.ToLowerInvariant().Contains(kw) ||
                           r.AgentCode.ToLowerInvariant().Contains(kw);
                })
                .OrderBy(r => r.DaysRemaining)
                .ThenBy(r => r.FullName)
                .Select(r => new
                {
                    nationId = r.NationId,
                    fullName = r.FullName,
                    phone = r.Phone,
                    email = r.Email,
                    licenseNo = r.LicenseNo,
                    licenseType = r.LicenseType,
                    branchId = r.BranchId,
                    branchName = r.BranchName,
                    agentCode = r.AgentCode,
                    licenseExpiryDate = r.ExpiryDate.ToString("yyyy-MM-dd"),
                    licenseExpiryThai = r.ExpiryThai,
                    daysRemaining = r.DaysRemaining,
                    urgency = r.Urgency,
                    passedStampsCount = r.PassedStampsCount,
                    passed5ySubjects = r.Passed5ySubjects,
                    hours5y = r.Hours5y,
                    targetHours = backend.Services.TrainingHoursHelper.TargetHours5y,
                    hasPassedTraining = r.HasPassedTraining,
                    lastStampDate = r.LastStampDate
                })
                .ToList();

            var branchOptions = branchOptionsMap
                .Select(kv => new { branchId = kv.Key, branchName = kv.Value.Name, count = kv.Value.Count })
                .OrderBy(b => b.branchName)
                .ToList();

            return Ok(new
            {
                asOfDate = today.ToString("yyyy-MM-dd"),
                isBranchScoped = caller.IsBranchScoped,
                summary = new
                {
                    expiring30 = exp30,
                    expiring30NotPassed = exp30NotPassed,
                    expiring60 = exp60,
                    expiring60NotPassed = exp60NotPassed,
                    expiring90 = exp90,
                    expiring90NotPassed = exp90NotPassed,
                    expiredWithin365 = expired365,
                    expiredWithin365NotPassed = expired365NotPassed
                },
                branches = branchOptions,
                total = filtered.Count(),
                items = filtered
            });
        }
    }

    public class TraineeRemarkDto
    {
        public string? Remark { get; set; }
    }
}
