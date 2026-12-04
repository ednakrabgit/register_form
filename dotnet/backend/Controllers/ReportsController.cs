using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using backend.Data;
using backend.Models;

namespace backend.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class ReportsController : ControllerBase
    {
        private readonly AppDbContext _context;

        public ReportsController(AppDbContext context)
        {
            _context = context;
        }

        [HttpGet("Remarks")]
        public async Task<IActionResult> GetRemarksReport()
        {
            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, _context);
            HashSet<string>? allowedNationIds = null;
            if (caller.IsBranchScoped)
            {
                allowedNationIds = await backend.Common.BranchScopeHelper.GetAllowedNationIdsAsync(_context, caller.AllowedBranchIds);
            }

            var query = _context.Registers
                .AsNoTracking()
                .Where(r => !string.IsNullOrEmpty(r.Remark));

            if (allowedNationIds != null)
            {
                query = query.Where(r => r.NationalId != null && allowedNationIds.Contains(r.NationalId));
            }

            var trainees = await query
                .OrderByDescending(r => r.CreatedAt)
                .Select(r => new
                {
                    r.Id,
                    r.FirstNameTh,
                    r.LastNameTh,
                    IdCard = r.NationalId,
                    Mobile = r.PhoneOtp,
                    RegDate = r.CreatedAt,
                    r.Remark
                })
                .ToListAsync();

            return Ok(trainees);
        }

        public class CourseSelection
        {
            public int? CourseId { get; set; }
            public List<int>? DateIds { get; set; }
        }

        public class ExportRequest
        {
            public string? SearchTerm { get; set; }
            public string? IdRanges { get; set; }
            public List<string>? SelectedNationalIds { get; set; }
            public List<CourseSelection>? SelectedCourses { get; set; }
            public bool AllColumns { get; set; }
            public bool MainInfoOnly { get; set; }
            public bool CustomColumns { get; set; }
            public bool BulkLms { get; set; }
        }

        [HttpPost("export")]
        public async Task<IActionResult> ExportData([FromBody] ExportRequest request)
        {
            request ??= new ExportRequest { AllColumns = true };

            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, _context);
            HashSet<string>? candidateNationIds = null;
            if (caller.IsBranchScoped)
            {
                candidateNationIds = await backend.Common.BranchScopeHelper.GetAllowedNationIdsAsync(_context, caller.AllowedBranchIds);
                if (candidateNationIds.Count == 0)
                {
                    return Ok(Array.Empty<object>());
                }
            }

            static HashSet<string> IntersectCandidates(HashSet<string>? current, HashSet<string> next)
            {
                if (current == null) return next;
                current.IntersectWith(next);
                return current;
            }

            // 1. SelectedNationalIds filter
            if (request.SelectedNationalIds != null && request.SelectedNationalIds.Count > 0)
            {
                var selectedSet = request.SelectedNationalIds
                    .Where(id => !string.IsNullOrWhiteSpace(id))
                    .Select(id => id.Trim().Replace("-", ""))
                    .ToHashSet(StringComparer.Ordinal);
                candidateNationIds = IntersectCandidates(candidateNationIds, selectedSet);
                if (candidateNationIds.Count == 0)
                {
                    return Ok(Array.Empty<object>());
                }
            }

            // 2. IdRanges filter (evaluated against lightweight PersonRegistrations projection)
            if (!string.IsNullOrWhiteSpace(request.IdRanges))
            {
                var parsedRanges = ParseIdRanges(request.IdRanges);
                if (parsedRanges.Count > 0)
                {
                    var allRegs = await _context.PersonRegistrations
                        .AsNoTracking()
                        .Select(r => new { r.Id, r.NationId })
                        .ToListAsync();

                    var rangeNationIds = new HashSet<string>(StringComparer.Ordinal);
                    foreach (var r in allRegs)
                    {
                        if (string.IsNullOrEmpty(r.NationId)) continue;
                        foreach (var (min, max) in parsedRanges)
                        {
                            if (r.Id >= min && r.Id <= max)
                            {
                                rangeNationIds.Add(r.NationId);
                                break;
                            }
                        }
                    }

                    candidateNationIds = IntersectCandidates(candidateNationIds, rangeNationIds);
                    if (candidateNationIds.Count == 0)
                    {
                        return Ok(Array.Empty<object>());
                    }
                }
            }

            bool hasPersonFilter = !string.IsNullOrWhiteSpace(request.SearchTerm) ||
                                   !string.IsNullOrWhiteSpace(request.IdRanges) ||
                                   (request.SelectedNationalIds != null && request.SelectedNationalIds.Count > 0);

            // Load RenewBasics once (tiny master table)
            var allBasics = await _context.RenewBasics.AsNoTracking().ToListAsync();
            var basicNameMap = allBasics.ToDictionary(b => b.Id, b => b.CourseName ?? "");
            var sameNameIdsMap = allBasics
                .Where(b => !string.IsNullOrEmpty(b.CourseName))
                .GroupBy(b => b.CourseName!)
                .ToDictionary(g => g.Key, g => g.Select(b => b.Id).ToHashSet());

            // 3. SelectedCourses filter BEFORE loading persons or child tables (eliminates full-DB scans)
            if (!hasPersonFilter && request.SelectedCourses != null && request.SelectedCourses.Count > 0)
            {
                var expandedFilters = new List<(HashSet<int> AllowedCourseIds, HashSet<int>? AllowedDateIds)>();
                var allTargetCourseIds = new HashSet<int>();

                foreach (var c in request.SelectedCourses)
                {
                    if (!c.CourseId.HasValue) continue;
                    int cid = c.CourseId.Value;
                    HashSet<int> allowedCourseIds;
                    if (cid == 9 || cid == 10)
                    {
                        allowedCourseIds = new HashSet<int> { 9, 10 };
                    }
                    else if (basicNameMap.TryGetValue(cid, out var cName) && !string.IsNullOrEmpty(cName) && sameNameIdsMap.TryGetValue(cName, out var groupIds))
                    {
                        allowedCourseIds = groupIds;
                    }
                    else
                    {
                        allowedCourseIds = new HashSet<int> { cid };
                    }

                    foreach (var id in allowedCourseIds) allTargetCourseIds.Add(id);
                    HashSet<int>? dateSet = (c.DateIds != null && c.DateIds.Count > 0)
                        ? c.DateIds.ToHashSet()
                        : null;
                    expandedFilters.Add((allowedCourseIds, dateSet));
                }

                if (expandedFilters.Count > 0)
                {
                    var matchingCourseRows = await _context.PersonCourses
                        .AsNoTracking()
                        .Where(pc => pc.CourseId.HasValue && allTargetCourseIds.Contains(pc.CourseId.Value))
                        .Select(pc => new { pc.NationId, pc.CourseId, pc.CourseDateId, pc.RenewOtherId })
                        .ToListAsync();

                    var courseNationIds = new HashSet<string>(StringComparer.Ordinal);
                    foreach (var pc in matchingCourseRows)
                    {
                        if (string.IsNullOrEmpty(pc.NationId) || !pc.CourseId.HasValue) continue;
                        var pcCid = pc.CourseId.Value;
                        foreach (var (allowedCourseIds, allowedDateIds) in expandedFilters)
                        {
                            if (!allowedCourseIds.Contains(pcCid)) continue;
                            if (allowedDateIds == null ||
                                (pc.CourseDateId.HasValue && allowedDateIds.Contains(pc.CourseDateId.Value)) ||
                                (pc.RenewOtherId.HasValue && allowedDateIds.Contains(pc.RenewOtherId.Value)))
                            {
                                courseNationIds.Add(pc.NationId);
                                break;
                            }
                        }
                    }

                    candidateNationIds = IntersectCandidates(candidateNationIds, courseNationIds);
                    if (candidateNationIds.Count == 0)
                    {
                        return Ok(Array.Empty<object>());
                    }
                }
            }

            // 4. Load flat Persons (NO .Include() Cartesian explosion!)
            List<Person> personsList;
            if (candidateNationIds != null && candidateNationIds.Count <= 500)
            {
                var idList = candidateNationIds.ToList();
                personsList = await _context.Persons
                    .AsNoTracking()
                    .Where(p => p.NationId != null && idList.Contains(p.NationId))
                    .ToListAsync();
            }
            else
            {
                personsList = await _context.Persons.AsNoTracking().ToListAsync();
                if (candidateNationIds != null)
                {
                    personsList = personsList
                        .Where(p => p.NationId != null && candidateNationIds.Contains(p.NationId))
                        .ToList();
                }
            }

            if (personsList.Count == 0)
            {
                return Ok(Array.Empty<object>());
            }

            // Determine whether full 55-column payload is needed (skip 6 heavy tables for MainInfoOnly / BulkLms)
            bool needFullColumns = !request.MainInfoOnly && !request.BulkLms;
            bool hasSearchTerm = !string.IsNullOrWhiteSpace(request.SearchTerm);

            // Load Master Data dictionaries once (AsNoTracking)
            var branches = await _context.AgentBranches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name ?? "");
            var regions = await _context.AgentRegions.AsNoTracking().ToDictionaryAsync(r => r.Id, r => r.Name ?? "");
            var dates = await _context.RenewDates.AsNoTracking().ToDictionaryAsync(d => d.Id, d => d.CourseDateDisplay ?? "");
            var renewOthers = await _context.RenewOthers.AsNoTracking().ToListAsync();
            var pillars = await _context.RenewPillars.AsNoTracking().ToDictionaryAsync(p => p.Id, p => p.Name ?? "");
            var subjects = await _context.RenewCourses.AsNoTracking().ToDictionaryAsync(s => s.Id, s => s.Name ?? "");
            var titles = await _context.Titles.AsNoTracking().ToDictionaryAsync(t => t.Id.ToString(), t => t.Name ?? "");
            var renewBasics = allBasics.ToDictionary(rb => rb.Id.ToString(), rb => rb.CourseName ?? "");

            var renewOtherDict = renewOthers.ToDictionary(
                ro => ro.Id,
                ro => $"[Pillar {(pillars.TryGetValue(ro.PillarId, out var pName) ? pName : "")}] [{(dates.TryGetValue(ro.DateId, out var dName) ? dName : "")}] : {(subjects.TryGetValue(ro.SubjectId, out var sName) ? sName : "")}"
            );

            // Helper: fetch child rows filtered in SQL when small batch, else single flat scan + hash filter
            var matchedIdSet = personsList
                .Where(p => !string.IsNullOrEmpty(p.NationId))
                .Select(p => p.NationId!)
                .ToHashSet(StringComparer.Ordinal);
            List<string>? sqlIdFilter = matchedIdSet.Count <= 500 ? matchedIdSet.ToList() : null;

            // Core child tables (needed for all modes and/or search)
            var regsList = sqlIdFilter != null
                ? await _context.PersonRegistrations.AsNoTracking().Where(r => r.NationId != null && sqlIdFilter.Contains(r.NationId)).ToListAsync()
                : (await _context.PersonRegistrations.AsNoTracking().ToListAsync()).Where(r => r.NationId != null && matchedIdSet.Contains(r.NationId)).ToList();

            var licensesList = sqlIdFilter != null
                ? await _context.PersonLicenses.AsNoTracking().Where(l => l.NationId != null && sqlIdFilter.Contains(l.NationId)).ToListAsync()
                : (await _context.PersonLicenses.AsNoTracking().ToListAsync()).Where(l => l.NationId != null && matchedIdSet.Contains(l.NationId)).ToList();

            var affiliationsList = sqlIdFilter != null
                ? await _context.PersonAffiliations.AsNoTracking().Where(a => a.NationId != null && sqlIdFilter.Contains(a.NationId)).ToListAsync()
                : (await _context.PersonAffiliations.AsNoTracking().ToListAsync()).Where(a => a.NationId != null && matchedIdSet.Contains(a.NationId)).ToList();

            var coursesList = sqlIdFilter != null
                ? await _context.PersonCourses.AsNoTracking().Where(c => c.NationId != null && sqlIdFilter.Contains(c.NationId)).ToListAsync()
                : (await _context.PersonCourses.AsNoTracking().ToListAsync()).Where(c => c.NationId != null && matchedIdSet.Contains(c.NationId)).ToList();

            var regsByNid = regsList.ToLookup(r => r.NationId!, StringComparer.Ordinal);
            var licensesByNid = licensesList.ToLookup(l => l.NationId!, StringComparer.Ordinal);
            var affiliationsByNid = affiliationsList.ToLookup(a => a.NationId!, StringComparer.Ordinal);
            var coursesByNid = coursesList.ToLookup(c => c.NationId!, StringComparer.Ordinal);

            // Provinces & Addresses needed if full columns OR searchTerm
            Dictionary<int, string> provinces = new();
            Dictionary<int, string> districts = new();
            Dictionary<int, string> subdistricts = new();
            Dictionary<int, string> religionDict = new();
            Dictionary<int, string> bloodDict = new();
            Dictionary<int, string> companies = new();
            Dictionary<int, string> territories = new();
            Dictionary<int, string> expertises = new();
            ILookup<string, PersonAddress> addressesByNid = Enumerable.Empty<PersonAddress>().ToLookup(a => a.NationId ?? "");
            ILookup<string, PersonTraining5y> trainingsByNid = Enumerable.Empty<PersonTraining5y>().ToLookup(t => t.NationId ?? "");
            ILookup<string, PersonOther> othersByNid = Enumerable.Empty<PersonOther>().ToLookup(o => o.NationId ?? "");
            ILookup<int, PersonOtherSalesArea> salesAreasByOtherId = Enumerable.Empty<PersonOtherSalesArea>().ToLookup(x => x.OtherId ?? 0);
            ILookup<int, PersonOtherCompanies> companiesByOtherId = Enumerable.Empty<PersonOtherCompanies>().ToLookup(x => x.OtherId ?? 0);
            ILookup<int, PersonOtherSpecialty> specialtiesByOtherId = Enumerable.Empty<PersonOtherSpecialty>().ToLookup(x => x.OtherId ?? 0);

            if (needFullColumns || hasSearchTerm)
            {
                provinces = await _context.Provinces.AsNoTracking().ToDictionaryAsync(p => p.Id, p => p.ProvinceThai ?? "");
                var addressesList = sqlIdFilter != null
                    ? await _context.PersonAddresses.AsNoTracking().Where(a => a.NationId != null && sqlIdFilter.Contains(a.NationId)).ToListAsync()
                    : (await _context.PersonAddresses.AsNoTracking().ToListAsync()).Where(a => a.NationId != null && matchedIdSet.Contains(a.NationId)).ToList();
                addressesByNid = addressesList.ToLookup(a => a.NationId!, StringComparer.Ordinal);
            }

            // 5. Apply SearchTerm filter in memory over the flat O(1) lookups (fast & matches every field identically!)
            if (hasSearchTerm)
            {
                var s = request.SearchTerm!.ToLowerInvariant().Trim().Replace("สาขา ", "สาขา").Replace("ภาค ", "ภาค");
                var sNoSpace = s.Replace(" ", "");

                int? minAge = null;
                int? maxAge = null;
                var parts = s.Split('-');
                if (parts.Length == 2 && int.TryParse(parts[0].Trim(), out int min) && int.TryParse(parts[1].Trim(), out int max))
                {
                    minAge = min;
                    maxAge = max;
                }

                var matchingProvinceIds = provinces
                    .Where(kv => kv.Value.ToLowerInvariant().Contains(s))
                    .Select(kv => kv.Key)
                    .ToHashSet();
                var matchingRegionIds = regions
                    .Where(kv => kv.Value.ToLowerInvariant().Replace(" ", "").Contains(sNoSpace))
                    .Select(kv => kv.Key)
                    .ToHashSet();
                var matchingBranchIds = branches
                    .Where(kv => ("สาขา" + kv.Value.ToLowerInvariant()).Contains(s))
                    .Select(kv => kv.Key)
                    .ToHashSet();
                var matchingCourseIds = allBasics
                    .Where(rb => (rb.CourseName ?? "").ToLowerInvariant().Contains(s))
                    .Select(rb => rb.Id)
                    .ToHashSet();
                var matchingDateIds = dates
                    .Where(kv => kv.Value.ToLowerInvariant().Contains(s))
                    .Select(kv => kv.Key)
                    .ToHashSet();

                int currentYear = DateTime.Now.Year;
                personsList = personsList.Where(p =>
                {
                    var nid = p.NationId ?? "";
                    if ((p.FirstNameTh != null && p.FirstNameTh.ToLowerInvariant().Contains(s)) ||
                        (p.LastNameTh != null && p.LastNameTh.ToLowerInvariant().Contains(s)) ||
                        (p.NationId != null && p.NationId.Contains(s, StringComparison.OrdinalIgnoreCase)) ||
                        (p.PhoneOtp != null && p.PhoneOtp.Contains(s, StringComparison.OrdinalIgnoreCase)) ||
                        (p.EmailAlt != null && p.EmailAlt.ToLowerInvariant().Contains(s)) ||
                        (p.LineId != null && p.LineId.ToLowerInvariant().Contains(s)) ||
                        (s == "ชาย" && p.GenderId == 1) ||
                        (s == "หญิง" && p.GenderId == 2))
                    {
                        return true;
                    }

                    if (minAge.HasValue && maxAge.HasValue && p.BirthDate.HasValue)
                    {
                        var age = currentYear - p.BirthDate.Value.Year;
                        if (age >= minAge.Value && age <= maxAge.Value) return true;
                    }

                    foreach (var l in licensesByNid[nid])
                    {
                        if ((l.LicenseNo != null && l.LicenseNo.ToLowerInvariant().Contains(s)) ||
                            (l.CourseType != null && l.CourseType.ToLowerInvariant().Contains(s)))
                            return true;
                    }

                    foreach (var a in affiliationsByNid[nid])
                    {
                        if ((a.BrokerBranch != null && a.BrokerBranch.ToLowerInvariant().Contains(s)) ||
                            (a.BrokerType != null && a.BrokerType.ToLowerInvariant().Contains(s)) ||
                            (a.RegionId.HasValue && matchingRegionIds.Contains(a.RegionId.Value)) ||
                            (a.BranchId.HasValue && matchingBranchIds.Contains(a.BranchId.Value)))
                            return true;
                    }

                    foreach (var addr in addressesByNid[nid])
                    {
                        if (addr.AddressType == "A" && addr.ProvinceId.HasValue && matchingProvinceIds.Contains(addr.ProvinceId.Value))
                            return true;
                    }

                    foreach (var c in coursesByNid[nid])
                    {
                        if ((c.CourseId.HasValue && matchingCourseIds.Contains(c.CourseId.Value)) ||
                            (c.CourseDateId.HasValue && matchingDateIds.Contains(c.CourseDateId.Value)))
                            return true;
                    }

                    return false;
                }).ToList();

                if (personsList.Count == 0)
                {
                    return Ok(Array.Empty<object>());
                }

                // Tighten matchedIdSet for the remaining heavy tables!
                matchedIdSet = personsList
                    .Where(p => !string.IsNullOrEmpty(p.NationId))
                    .Select(p => p.NationId!)
                    .ToHashSet(StringComparer.Ordinal);
                sqlIdFilter = matchedIdSet.Count <= 500 ? matchedIdSet.ToList() : null;
            }

            // 6. Load remaining full-column tables ONLY when AllColumns mode is requested
            if (needFullColumns)
            {
                districts = await _context.Districts.AsNoTracking().ToDictionaryAsync(d => d.Id, d => d.DistrictThai ?? "");
                subdistricts = await _context.SubDistricts.AsNoTracking().ToDictionaryAsync(s => s.Id, s => s.SubDistrictThai ?? "");
                religionDict = await _context.Religions.AsNoTracking().ToDictionaryAsync(r => r.Id, r => r.Name ?? "");
                bloodDict = await _context.BloodTypes.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name ?? "");
                companies = await _context.Companies.AsNoTracking().ToDictionaryAsync(c => c.Id, c => c.Name ?? "");
                territories = await _context.Territories.AsNoTracking().ToDictionaryAsync(t => t.Id, t => t.Name ?? "");
                expertises = await _context.Expertises.AsNoTracking().ToDictionaryAsync(e => e.Id, e => e.Name ?? "");

                var trainingsList = sqlIdFilter != null
                    ? await _context.PersonTrainings5y.AsNoTracking().Where(t => t.NationId != null && sqlIdFilter.Contains(t.NationId)).ToListAsync()
                    : (await _context.PersonTrainings5y.AsNoTracking().ToListAsync()).Where(t => t.NationId != null && matchedIdSet.Contains(t.NationId)).ToList();
                trainingsByNid = trainingsList.ToLookup(t => t.NationId!, StringComparer.Ordinal);

                var othersList = sqlIdFilter != null
                    ? await _context.PersonOthers.AsNoTracking().Where(o => o.NationId != null && sqlIdFilter.Contains(o.NationId)).ToListAsync()
                    : (await _context.PersonOthers.AsNoTracking().ToListAsync()).Where(o => o.NationId != null && matchedIdSet.Contains(o.NationId)).ToList();
                othersByNid = othersList.ToLookup(o => o.NationId!, StringComparer.Ordinal);

                var otherIdSet = othersList.Select(o => o.id).ToHashSet();
                List<int>? sqlOtherIdFilter = otherIdSet.Count <= 500 ? otherIdSet.ToList() : null;

                var salesList = sqlOtherIdFilter != null
                    ? await _context.PersonOtherSalesAreas.AsNoTracking().Where(x => x.OtherId.HasValue && sqlOtherIdFilter.Contains(x.OtherId.Value)).ToListAsync()
                    : (await _context.PersonOtherSalesAreas.AsNoTracking().ToListAsync()).Where(x => x.OtherId.HasValue && otherIdSet.Contains(x.OtherId.Value)).ToList();
                salesAreasByOtherId = salesList.ToLookup(x => x.OtherId ?? 0);

                var compList = sqlOtherIdFilter != null
                    ? await _context.PersonOtherCompanies.AsNoTracking().Where(x => x.OtherId.HasValue && sqlOtherIdFilter.Contains(x.OtherId.Value)).ToListAsync()
                    : (await _context.PersonOtherCompanies.AsNoTracking().ToListAsync()).Where(x => x.OtherId.HasValue && otherIdSet.Contains(x.OtherId.Value)).ToList();
                companiesByOtherId = compList.ToLookup(x => x.OtherId ?? 0);

                var specList = sqlOtherIdFilter != null
                    ? await _context.PersonOtherSpecialties.AsNoTracking().Where(x => x.OtherId.HasValue && sqlOtherIdFilter.Contains(x.OtherId.Value)).ToListAsync()
                    : (await _context.PersonOtherSpecialties.AsNoTracking().ToListAsync()).Where(x => x.OtherId.HasValue && otherIdSet.Contains(x.OtherId.Value)).ToList();
                specialtiesByOtherId = specList.ToLookup(x => x.OtherId ?? 0);
            }

            // 7. Build output in O(N) using precomputed lookups & dictionaries
            var results = new List<object>(personsList.Count);
            foreach (var p in personsList)
            {
                var nid = p.NationId ?? "";
                var pRegs = regsByNid[nid];
                var pLics = licensesByNid[nid];
                var pAffs = affiliationsByNid[nid];
                var pCourses = coursesByNid[nid];

                var lic = pLics.FirstOrDefault();
                var aff = pAffs.FirstOrDefault();
                var reg = pRegs.OrderByDescending(r => r.Id).FirstOrDefault();

                string? mergedSubjectsStr = null;
                List<string>? seenSubjects = null;
                foreach (var tc in pCourses)
                {
                    if ((tc.CourseId == 9 || tc.CourseId == 10) && tc.RenewOtherId.HasValue &&
                        renewOtherDict.TryGetValue(tc.RenewOtherId.Value, out var formattedStr))
                    {
                        seenSubjects ??= new List<string>();
                        if (!seenSubjects.Contains(formattedStr))
                        {
                            seenSubjects.Add(formattedStr);
                        }
                    }
                }
                if (seenSubjects != null && seenSubjects.Count > 0)
                {
                    mergedSubjectsStr = string.Join(" ; ", seenSubjects);
                }

                if (!needFullColumns)
                {
                    // Compact payload for MainInfoOnly / BulkLms (smaller JSON + faster serialization & download!)
                    var branchName = aff != null && aff.BranchId.HasValue && branches.TryGetValue(aff.BranchId.Value, out var bName)
                        ? bName
                        : (aff?.BrokerBranch ?? "");
                    var regionName = aff != null && aff.RegionId.HasValue && regions.TryGetValue(aff.RegionId.Value, out var rName)
                        ? rName
                        : "";

                    results.Add(new
                    {
                        Id = reg?.Id ?? 0,
                        NationalId = p.NationId,
                        Title = FormatTitle(p.TitleTh, titles),
                        FirstName = p.FirstNameTh,
                        MiddleNameTh = p.MiddleNameTh,
                        LastName = p.LastNameTh,
                        Gender = p.GenderId == 1 ? "ชาย" : (p.GenderId == 2 ? "หญิง" : p.GenderId?.ToString()),
                        BirthDate = p.BirthDate?.ToString("yyyy-MM-dd"),
                        Phone = p.PhoneOtp,
                        Email = p.EmailAlt,
                        DeductionPrivilege = reg?.DeductionPrivilege,
                        LicenseNo = lic?.LicenseNo,
                        LicenseIssueDate = lic?.LicenseIssueDate?.ToString("yyyy-MM-dd"),
                        LicenseExpiryDate = lic?.LicenseExpiryDate?.ToString("yyyy-MM-dd"),
                        CourseType = lic?.CourseType,
                        Region = regionName,
                        Branch = branchName,
                        Affiliation_ViriyahAgentCode = aff?.ViriyahAgentCode,
                        MergedSubjects = mergedSubjectsStr
                    });
                    continue;
                }

                var pAddrs = addressesByNid[nid].ToList();
                var addrA = pAddrs.FirstOrDefault(a => a.AddressType == "A") ?? pAddrs.FirstOrDefault();
                var addrC = pAddrs.FirstOrDefault(a => a.AddressType == "C") ?? pAddrs.LastOrDefault();
                var other = othersByNid[nid].FirstOrDefault();
                var otherSales = other != null ? salesAreasByOtherId[other.id] : Enumerable.Empty<PersonOtherSalesArea>();
                var otherComps = other != null ? companiesByOtherId[other.id] : Enumerable.Empty<PersonOtherCompanies>();
                var otherSpecs = other != null ? specialtiesByOtherId[other.id] : Enumerable.Empty<PersonOtherSpecialty>();
                var pTrainings = trainingsByNid[nid];

                results.Add(MapPersonToOutput(
                    p, reg, lic, aff, addrA, addrC, mergedSubjectsStr,
                    pCourses, other, otherSales, otherComps, otherSpecs, pTrainings,
                    provinces, districts, subdistricts, branches, regions, religionDict, bloodDict,
                    renewBasics, dates, companies, territories, expertises, titles, renewOtherDict, subjects));
            }

            return Ok(results);
        }

        private static List<(int Min, int Max)> ParseIdRanges(string rawRanges)
        {
            var result = new List<(int, int)>();
            var ranges = rawRanges.Split(',', StringSplitOptions.RemoveEmptyEntries);
            foreach (var rangeStr in ranges)
            {
                var cleanStr = rangeStr.Replace("{", "").Replace("}", "").Trim();
                var subParts = cleanStr.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                foreach (var subPart in subParts)
                {
                    var parts = subPart.Split('-');
                    if (parts.Length == 2 && int.TryParse(parts[0], out int min) && int.TryParse(parts[1], out int max))
                    {
                        result.Add((min, max));
                    }
                    else if (parts.Length == 1 && int.TryParse(parts[0], out int eq))
                    {
                        result.Add((eq, eq));
                    }
                }
            }
            return result;
        }

        private static string? FormatTitle(string? titleTh, Dictionary<string, string> titles)
        {
            if (string.IsNullOrEmpty(titleTh)) return titleTh;
            if (titleTh == "1") return "นาย";
            if (titleTh == "2") return "นาง";
            if (titleTh == "3") return "นางสาว";
            return titles.TryGetValue(titleTh, out var mapped) ? mapped : titleTh;
        }

        private static object MapPersonToOutput(
            Person p,
            PersonRegistration? reg,
            PersonLicense? lic,
            PersonAffiliation? aff,
            PersonAddress? addrA,
            PersonAddress? addrC,
            string? mergedSubjects,
            IEnumerable<PersonCourse> pCourses,
            PersonOther? other,
            IEnumerable<PersonOtherSalesArea> otherSales,
            IEnumerable<PersonOtherCompanies> otherComps,
            IEnumerable<PersonOtherSpecialty> otherSpecs,
            IEnumerable<PersonTraining5y> pTrainings,
            Dictionary<int, string> provinces,
            Dictionary<int, string> districts,
            Dictionary<int, string> subdistricts,
            Dictionary<int, string> branches,
            Dictionary<int, string> regions,
            Dictionary<int, string> religionDict,
            Dictionary<int, string> bloodDict,
            Dictionary<string, string> renewBasics,
            Dictionary<int, string> dates,
            Dictionary<int, string> companies,
            Dictionary<int, string> territories,
            Dictionary<int, string> expertises,
            Dictionary<string, string> titles,
            Dictionary<int, string> renewOtherDict,
            Dictionary<int, string> subjects)
        {
            var provName = addrA != null && addrA.ProvinceId.HasValue && provinces.TryGetValue(addrA.ProvinceId.Value, out var pv) ? pv : "";
            var distName = addrA != null && addrA.DistrictId.HasValue && districts.TryGetValue(addrA.DistrictId.Value, out var dt) ? dt : "";
            var subName = addrA != null && addrA.SubDistrictId.HasValue && subdistricts.TryGetValue(addrA.SubDistrictId.Value, out var sd) ? sd : "";

            var cProvName = addrC != null && addrC.ProvinceId.HasValue && provinces.TryGetValue(addrC.ProvinceId.Value, out var cpv) ? cpv : "";
            var cDistName = addrC != null && addrC.DistrictId.HasValue && districts.TryGetValue(addrC.DistrictId.Value, out var cdt) ? cdt : "";
            var cSubName = addrC != null && addrC.SubDistrictId.HasValue && subdistricts.TryGetValue(addrC.SubDistrictId.Value, out var csd) ? csd : "";

            var branchName = aff != null && aff.BranchId.HasValue && branches.TryGetValue(aff.BranchId.Value, out var br) ? br : (aff?.BrokerBranch ?? "");
            var regionName = aff != null && aff.RegionId.HasValue && regions.TryGetValue(aff.RegionId.Value, out var rg) ? rg : "";

            return new
            {
                // Person
                NationalId = p.NationId,
                Title = FormatTitle(p.TitleTh, titles),
                FirstName = p.FirstNameTh,
                MiddleNameTh = p.MiddleNameTh,
                LastName = p.LastNameTh,
                TitleOldTh = p.TitleOldTh != null && titles.TryGetValue(p.TitleOldTh, out var oldT) ? oldT : p.TitleOldTh,
                FirstNameOldTh = p.FirstNameOldTh,
                MiddleNameOldTh = p.MiddleNameOldTh,
                LastNameOldTh = p.LastNameOldTh,
                Gender = p.GenderId == 1 ? "ชาย" : (p.GenderId == 2 ? "หญิง" : p.GenderId?.ToString()),
                BirthDate = p.BirthDate?.ToString("yyyy-MM-dd"),
                Religion = p.ReligionId.HasValue && religionDict.TryGetValue(p.ReligionId.Value, out var rel) ? rel : "",
                BloodGroup = p.BloodGroupId.HasValue && bloodDict.TryGetValue(p.BloodGroupId.Value, out var bld) ? bld : "",
                Phone = p.PhoneOtp,
                Email = p.EmailAlt,
                LineId = p.LineId,
                Facebook = p.Facebook,
                Instagram = p.Instagram,
                FoodAllergy = p.FoodAllergy,
                MedicalCondition = p.MedicalCondition,
                EmergencyContactName = p.EmergencyContactName,
                EmergencyContactPhone = p.EmergencyContactPhone,

                // PersonRegistration
                Id = reg?.Id ?? 0,
                CreatedAt = reg?.start_time?.ToString("dd/MM/yyyy HH:mm:ss"),
                OnboardDate = reg?.start_time?.ToString("dd/MM/yyyy") ?? "",
                DeductionPrivilege = reg?.DeductionPrivilege,
                MasterDegreeStatus = reg?.MasterDegreeStatus,

                // PersonAddress
                Address = addrA != null ? $"{addrA.HouseNo} {addrA.Moo} {addrA.Village} {addrA.Soi} {addrA.Road} {subName} {distName} {provName} {addrA.Postcode}".Trim().Replace("  ", " ") : "",
                Address_HouseNo = addrA?.HouseNo,
                Address_Moo = addrA?.Moo,
                Address_Village = addrA?.Village,
                Address_Soi = addrA?.Soi,
                Address_Road = addrA?.Road,
                Address_Province = provName,
                Address_District = distName,
                Address_SubDistrict = subName,
                Address_Postcode = addrA?.Postcode,

                ContactAddress = addrC != null ? $"{addrC.HouseNo} {addrC.Moo} {addrC.Village} {addrC.Soi} {addrC.Road} {cSubName} {cDistName} {cProvName} {addrC.Postcode}".Trim().Replace("  ", " ") : "",
                Contact_HouseNo = addrC?.HouseNo,
                Contact_Moo = addrC?.Moo,
                Contact_Village = addrC?.Village,
                Contact_Soi = addrC?.Soi,
                Contact_Road = addrC?.Road,
                Contact_Province = cProvName,
                Contact_District = cDistName,
                Contact_SubDistrict = cSubName,
                Contact_Postcode = addrC?.Postcode,

                // PersonLicense
                LicenseNo = lic?.LicenseNo,
                LicenseIssueDate = lic?.LicenseIssueDate?.ToString("yyyy-MM-dd"),
                LicenseExpiryDate = lic?.LicenseExpiryDate?.ToString("yyyy-MM-dd"),
                CourseType = lic?.CourseType,
                License_CourseTypeCode = lic?.CourseTypeCode != null && renewBasics.TryGetValue(lic.CourseTypeCode, out var lct) ? lct : lic?.CourseTypeCode,

                // PersonAffiliation
                Region = regionName,
                Branch = branchName,
                Affiliation_BrokerCompany = aff?.BrokerCompany,
                Affiliation_BrokerBranch = aff?.BrokerBranch,
                Affiliation_ViriyahAgentCode = aff?.ViriyahAgentCode,
                Affiliation_BrokerType = aff?.BrokerType,

                // PersonCourse
                MergedSubjects = mergedSubjects,
                Course_CourseDateIds = string.Join(", ", pCourses.Where(c => c.CourseDateId.HasValue).Select(c => dates.TryGetValue(c.CourseDateId!.Value, out var dVal) ? dVal : c.CourseDateId.Value.ToString())),
                Course_RenewOtherIds = string.Join(", ", pCourses.Where(c => c.RenewOtherId.HasValue).Select(c => renewOtherDict.TryGetValue(c.RenewOtherId!.Value, out var roVal) ? roVal : c.RenewOtherId.Value.ToString())),

                // PersonOther
                Other_ExtraTrainingInterest = other?.ExtraTrainingInterest,
                Other_OtherBusiness = other?.OtherBusiness,
                Other_BrokerBranch = other?.BrokerBranch,
                Other_InsuranceExperienceYears = other?.InsuranceExperienceYears,

                // PersonOtherCompanies
                Other_CompanyIds = string.Join(", ", otherComps.Where(c => c.CompanyId.HasValue).Select(c => companies.TryGetValue(c.CompanyId!.Value, out var cVal) ? cVal : c.CompanyId.Value.ToString())),

                // PersonOtherSalesArea
                Other_TerritoriesIds = string.Join(", ", otherSales.Where(s => s.TerritoriesId.HasValue).Select(s => territories.TryGetValue(s.TerritoriesId!.Value, out var tVal) ? tVal : s.TerritoriesId.Value.ToString())),

                // PersonOtherSpecialty
                Other_ExpertiseIds = string.Join(", ", otherSpecs.Where(s => s.ExpertiseId.HasValue).Select(s => expertises.TryGetValue(s.ExpertiseId!.Value, out var eVal) ? eVal : s.ExpertiseId.Value.ToString())),

                // PersonTraining5y
                Training5y_CourseIds = string.Join(", ", pTrainings.Where(t => t.CourseId.HasValue).Select(t => subjects.TryGetValue(t.CourseId!.Value, out var sVal) ? sVal : t.CourseId.Value.ToString()))
            };
        }
    }
}
