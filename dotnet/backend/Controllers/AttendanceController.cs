using System;
using System.Collections.Generic;
using System.IdentityModel.Tokens.Jwt;
using System.Linq;
using System.Security.Claims;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Serilog;
using backend.Common;
using backend.Data;
using backend.Models;
using backend.Services;

namespace backend.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class AttendanceController : ControllerBase
    {
        private readonly AppDbContext _context;

        public AttendanceController(AppDbContext context)
        {
            _context = context;
        }

        private static string GetCallerUsername(HttpContext httpContext)
        {
            var name = httpContext.User?.FindFirst(ClaimTypes.Name)?.Value
                    ?? httpContext.User?.FindFirst("unique_name")?.Value
                    ?? httpContext.User?.FindFirst("username")?.Value;
            if (!string.IsNullOrWhiteSpace(name)) return name;

            var authHeader = httpContext.Request.Headers["Authorization"].FirstOrDefault();
            if (!string.IsNullOrWhiteSpace(authHeader) && authHeader.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            {
                try
                {
                    var handler = new JwtSecurityTokenHandler();
                    var tokenStr = authHeader.Substring("Bearer ".Length).Trim();
                    if (handler.CanReadToken(tokenStr))
                    {
                        var jwt = handler.ReadJwtToken(tokenStr);
                        return jwt.Claims.FirstOrDefault(c =>
                            c.Type == ClaimTypes.Name || c.Type == "unique_name" || c.Type == "username")?.Value ?? "staff";
                    }
                }
                catch { }
            }
            return "staff";
        }

        private static DateTime GetBangkokNow()
        {
            try
            {
                var tz = TimeZoneInfo.FindSystemTimeZoneById("Asia/Bangkok");
                return TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, tz);
            }
            catch
            {
                return DateTime.UtcNow.AddHours(7);
            }
        }

        private static string BuildSessionKey(int? courseId, int? dateId, int? renewOtherId)
        {
            if (renewOtherId.HasValue && renewOtherId.Value > 0)
                return $"ro:{renewOtherId.Value}";
            if (courseId.HasValue && courseId.Value > 0 && dateId.HasValue && dateId.Value > 0)
                return $"c:{courseId.Value}_d:{dateId.Value}";
            if (courseId.HasValue && courseId.Value > 0)
                return $"c:{courseId.Value}";
            return "general";
        }

        private static string ExtractNationIdFromInput(string? rawInput)
        {
            if (string.IsNullOrWhiteSpace(rawInput)) return string.Empty;
            var text = rawInput.Trim();

            // 1. If full URL was scanned (e.g. https://.../admin/attendance?checkin=XYZ or /enquiry/?code=XYZ)
            var urlParamMatch = Regex.Match(text, @"[?&](?:checkin|code|token)=([^&\s]+)", RegexOptions.IgnoreCase);
            if (urlParamMatch.Success)
            {
                text = Uri.UnescapeDataString(urlParamMatch.Groups[1].Value).Trim();
            }

            // 2. Strip optional VCHECKIN: prefix
            if (text.StartsWith("VCHECKIN:", StringComparison.OrdinalIgnoreCase))
            {
                text = text.Substring("VCHECKIN:".Length).Trim();
            }

            // 3. Try decrypting secure encrypted code first
            if (text.Length != 13 || !text.All(char.IsDigit))
            {
                var decrypted = CitizenIdSecurity.Decrypt(text);
                if (!string.IsNullOrWhiteSpace(decrypted))
                {
                    return decrypted.Trim();
                }
            }

            // 4. Fallback: raw digits (13-digit national ID)
            var digits = new string(text.Where(char.IsDigit).ToArray());
            return digits.Length == 13 ? digits : string.Empty;
        }

        private static string NormalizeCompact(string? text)
        {
            if (string.IsNullOrWhiteSpace(text)) return string.Empty;
            return Regex.Replace(text, @"\s+", "").ToLowerInvariant();
        }

        private static readonly Regex RenewOtherTokenRegex = new(@"\[([^\]]*25\d{2}[^\]]*)\]\s*:?\s*(.*)$", RegexOptions.Compiled);

        /// <summary>
        /// Maps each mst_renew_other.id -> HashSet&lt;NationId&gt; of all trainees who registered for that exact (date, subject) round,
        /// combining register.renew_other (primary source storing exact "[Date] : Subject" tokens) and new personcourse rows.
        /// </summary>
        private async Task<Dictionary<int, HashSet<string>>> BuildRenewOtherRegistrantsMapAsync(
            List<MstRenewOther> renewOthers,
            Dictionary<int, MstRenewDate> dates,
            Dictionary<int, string> subjects,
            HashSet<string>? allowedNationIds = null)
        {
            var result = renewOthers.ToDictionary(ro => ro.Id, _ => new HashSet<string>(StringComparer.Ordinal));

            // Index mst_renew_other by exact normalized date display for O(1) lookup per token
            var roByDateDisplay = new Dictionary<string, List<(int RoId, string CompactSubject)>>(StringComparer.OrdinalIgnoreCase);
            foreach (var ro in renewOthers)
            {
                if (!dates.TryGetValue(ro.DateId, out var dObj) || string.IsNullOrWhiteSpace(dObj.CourseDateDisplay)) continue;
                var dKey = NormalizeCompact(dObj.CourseDateDisplay);
                var sKey = subjects.TryGetValue(ro.SubjectId, out var sName) ? NormalizeCompact(sName) : "";
                if (!roByDateDisplay.TryGetValue(dKey, out var list))
                {
                    list = new List<(int, string)>();
                    roByDateDisplay[dKey] = list;
                }
                list.Add((ro.Id, sKey));
            }

            // 1. Parse register.renew_other (contains exact "[Pillar X] [8 ตุลาคม 2569] : SubjectName" entries)
            var regRows = await _context.Registers
                .AsNoTracking()
                .Where(r => r.NationalId != null && r.RenewOther != null && r.RenewOther != "")
                .Select(r => new { r.NationalId, r.RenewOther })
                .ToListAsync();

            foreach (var r in regRows)
            {
                var nid = r.NationalId!.Trim();
                if (allowedNationIds != null && !allowedNationIds.Contains(nid)) continue;

                var parts = r.RenewOther!.Split(new[] { ';', '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries);
                foreach (var rawPart in parts)
                {
                    var part = rawPart.Trim();
                    if (string.IsNullOrEmpty(part)) continue;

                    var m = RenewOtherTokenRegex.Match(part);
                    if (!m.Success) continue;

                    var tokenDate = NormalizeCompact(m.Groups[1].Value);
                    var tokenSubj = NormalizeCompact(m.Groups[2].Value);
                    if (string.IsNullOrEmpty(tokenDate) || string.IsNullOrEmpty(tokenSubj)) continue;

                    if (roByDateDisplay.TryGetValue(tokenDate, out var candidates))
                    {
                        foreach (var (roId, compactSubj) in candidates)
                        {
                            if (!string.IsNullOrEmpty(compactSubj) &&
                                (tokenSubj.Contains(compactSubj) || compactSubj.Contains(tokenSubj)))
                            {
                                result[roId].Add(nid);
                            }
                        }
                    }
                }
            }

            // 2. Also union any personcourse rows that explicitly match (RenewOtherId == ro.Id && CourseDateId == ro.DateId)
            //    or RenewOtherId > 17 (guaranteed mst_renew_other.id, not legacy 1..17 subject_id)
            var roIdToDateId = renewOthers.ToDictionary(ro => ro.Id, ro => ro.DateId);
            var pcRoRows = await _context.PersonCourses
                .AsNoTracking()
                .Where(pc => pc.NationId != null && pc.RenewOtherId.HasValue && (pc.RenewOtherId.Value > 17 || pc.CourseDateId.HasValue))
                .Select(pc => new { pc.NationId, pc.RenewOtherId, pc.CourseDateId })
                .ToListAsync();

            foreach (var pc in pcRoRows)
            {
                var nid = pc.NationId!.Trim();
                if (allowedNationIds != null && !allowedNationIds.Contains(nid)) continue;
                int roId = pc.RenewOtherId!.Value;
                if (!roIdToDateId.TryGetValue(roId, out var expectedDateId)) continue;
                if (roId > 17 || (pc.CourseDateId.HasValue && pc.CourseDateId.Value == expectedDateId))
                {
                    result[roId].Add(nid);
                }
            }

            return result;
        }

        /// <summary>
        /// ดึงรายการรอบหลักสูตรทั้งหมด และรายการสาขา (จำกัดสิทธิ์ตาม branch.manager)
        /// </summary>
        [HttpGet("sessions")]
        public async Task<IActionResult> GetSessions()
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงระบบใบลงชื่อเข้าอบรม" });

            HashSet<string>? allowedNationIds = null;
            if (caller.IsBranchScoped)
            {
                allowedNationIds = await BranchScopeHelper.GetAllowedNationIdsAsync(_context, caller.AllowedBranchIds);
            }

            var basics = await _context.RenewBasics.AsNoTracking().OrderBy(b => b.Id).ToListAsync();
            var basicById = basics.ToDictionary(b => b.Id);
            var dates = await _context.RenewDates.AsNoTracking().ToDictionaryAsync(d => d.Id);
            var subjects = await _context.RenewCourses.AsNoTracking().ToDictionaryAsync(c => c.Id, c => c.Name);
            var renewOthers = await _context.RenewOthers.AsNoTracking().ToListAsync();
            var allBranches = await _context.AgentBranches.AsNoTracking().OrderBy(b => b.Name).ToListAsync();

            var personCourses = await _context.PersonCourses
                .AsNoTracking()
                .Where(pc => pc.NationId != null)
                .Select(pc => new { pc.NationId, pc.CourseId, pc.CourseDateId, pc.RenewOtherId })
                .ToListAsync();

            if (allowedNationIds != null)
            {
                personCourses = personCourses.Where(pc => allowedNationIds.Contains(pc.NationId!.Trim())).ToList();
            }

            var checkinsBySession = (await _context.AttendanceCheckins
                .AsNoTracking()
                .Where(c => allowedNationIds == null || allowedNationIds.Contains(c.NationId))
                .GroupBy(c => c.SessionKey)
                .Select(g => new { Key = g.Key, Count = g.Count() })
                .ToListAsync())
                .ToDictionary(x => x.Key, x => x.Count);

            var sessions = new List<object>();

            // A. Basic & Renew 1-3 courses: include ALL distinct (CourseId, CourseDateId) pairs that actually have registrants,
            //    plus default mst_renew_basic definitions so every active round is selectable!
            var basicCountMap = personCourses
                .Where(pc => pc.CourseId.HasValue && pc.CourseId.Value != 9 && pc.CourseId.Value != 10 && (!pc.RenewOtherId.HasValue || pc.RenewOtherId.Value == 0))
                .GroupBy(pc => (CourseId: pc.CourseId!.Value, DateId: pc.CourseDateId ?? 0))
                .ToDictionary(g => g.Key, g => g.Select(x => x.NationId!.Trim()).Distinct().Count());

            var basicPairs = new HashSet<(int CourseId, int DateId)>(basicCountMap.Keys.Where(k => k.DateId > 0));
            foreach (var b in basics)
            {
                if (b.CourseName.Contains("4 เป็นต้นไป")) continue;
                var dId = b.DateId ?? 0;
                if (dId > 0) basicPairs.Add((b.Id, dId));
            }

            var orderedBasicPairs = basicPairs
                .OrderBy(p => p.CourseId)
                .ThenBy(p => dates.TryGetValue(p.DateId, out var d) ? d.CourseDate : DateTime.MaxValue)
                .ToList();

            foreach (var (cid, dId) in orderedBasicPairs)
            {
                basicById.TryGetValue(cid, out var bObj);
                if (bObj != null && bObj.CourseName.Contains("4 เป็นต้นไป")) continue;
                dates.TryGetValue(dId, out var dObj);
                var key = BuildSessionKey(cid, dId > 0 ? dId : null, null);
                int regCnt = basicCountMap.GetValueOrDefault((cid, dId), 0);

                sessions.Add(new
                {
                    sessionKey = key,
                    type = "basic",
                    courseId = (int?)cid,
                    dateId = dId > 0 ? (int?)dId : null,
                    renewOtherId = (int?)null,
                    courseName = bObj?.CourseName ?? $"หลักสูตร #{cid}",
                    subjectName = "",
                    dateDisplay = dObj?.CourseDateDisplay ?? "-",
                    courseDate = dObj?.CourseDate.ToString("yyyy-MM-dd") ?? "",
                    registeredCount = regCnt,
                    checkedInCount = checkinsBySession.GetValueOrDefault(key, 0)
                });
            }

            // B. Renew 4+ sessions (mst_renew_other): match exact registrants from register.renew_other + personcourse
            var roRegistrantsMap = await BuildRenewOtherRegistrantsMapAsync(renewOthers, dates, subjects, allowedNationIds);

            var orderedRenewOthers = renewOthers
                .OrderBy(ro => dates.TryGetValue(ro.DateId, out var d) ? d.CourseDate : DateTime.MaxValue)
                .ThenBy(ro => ro.PillarId)
                .ThenBy(ro => ro.Id)
                .ToList();

            foreach (var ro in orderedRenewOthers)
            {
                dates.TryGetValue(ro.DateId, out var dObj);
                var subName = subjects.TryGetValue(ro.SubjectId, out var sn) ? sn : $"วิชา #{ro.SubjectId}";
                var key = BuildSessionKey(null, ro.DateId, ro.Id);
                int regCnt = roRegistrantsMap.TryGetValue(ro.Id, out var set) ? set.Count : 0;

                sessions.Add(new
                {
                    sessionKey = key,
                    type = "renew4",
                    courseId = (int?)null,
                    dateId = (int?)ro.DateId,
                    renewOtherId = (int?)ro.Id,
                    courseName = "ขอต่อใบอนุญาตครั้งที่ 4 เป็นต้นไป",
                    subjectName = subName,
                    dateDisplay = dObj?.CourseDateDisplay ?? "-",
                    courseDate = dObj?.CourseDate.ToString("yyyy-MM-dd") ?? "",
                    registeredCount = regCnt,
                    checkedInCount = checkinsBySession.GetValueOrDefault(key, 0)
                });
            }

            var filteredBranches = caller.IsBranchScoped
                ? allBranches.Where(b => caller.AllowedBranchIds.Contains(b.Id)).ToList()
                : allBranches;

            return Ok(new
            {
                isBranchScoped = caller.IsBranchScoped,
                canCheckIn = !string.Equals(caller.Role, "Viewer", StringComparison.OrdinalIgnoreCase),
                branches = filteredBranches.Select(b => BranchContactHelper.ToDto(b)).ToList(),
                sessions
            });
        }

        /// <summary>
        /// ดึงรายชื่อผู้ลงทะเบียนสำหรับใบลงชื่อเข้าอบรม (Attendance Sheet) แยกตามรอบ/สาขา พร้อมสถานะ Check-in
        /// </summary>
        [HttpGet("sheet")]
        public async Task<IActionResult> GetAttendanceSheet(
            [FromQuery] int? courseId = null,
            [FromQuery] int? dateId = null,
            [FromQuery] int? renewOtherId = null,
            [FromQuery] int? branchId = null,
            [FromQuery] string? search = null)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงใบลงชื่อเข้าอบรม" });

            var allBranches = await _context.AgentBranches.AsNoTracking().ToListAsync();
            var branchDict = allBranches.ToDictionary(b => b.Id);

            // Enforce branch scoping for branch.manager
            HashSet<int>? targetBranchIds = null;
            if (caller.IsBranchScoped)
            {
                targetBranchIds = new HashSet<int>(caller.AllowedBranchIds);
                if (branchId.HasValue && targetBranchIds.Contains(branchId.Value))
                {
                    targetBranchIds = new HashSet<int> { branchId.Value };
                }
            }
            else if (branchId.HasValue && branchId.Value > 0)
            {
                targetBranchIds = new HashSet<int> { branchId.Value };
            }

            // Build session metadata & sessionKey
            var sessionKey = BuildSessionKey(courseId, dateId, renewOtherId);
            string courseName = "ทุกหลักสูตร";
            string subjectName = "";
            string dateDisplay = "-";

            if (renewOtherId.HasValue && renewOtherId.Value > 0)
            {
                var ro = await _context.RenewOthers.AsNoTracking().FirstOrDefaultAsync(x => x.Id == renewOtherId.Value);
                if (ro != null)
                {
                    courseName = "ขอต่อใบอนุญาตเป็นตัวแทน/นายหน้าประกันวินาศภัย ครั้งที่ 4 เป็นต้นไป";
                    var sub = await _context.RenewCourses.AsNoTracking().FirstOrDefaultAsync(x => x.Id == ro.SubjectId);
                    var dt = await _context.RenewDates.AsNoTracking().FirstOrDefaultAsync(x => x.Id == ro.DateId);
                    subjectName = sub?.Name ?? $"วิชา #{ro.SubjectId}";
                    dateDisplay = dt?.CourseDateDisplay ?? "-";
                }
            }
            else if (courseId.HasValue && courseId.Value > 0)
            {
                var basic = await _context.RenewBasics.AsNoTracking().FirstOrDefaultAsync(x => x.Id == courseId.Value);
                courseName = basic?.CourseName ?? $"หลักสูตร #{courseId.Value}";
                int dLookup = dateId ?? basic?.DateId ?? 0;
                if (dLookup > 0)
                {
                    var dt = await _context.RenewDates.AsNoTracking().FirstOrDefaultAsync(x => x.Id == dLookup);
                    dateDisplay = dt?.CourseDateDisplay ?? "-";
                }
            }

            var sessionLabel = string.IsNullOrEmpty(subjectName)
                ? $"{courseName} ({dateDisplay})"
                : $"{courseName} — {subjectName} ({dateDisplay})";

            // Find candidate NationIds registered for this session
            HashSet<string> candidateNids;
            if (renewOtherId.HasValue && renewOtherId.Value > 0)
            {
                var ro = await _context.RenewOthers.AsNoTracking().FirstOrDefaultAsync(x => x.Id == renewOtherId.Value);
                if (ro != null)
                {
                    var dDict = await _context.RenewDates.AsNoTracking().Where(d => d.Id == ro.DateId).ToDictionaryAsync(d => d.Id);
                    var sDict = await _context.RenewCourses.AsNoTracking().Where(c => c.Id == ro.SubjectId).ToDictionaryAsync(c => c.Id, c => c.Name);
                    var map = await BuildRenewOtherRegistrantsMapAsync(new List<MstRenewOther> { ro }, dDict, sDict, null);
                    candidateNids = map.TryGetValue(ro.Id, out var set) ? set : new HashSet<string>(StringComparer.Ordinal);
                }
                else
                {
                    candidateNids = new HashSet<string>(StringComparer.Ordinal);
                }
            }
            else if (courseId.HasValue && courseId.Value > 0)
            {
                var q = _context.PersonCourses
                    .AsNoTracking()
                    .Where(pc => pc.CourseId == courseId.Value && pc.NationId != null);
                if (dateId.HasValue && dateId.Value > 0)
                {
                    candidateNids = (await q.Where(pc => pc.CourseDateId == dateId.Value).Select(pc => pc.NationId!).Distinct().ToListAsync())
                        .ToHashSet(StringComparer.Ordinal);
                }
                else
                {
                    candidateNids = (await q.Select(pc => pc.NationId!).Distinct().ToListAsync()).ToHashSet(StringComparer.Ordinal);
                }
            }
            else
            {
                candidateNids = (await _context.Persons
                    .AsNoTracking()
                    .Where(p => p.NationId != null)
                    .Select(p => p.NationId!)
                    .ToListAsync())
                    .ToHashSet(StringComparer.Ordinal);
            }

            // Include walk-ins who already checked in to this sessionKey even if not originally registered in that round
            var existingCheckins = await _context.AttendanceCheckins
                .AsNoTracking()
                .Where(c => c.SessionKey == sessionKey)
                .ToListAsync();

            var checkinByNation = existingCheckins
                .GroupBy(c => c.NationId.Trim())
                .ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.CheckedInAt).First(), StringComparer.Ordinal);

            foreach (var cnid in checkinByNation.Keys) candidateNids.Add(cnid);

            // Narrow by branch if specified or branch-scoped
            var affRows = await _context.PersonAffiliations
                .AsNoTracking()
                .Where(a => a.NationId != null)
                .Select(a => new { a.NationId, a.BranchId, a.ViriyahAgentCode })
                .ToListAsync();

            var affByNation = affRows
                .GroupBy(a => a.NationId!.Trim())
                .ToDictionary(g => g.Key, g => g.First(), StringComparer.Ordinal);

            if (targetBranchIds != null)
            {
                candidateNids = candidateNids
                    .Where(nid => affByNation.TryGetValue(nid, out var a) && a.BranchId.HasValue && targetBranchIds.Contains(a.BranchId.Value))
                    .ToHashSet(StringComparer.Ordinal);
            }

            var nidList = candidateNids.ToList();
            var persons = nidList.Count <= 500
                ? await _context.Persons.AsNoTracking().Where(p => p.NationId != null && nidList.Contains(p.NationId)).ToListAsync()
                : (await _context.Persons.AsNoTracking().ToListAsync()).Where(p => p.NationId != null && candidateNids.Contains(p.NationId)).ToList();

            var licenses = nidList.Count <= 500
                ? await _context.PersonLicenses.AsNoTracking().Where(l => l.NationId != null && nidList.Contains(l.NationId)).ToListAsync()
                : (await _context.PersonLicenses.AsNoTracking().ToListAsync()).Where(l => l.NationId != null && candidateNids.Contains(l.NationId)).ToList();

            var licByNation = licenses
                .GroupBy(l => l.NationId!.Trim())
                .ToDictionary(g => g.Key, g => g.Select(x => x.LicenseNo?.Trim()).FirstOrDefault(x => !string.IsNullOrEmpty(x)) ?? "", StringComparer.Ordinal);

            var items = persons.Select(p =>
            {
                var nid = p.NationId!.Trim();
                affByNation.TryGetValue(nid, out var aff);
                int? bId = aff?.BranchId;
                string bName = bId.HasValue && branchDict.TryGetValue(bId.Value, out var br) ? br.Name : "ไม่ระบุสาขา";
                checkinByNation.TryGetValue(nid, out var ck);

                return new
                {
                    nationId = nid,
                    maskedNationId = CitizenIdSecurity.Mask(nid),
                    secureCode = CitizenIdSecurity.Encrypt(nid),
                    fullName = $"{p.TitleTh}{p.FirstNameTh} {p.LastNameTh}".Trim(),
                    phone = p.PhoneOtp?.Trim() ?? "",
                    email = p.EmailAlt?.Trim() ?? "",
                    licenseNo = licByNation.GetValueOrDefault(nid, ""),
                    branchId = bId,
                    branchName = bName,
                    agentCode = aff?.ViriyahAgentCode?.Trim() ?? "",
                    checkedIn = ck != null,
                    checkinId = ck?.Id,
                    checkedInAt = ck?.CheckedInAt.ToString("yyyy-MM-dd HH:mm:ss"),
                    checkedInTimeDisplay = ck?.CheckedInAt.ToString("HH:mm น."),
                    checkedInBy = ck?.CheckedInBy,
                    method = ck?.Method,
                    note = ck?.Note
                };
            }).ToList();

            if (!string.IsNullOrWhiteSpace(search))
            {
                var kw = search.Trim().ToLowerInvariant();
                items = items.Where(x =>
                    x.nationId.Contains(kw) ||
                    x.fullName.ToLowerInvariant().Contains(kw) ||
                    x.licenseNo.ToLowerInvariant().Contains(kw) ||
                    x.phone.Contains(kw) ||
                    x.branchName.ToLowerInvariant().Contains(kw) ||
                    x.agentCode.ToLowerInvariant().Contains(kw)).ToList();
            }

            items = items
                .OrderBy(x => x.branchName)
                .ThenBy(x => x.fullName)
                .ToList();

            // Resolve branch contact info if a single branch is active/selected
            BranchContactDto? selectedBranchContact = null;
            if (targetBranchIds != null && targetBranchIds.Count == 1)
            {
                var singleId = targetBranchIds.First();
                if (branchDict.TryGetValue(singleId, out var br))
                {
                    selectedBranchContact = BranchContactHelper.ToDto(br);
                }
            }

            int totalReg = items.Count;
            int checkedInCnt = items.Count(x => x.checkedIn);
            double rate = totalReg > 0 ? Math.Round(checkedInCnt * 100.0 / totalReg, 1) : 0;

            return Ok(new
            {
                sessionKey,
                sessionLabel,
                courseName,
                subjectName,
                dateDisplay,
                branchContact = selectedBranchContact,
                summary = new
                {
                    totalRegistered = totalReg,
                    checkedInCount = checkedInCnt,
                    pendingCount = Math.Max(0, totalReg - checkedInCnt),
                    checkinRatePercent = rate
                },
                items
            });
        }

        public class CheckInRequest
        {
            public string CodeOrNationId { get; set; } = string.Empty;
            public string? SessionKey { get; set; }
            public string? SessionLabel { get; set; }
            public int? CourseId { get; set; }
            public int? DateId { get; set; }
            public int? RenewOtherId { get; set; }
            public string Method { get; set; } = "qr"; // "qr" | "manual"
            public string? Note { get; set; }
        }

        /// <summary>
        /// บันทึกการ Check-in เข้าห้องอบรม (รองรับสแกน QR Code เข้ารหัส หรือกรอกเลขบัตรประชาชน)
        /// </summary>
        [HttpPost("checkin")]
        public async Task<IActionResult> CheckIn([FromBody] CheckInRequest req)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!await BranchScopeHelper.HasMenuPermissionAsync(_context, caller, "attendance", requireEdit: true))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์บันทึกการ Check-in เข้าอบรม" });
            }

            var nationId = ExtractNationIdFromInput(req?.CodeOrNationId);
            if (string.IsNullOrEmpty(nationId))
            {
                return BadRequest(new { message = "รหัส QR Code หรือเลขบัตรประชาชนไม่ถูกต้อง (ต้องเป็น QR ของระบบ หรือเลขบัตร 13 หลัก)" });
            }

            var person = await _context.Persons.AsNoTracking().FirstOrDefaultAsync(p => p.NationId == nationId);
            if (person == null)
            {
                return NotFound(new { message = $"ไม่พบข้อมูลผู้สมัครเลขบัตร {CitizenIdSecurity.Mask(nationId)} ในระบบ" });
            }

            var aff = await _context.PersonAffiliations.AsNoTracking().FirstOrDefaultAsync(a => a.NationId == nationId);
            if (caller.IsBranchScoped && !await BranchScopeHelper.IsPersonInAllowedBranchesAsync(_context, nationId, caller.AllowedBranchIds))
            {
                return StatusCode(403, new { message = "ไม่สามารถ Check-in ผู้เข้าอบรมนอกสาขาที่ท่านดูแลได้" });
            }

            var lic = await _context.PersonLicenses.AsNoTracking().FirstOrDefaultAsync(l => l.NationId == nationId);
            var branch = aff?.BranchId != null
                ? await _context.AgentBranches.AsNoTracking().FirstOrDefaultAsync(b => b.Id == aff.BranchId.Value)
                : null;

            var sessionKey = !string.IsNullOrWhiteSpace(req?.SessionKey)
                ? req.SessionKey.Trim()
                : BuildSessionKey(req?.CourseId, req?.DateId, req?.RenewOtherId);

            var fullName = $"{person.TitleTh}{person.FirstNameTh} {person.LastNameTh}".Trim();
            var traineeDto = new
            {
                nationId,
                maskedNationId = CitizenIdSecurity.Mask(nationId),
                fullName,
                phone = person.PhoneOtp ?? "",
                licenseNo = lic?.LicenseNo ?? "",
                branchName = branch?.Name ?? "ไม่ระบุสาขา",
                agentCode = aff?.ViriyahAgentCode ?? ""
            };

            var existing = await _context.AttendanceCheckins
                .FirstOrDefaultAsync(c => c.NationId == nationId && c.SessionKey == sessionKey);

            if (existing != null)
            {
                return Ok(new
                {
                    alreadyCheckedIn = true,
                    message = $"{fullName} ได้ Check-in รอบนี้แล้วเมื่อเวลา {existing.CheckedInAt:HH:mm น.}",
                    trainee = traineeDto,
                    checkin = new
                    {
                        id = existing.Id,
                        sessionKey = existing.SessionKey,
                        checkedInAt = existing.CheckedInAt.ToString("yyyy-MM-dd HH:mm:ss"),
                        checkedInTimeDisplay = existing.CheckedInAt.ToString("HH:mm น."),
                        checkedInBy = existing.CheckedInBy,
                        method = existing.Method
                    }
                });
            }

            var nowBkk = GetBangkokNow();
            var callerName = GetCallerUsername(HttpContext);
            var entry = new TrnAttendanceCheckin
            {
                NationId = nationId,
                CourseId = req?.CourseId,
                CourseDateId = req?.DateId,
                RenewOtherId = req?.RenewOtherId,
                SessionKey = sessionKey,
                SessionLabel = req?.SessionLabel?.Trim(),
                BranchId = aff?.BranchId,
                CheckedInAt = nowBkk,
                CheckedInBy = callerName,
                Method = string.IsNullOrWhiteSpace(req?.Method) ? "qr" : req.Method.Trim().ToLowerInvariant(),
                Note = req?.Note?.Trim()
            };

            _context.AttendanceCheckins.Add(entry);
            await _context.SaveChangesAsync();

            Log.Information("Attendance Check-in: {NationId} ({FullName}) session={SessionKey} method={Method} by={User}",
                nationId, fullName, sessionKey, entry.Method, callerName);

            return Ok(new
            {
                alreadyCheckedIn = false,
                message = $"เช็คอินสำเร็จ — {fullName} ({nowBkk:HH:mm น.})",
                trainee = traineeDto,
                checkin = new
                {
                    id = entry.Id,
                    sessionKey = entry.SessionKey,
                    checkedInAt = entry.CheckedInAt.ToString("yyyy-MM-dd HH:mm:ss"),
                    checkedInTimeDisplay = entry.CheckedInAt.ToString("HH:mm น."),
                    checkedInBy = entry.CheckedInBy,
                    method = entry.Method
                }
            });
        }

        public class BatchCheckInRequest
        {
            public List<string> NationIds { get; set; } = new();
            public string? SessionKey { get; set; }
            public string? SessionLabel { get; set; }
            public int? CourseId { get; set; }
            public int? DateId { get; set; }
            public int? RenewOtherId { get; set; }
            public string Method { get; set; } = "admin_checkbox";
        }

        /// <summary>
        /// บันทึก Check-in แทนแบบกลุ่ม (หลายคนพร้อมกัน) สำหรับ Admin / Branch Manager
        /// </summary>
        [HttpPost("batch-checkin")]
        public async Task<IActionResult> BatchCheckIn([FromBody] BatchCheckInRequest req)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!await BranchScopeHelper.HasMenuPermissionAsync(_context, caller, "attendance", requireEdit: true))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์บันทึกการ Check-in เข้าอบรม" });
            }

            var targetIds = (req?.NationIds ?? new List<string>())
                .Where(x => !string.IsNullOrWhiteSpace(x))
                .Select(x => x.Trim())
                .Distinct(StringComparer.Ordinal)
                .ToList();

            if (targetIds.Count == 0)
                return BadRequest(new { message = "กรุณาเลือกรายชื่อผู้เข้าอบรมอย่างน้อย 1 คน" });

            var sessionKey = !string.IsNullOrWhiteSpace(req?.SessionKey)
                ? req.SessionKey.Trim()
                : BuildSessionKey(req?.CourseId, req?.DateId, req?.RenewOtherId);

            // Enforce branch scope (supports both BranchId and fallback BrokerBranch)
            var affMap = (await _context.PersonAffiliations
                .AsNoTracking()
                .Where(a => a.NationId != null && targetIds.Contains(a.NationId))
                .Select(a => new { a.NationId, a.BranchId })
                .ToListAsync())
                .GroupBy(a => a.NationId!.Trim())
                .ToDictionary(g => g.Key, g => g.First().BranchId, StringComparer.Ordinal);

            if (caller.IsBranchScoped)
            {
                var allowedNids = await BranchScopeHelper.GetAllowedNationIdsAsync(_context, caller.AllowedBranchIds);
                targetIds = targetIds
                    .Where(nid => allowedNids.Contains(nid))
                    .ToList();
            }

            var existingSet = (await _context.AttendanceCheckins
                .AsNoTracking()
                .Where(c => c.SessionKey == sessionKey && targetIds.Contains(c.NationId))
                .Select(c => c.NationId)
                .ToListAsync())
                .ToHashSet(StringComparer.Ordinal);

            var nowBkk = GetBangkokNow();
            var callerName = GetCallerUsername(HttpContext);
            var method = string.IsNullOrWhiteSpace(req?.Method) ? "admin_checkbox" : req.Method.Trim().ToLowerInvariant();

            int inserted = 0;
            foreach (var nid in targetIds)
            {
                if (existingSet.Contains(nid)) continue;
                affMap.TryGetValue(nid, out var bId);
                _context.AttendanceCheckins.Add(new TrnAttendanceCheckin
                {
                    NationId = nid,
                    CourseId = req?.CourseId,
                    CourseDateId = req?.DateId,
                    RenewOtherId = req?.RenewOtherId,
                    SessionKey = sessionKey,
                    SessionLabel = req?.SessionLabel?.Trim(),
                    BranchId = bId,
                    CheckedInAt = nowBkk,
                    CheckedInBy = callerName,
                    Method = method
                });
                existingSet.Add(nid);
                inserted++;
            }

            if (inserted > 0)
            {
                await _context.SaveChangesAsync();
            }

            Log.Information("Attendance BatchCheckIn: session={SessionKey} inserted={Inserted}/{Total} by={User}",
                sessionKey, inserted, targetIds.Count, callerName);

            return Ok(new
            {
                message = $"เช็คอินแทนเรียบร้อยแล้ว {inserted} คน (ข้ามที่เช็คอินไว้แล้ว {targetIds.Count - inserted} คน)",
                insertedCount = inserted,
                skippedCount = targetIds.Count - inserted
            });
        }

        /// <summary>
        /// ยกเลิกการ Check-in (กรณีสแกนหรือกดเช็คอินผิดพลาด)
        /// </summary>
        [HttpDelete("checkin/{id}")]
        public async Task<IActionResult> UndoCheckIn(int id)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!await BranchScopeHelper.HasMenuPermissionAsync(_context, caller, "attendance", requireEdit: true))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ยกเลิกการ Check-in" });
            }

            var entry = await _context.AttendanceCheckins.FirstOrDefaultAsync(c => c.Id == id);
            if (entry == null) return NotFound(new { message = "ไม่พบรายการ Check-in ที่ระบุ" });

            if (caller.IsBranchScoped)
            {
                var inBranch = (!string.IsNullOrWhiteSpace(entry.NationId) && await BranchScopeHelper.IsPersonInAllowedBranchesAsync(_context, entry.NationId, caller.AllowedBranchIds))
                    || (entry.BranchId.HasValue && caller.AllowedBranchIds.Contains(entry.BranchId.Value));
                if (!inBranch)
                {
                    return StatusCode(403, new { message = "ไม่มีสิทธิ์ยกเลิกรายการนอกสาขาที่ท่านดูแล" });
                }
            }

            _context.AttendanceCheckins.Remove(entry);
            await _context.SaveChangesAsync();

            Log.Information("Attendance Check-in undone: id={Id} nation={NationId} session={SessionKey} by={User}",
                id, entry.NationId, entry.SessionKey, GetCallerUsername(HttpContext));

            return Ok(new { message = "ยกเลิกการ Check-in เรียบร้อยแล้ว" });
        }
    }
}
