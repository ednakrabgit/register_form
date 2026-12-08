using System;
using System.Collections.Generic;
using System.IdentityModel.Tokens.Jwt;
using System.Linq;
using System.Security.Claims;
using System.Text.Json;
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
    public class DataToolsController : ControllerBase
    {
        private readonly AppDbContext _context;

        private static readonly HashSet<string> PlaceholderLicenses = new(StringComparer.OrdinalIgnoreCase)
        {
            "0", "0000000000", "000000000", "00000", "-", "6804000000", "6804000000.0"
        };

        public DataToolsController(AppDbContext context)
        {
            _context = context;
        }

        private async Task<(bool Ok, CallerContextInfo Caller, string CallerUsername)> AuthorizeDataToolsAsync(bool requireEdit)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            var callerUsername = caller.Username ?? GetCallerUsername(HttpContext) ?? "admin";
            bool ok = await BranchScopeHelper.HasMenuPermissionAsync(_context, caller, "data_tools", requireEdit);
            return (ok, caller, callerUsername);
        }

        private static string? GetCallerUsername(HttpContext httpContext)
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
                            c.Type == ClaimTypes.Name || c.Type == "unique_name" || c.Type == "username")?.Value;
                    }
                }
                catch { }
            }
            return null;
        }

        private static bool IsValidThaiNationalId(string? nid)
        {
            if (string.IsNullOrWhiteSpace(nid)) return false;
            var s = nid.Trim();
            if (s.Length != 13 || !s.All(char.IsDigit)) return false;
            int sum = 0;
            for (int i = 0; i < 12; i++) sum += (s[i] - '0') * (13 - i);
            int check = (11 - (sum % 11)) % 10;
            return check == (s[12] - '0');
        }

        private static string NormalizePhone(string? phone)
        {
            if (string.IsNullOrWhiteSpace(phone)) return string.Empty;
            return Regex.Replace(phone, @"\D", "");
        }

        // =========================================================================
        // PART 1: PARTIAL PASS (ผ่าน 1/2 วิชา) RESOLUTION TOOL
        // =========================================================================

        public class ResolvePartialPassRequest
        {
            public List<int> PassedCourseIds { get; set; } = new();
            public string Action { get; set; } = "confirm"; // "confirm" | "mark_failed" | "revert"
            public string? OriginalSubjects { get; set; }
            public string? Remark { get; set; }
        }

        public class BatchResolveItem
        {
            public int Id { get; set; }
            public List<int> PassedCourseIds { get; set; } = new();
            public string Action { get; set; } = "confirm";
        }

        public class BatchResolveRequest
        {
            public List<BatchResolveItem> Items { get; set; } = new();
        }

        [HttpGet("partial-passes")]
        public async Task<IActionResult> GetPartialPasses(
            [FromQuery] string status = "pending",
            [FromQuery] string? search = null,
            [FromQuery] string? courseName = null,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 50)
        {
            var (authorized, caller, _) = await AuthorizeDataToolsAsync(requireEdit: false);
            if (!authorized)
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงเครื่องมือจัดการข้อมูล (Data Tools)" });

            if (page < 1) page = 1;
            if (pageSize < 1 || pageSize > 200) pageSize = 50;

            var allRenewCourses = await _context.RenewCourses
                .AsNoTracking()
                .OrderBy(c => c.DisplayOrder)
                .ThenBy(c => c.Id)
                .ToListAsync();
            var allCurriculums = await _context.CourseCurriculums.AsNoTracking().ToListAsync();
            var courseMap = allRenewCourses.ToDictionary(c => c.Id, c => c.Name);

            // Fetch all rows that are either pending 1/2, resolved from 1/2, or marked failed from 1/2
            var relevantRows = await _context.TrainingResults
                .AsNoTracking()
                .Where(t => t.TrainingStatus != null && (
                    t.TrainingStatus.Contains("1/2") ||
                    t.TrainingStatus.Contains("ยืนยันวิชาแล้ว") ||
                    t.TrainingStatus.Contains("ยืนยันครบ") ||
                    t.TrainingStatus == "ไม่ผ่าน (ยืนยันแล้ว)"))
                .OrderBy(t => t.TrainingDateDisplay)
                .ThenBy(t => t.TrainingCourseName)
                .ThenBy(t => t.Id)
                .ToListAsync();

            if (caller.IsBranchScoped)
            {
                var allowedNationIds = await BranchScopeHelper.GetAllowedNationIdsAsync(_context, caller.AllowedBranchIds);
                relevantRows = relevantRows
                    .Where(r => !string.IsNullOrWhiteSpace(r.NationId) && allowedNationIds.Contains(r.NationId.Trim()))
                    .ToList();
            }

            static string ClassifyRow(TrnTrainingResult r)
            {
                var st = (r.TrainingStatus ?? "").Trim();
                if (st.Contains("ยืนยันวิชาแล้ว") || st.Contains("ยืนยันครบ")) return "resolved";
                if (st == "ไม่ผ่าน (ยืนยันแล้ว)") return "skipped";
                return "pending";
            }

            int pendingCount = relevantRows.Count(r => ClassifyRow(r) == "pending");
            int resolvedCount = relevantRows.Count(r => ClassifyRow(r) == "resolved");
            int skippedCount = relevantRows.Count(r => ClassifyRow(r) == "skipped");

            var courseOptions = relevantRows
                .GroupBy(r => new { Name = r.TrainingCourseName ?? "-", Date = r.TrainingDateDisplay ?? "-" })
                .Select(g => new
                {
                    courseName = g.Key.Name,
                    trainingDate = g.Key.Date,
                    total = g.Count(),
                    pending = g.Count(x => ClassifyRow(x) == "pending")
                })
                .OrderByDescending(x => x.pending)
                .ThenBy(x => x.courseName)
                .ToList();

            IEnumerable<TrnTrainingResult> filtered = relevantRows;
            if (!string.Equals(status, "all", StringComparison.OrdinalIgnoreCase))
            {
                filtered = filtered.Where(r => ClassifyRow(r) == status.ToLowerInvariant());
            }

            if (!string.IsNullOrWhiteSpace(courseName))
            {
                filtered = filtered.Where(r => string.Equals(r.TrainingCourseName, courseName, StringComparison.OrdinalIgnoreCase));
            }

            if (!string.IsNullOrWhiteSpace(search))
            {
                var kw = search.Trim().ToLowerInvariant();
                filtered = filtered.Where(r =>
                    (r.NationId != null && r.NationId.Contains(kw)) ||
                    (r.VerifiedFirstNameTh != null && r.VerifiedFirstNameTh.ToLowerInvariant().Contains(kw)) ||
                    (r.VerifiedLastNameTh != null && r.VerifiedLastNameTh.ToLowerInvariant().Contains(kw)) ||
                    (r.OriginalLicenseNo != null && r.OriginalLicenseNo.ToLowerInvariant().Contains(kw)) ||
                    (r.VerifiedLicenseNo != null && r.VerifiedLicenseNo.ToLowerInvariant().Contains(kw)) ||
                    (r.TrainingCourseName != null && r.TrainingCourseName.ToLowerInvariant().Contains(kw)) ||
                    (r.SubjectNames != null && r.SubjectNames.ToLowerInvariant().Contains(kw)));
            }

            var filteredList = filtered.ToList();
            int total = filteredList.Count;
            var pageItems = filteredList.Skip((page - 1) * pageSize).Take(pageSize).ToList();

            var pageNationIds = pageItems
                .Where(x => !string.IsNullOrWhiteSpace(x.NationId))
                .Select(x => x.NationId!.Trim())
                .Distinct()
                .ToList();

            var personsDict = pageNationIds.Count > 0
                ? await _context.Persons
                    .AsNoTracking()
                    .Where(p => p.NationId != null && pageNationIds.Contains(p.NationId))
                    .ToDictionaryAsync(p => p.NationId!)
                : new Dictionary<string, Person>();

            var existing5yList = pageNationIds.Count > 0
                ? await _context.PersonTrainings5y
                    .AsNoTracking()
                    .Where(t => t.NationId != null && pageNationIds.Contains(t.NationId) && t.CourseId != null)
                    .Select(t => new { t.NationId, CourseId = t.CourseId!.Value })
                    .ToListAsync()
                : new();

            var existing5yLookup = existing5yList
                .GroupBy(x => x.NationId!)
                .ToDictionary(g => g.Key, g => g.Select(x => x.CourseId).Distinct().ToHashSet());

            var itemsDto = pageItems.Select(r =>
            {
                var nid = r.NationId?.Trim() ?? "";
                personsDict.TryGetValue(nid, out var person);
                existing5yLookup.TryGetValue(nid, out var passed5ySet);
                passed5ySet ??= new HashSet<int>();

                var matchedIds = TrainingImportService.MatchRenewCourseIds(
                    r.TrainingCourseCode,
                    r.SubjectNames,
                    r.TrainingCourseName,
                    allRenewCourses,
                    allCurriculums);

                var candidateSubjects = matchedIds
                    .OrderBy(id => id)
                    .Select(id => new
                    {
                        courseId = id,
                        courseName = courseMap.TryGetValue(id, out var nm) ? nm : $"วิชา #{id}",
                        alreadyIn5y = passed5ySet.Contains(id)
                    })
                    .ToList();

                var verifiedFullName = $"{r.VerifiedTitleTh}{r.VerifiedFirstNameTh} {r.VerifiedLastNameTh}".Trim();
                var systemFullName = person != null
                    ? $"{person.TitleTh}{person.FirstNameTh} {person.LastNameTh}".Trim()
                    : null;

                return new
                {
                    id = r.Id,
                    nationId = nid,
                    personExists = person != null,
                    fullName = !string.IsNullOrWhiteSpace(systemFullName) ? systemFullName : verifiedFullName,
                    verifiedFullName,
                    phone = person?.PhoneOtp,
                    email = person?.EmailAlt,
                    licenseNo = !string.IsNullOrWhiteSpace(r.VerifiedLicenseNo) ? r.VerifiedLicenseNo : r.OriginalLicenseNo,
                    trainingCourseCode = r.TrainingCourseCode,
                    trainingCourseName = r.TrainingCourseName,
                    trainingDateDisplay = r.TrainingDateDisplay,
                    trainingStatus = r.TrainingStatus,
                    category = ClassifyRow(r),
                    subjectNames = r.SubjectNames,
                    scorePercent = r.ScorePercent,
                    progressPercent = r.ProgressPercent,
                    importFileName = r.ImportFileName,
                    stampDate = r.StampDate,
                    candidateSubjects,
                    existing5yCourseIds = passed5ySet.OrderBy(x => x).ToList(),
                    existing5yCount = passed5ySet.Count
                };
            }).ToList();

            return Ok(new
            {
                summary = new
                {
                    pendingCount,
                    resolvedCount,
                    skippedCount,
                    totalCount = relevantRows.Count
                },
                courses = courseOptions,
                allRenewCourses = allRenewCourses.Select(c => new
                {
                    id = c.Id,
                    name = c.Name,
                    pillarId = c.DefaultPillarId
                }),
                pagination = new
                {
                    total,
                    page,
                    pageSize,
                    totalPages = (int)Math.Ceiling(total / (double)pageSize)
                },
                items = itemsDto
            });
        }

        [HttpPost("partial-passes/{id}/resolve")]
        public async Task<IActionResult> ResolvePartialPass(int id, [FromBody] ResolvePartialPassRequest req)
        {
            var (authorized, caller, callerUsername) = await AuthorizeDataToolsAsync(requireEdit: true);
            if (!authorized)
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ยืนยันผลการอบรมในเมนู Data Tools" });

            var row = await _context.TrainingResults.FirstOrDefaultAsync(t => t.Id == id);
            if (row == null) return NotFound(new { message = "ไม่พบรายการผลการอบรมที่ระบุ" });

            if (caller.IsBranchScoped &&
                !await BranchScopeHelper.IsPersonInAllowedBranchesAsync(_context, row.NationId, caller.AllowedBranchIds))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์แก้ไขผลการอบรมของผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
            }

            var (ok, errorMsg, inserted5y, updatedRegisters) = await ApplyPartialPassResolutionAsync(row, req, callerUsername);
            if (!ok) return BadRequest(new { message = errorMsg });

            return Ok(new
            {
                message = "บันทึกและ Stamp รายวิชาที่ผ่านเรียบร้อยแล้ว",
                id = row.Id,
                trainingStatus = row.TrainingStatus,
                subjectNames = row.SubjectNames,
                inserted5y,
                updatedRegisters
            });
        }

        [HttpPost("partial-passes/batch-resolve")]
        public async Task<IActionResult> BatchResolvePartialPasses([FromBody] BatchResolveRequest req)
        {
            var (authorized, caller, callerUsername) = await AuthorizeDataToolsAsync(requireEdit: true);
            if (!authorized)
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ยืนยันผลการอบรมแบบกลุ่มในเมนู Data Tools" });

            if (req?.Items == null || req.Items.Count == 0)
                return BadRequest(new { message = "กรุณาเลือกรายการที่ต้องการยืนยันอย่างน้อย 1 รายการ" });

            var ids = req.Items.Select(i => i.Id).Distinct().ToList();
            var rows = await _context.TrainingResults
                .Where(t => ids.Contains(t.Id))
                .ToDictionaryAsync(t => t.Id);

            if (caller.IsBranchScoped)
            {
                var allowedNationIds = await BranchScopeHelper.GetAllowedNationIdsAsync(_context, caller.AllowedBranchIds);
                if (rows.Values.Any(r => string.IsNullOrWhiteSpace(r.NationId) || !allowedNationIds.Contains(r.NationId.Trim())))
                {
                    return StatusCode(403, new { message = "ไม่สามารถยืนยันผลการอบรมของผู้สมัครนอกสาขาที่ได้รับมอบหมายได้" });
                }
            }

            int successCount = 0;
            int totalInserted5y = 0;
            int totalUpdatedRegisters = 0;
            var errors = new List<string>();
            var touchedNationIds = new HashSet<string>(StringComparer.Ordinal);

            var allRenewCourses = await _context.RenewCourses.AsNoTracking().ToDictionaryAsync(c => c.Id, c => c.Name);

            foreach (var item in req.Items)
            {
                if (!rows.TryGetValue(item.Id, out var row))
                {
                    errors.Add($"ID {item.Id}: ไม่พบรายการ");
                    continue;
                }

                var action = (item.Action ?? "confirm").Trim().ToLowerInvariant();
                if (action == "confirm")
                {
                    var validIds = (item.PassedCourseIds ?? new List<int>())
                        .Distinct()
                        .Where(cid => allRenewCourses.ContainsKey(cid))
                        .OrderBy(cid => cid)
                        .ToList();

                    if (validIds.Count == 0)
                    {
                        errors.Add($"ID {item.Id} ({row.NationId}): ไม่ได้เลือกรายวิชาที่ผ่าน");
                        continue;
                    }

                    var oldSnapshot = JsonSerializer.Serialize(new { row.TrainingStatus, row.SubjectNames, row.ScorePercent });
                    var confirmedNames = string.Join(", ", validIds.Select(cid => allRenewCourses[cid]));

                    row.SubjectNames = confirmedNames;
                    row.TrainingStatus = validIds.Count >= 2 ? "ผ่าน (ยืนยันครบ 2/2 วิชา)" : "ผ่าน (ยืนยันวิชาแล้ว 1/2)";
                    row.ScorePercent = validIds.Count >= 2 ? "2/2 วิชา" : "1/2 วิชา (ยืนยันแล้ว)";
                    row.StampDate = DateTime.Now;

                    if (!string.IsNullOrWhiteSpace(row.NationId))
                    {
                        var nid = row.NationId.Trim();
                        touchedNationIds.Add(nid);
                        _context.RegistrationHistoriesNew.Add(new RegistrationHistoryModel
                        {
                            NationId = nid,
                            EditedByType = "AdminDataTools:PartialPass",
                            CreatedBy = callerUsername,
                            OldData = oldSnapshot,
                            NewData = JsonSerializer.Serialize(new { row.TrainingStatus, row.SubjectNames, passedCourseIds = validIds }),
                            CreatedAt = DateTime.Now
                        });
                    }
                    successCount++;
                }
                else if (action == "mark_failed")
                {
                    row.TrainingStatus = "ไม่ผ่าน (ยืนยันแล้ว)";
                    row.StampDate = DateTime.Now;
                    successCount++;
                }
            }

            await _context.SaveChangesAsync();

            if (touchedNationIds.Count > 0)
            {
                var sync = await TrainingImportService.SyncAllPassedStampsToPersonTraining5yAsync(_context, touchedNationIds);
                totalInserted5y = sync.Inserted5y;
                totalUpdatedRegisters = sync.UpdatedRegisters;
            }

            Log.Information("BatchResolvePartialPasses by {User}: {Success} resolved, {Inserted5y} 5y inserted, {UpdatedReg} registers synced",
                callerUsername, successCount, totalInserted5y, totalUpdatedRegisters);

            return Ok(new
            {
                message = $"ดำเนินการยืนยันแบบกลุ่มสำเร็จ {successCount} รายการ (เพิ่มประวัติ 5 ปี {totalInserted5y} รายวิชา)",
                successCount,
                totalInserted5y,
                totalUpdatedRegisters,
                errors
            });
        }

        private async Task<(bool Ok, string? Error, int Inserted5y, int UpdatedRegisters)> ApplyPartialPassResolutionAsync(
            TrnTrainingResult row,
            ResolvePartialPassRequest req,
            string callerUsername)
        {
            var action = (req.Action ?? "confirm").Trim().ToLowerInvariant();
            var oldSnapshot = JsonSerializer.Serialize(new { row.TrainingStatus, row.SubjectNames, row.ScorePercent });

            if (action == "confirm")
            {
                var allRenewCourses = await _context.RenewCourses.AsNoTracking().ToDictionaryAsync(c => c.Id, c => c.Name);
                var validIds = (req.PassedCourseIds ?? new List<int>())
                    .Distinct()
                    .Where(cid => allRenewCourses.ContainsKey(cid))
                    .OrderBy(cid => cid)
                    .ToList();

                if (validIds.Count == 0)
                    return (false, "กรุณาเลือกรายวิชาที่ผ่านอย่างน้อย 1 วิชา", 0, 0);

                row.SubjectNames = string.Join(", ", validIds.Select(cid => allRenewCourses[cid]));
                row.TrainingStatus = validIds.Count >= 2 ? "ผ่าน (ยืนยันครบ 2/2 วิชา)" : "ผ่าน (ยืนยันวิชาแล้ว 1/2)";
                row.ScorePercent = validIds.Count >= 2 ? "2/2 วิชา" : "1/2 วิชา (ยืนยันแล้ว)";
                row.StampDate = DateTime.Now;

                if (!string.IsNullOrWhiteSpace(row.NationId))
                {
                    var personExists = await _context.Persons.AsNoTracking().AnyAsync(p => p.NationId == row.NationId);
                    if (personExists)
                    {
                        _context.RegistrationHistoriesNew.Add(new RegistrationHistoryModel
                        {
                            NationId = row.NationId,
                            EditedByType = "AdminDataTools:PartialPass",
                            CreatedBy = callerUsername,
                            OldData = oldSnapshot,
                            NewData = JsonSerializer.Serialize(new
                            {
                                row.TrainingStatus,
                                row.SubjectNames,
                                passedCourseIds = validIds,
                                req.Remark
                            }),
                            CreatedAt = DateTime.Now
                        });
                    }
                }

                await _context.SaveChangesAsync();

                int inserted5y = 0, updatedRegisters = 0;
                if (!string.IsNullOrWhiteSpace(row.NationId))
                {
                    var sync = await TrainingImportService.SyncAllPassedStampsToPersonTraining5yAsync(_context, new[] { row.NationId });
                    inserted5y = sync.Inserted5y;
                    updatedRegisters = sync.UpdatedRegisters;
                }

                Log.Information("PartialPass #{Id} ({NationId}) resolved by {User}: {Status} -> {Subjects} (inserted5y={Inserted5y})",
                    row.Id, row.NationId, callerUsername, row.TrainingStatus, row.SubjectNames, inserted5y);

                return (true, null, inserted5y, updatedRegisters);
            }
            else if (action == "mark_failed")
            {
                row.TrainingStatus = "ไม่ผ่าน (ยืนยันแล้ว)";
                row.StampDate = DateTime.Now;
                await _context.SaveChangesAsync();
                Log.Information("PartialPass #{Id} ({NationId}) marked failed by {User}", row.Id, row.NationId, callerUsername);
                return (true, null, 0, 0);
            }
            else if (action == "revert")
            {
                row.TrainingStatus = "ผ่าน (1/2 วิชา)";
                row.ScorePercent = "1/2 วิชา";
                if (!string.IsNullOrWhiteSpace(req.OriginalSubjects))
                {
                    row.SubjectNames = req.OriginalSubjects.Trim();
                }
                row.StampDate = DateTime.Now;
                await _context.SaveChangesAsync();
                Log.Information("PartialPass #{Id} ({NationId}) reverted to pending by {User}", row.Id, row.NationId, callerUsername);
                return (true, null, 0, 0);
            }

            return (false, "Action ไม่ถูกต้อง (รองรับ confirm, mark_failed, revert)", 0, 0);
        }

        // =========================================================================
        // PART 2: DATA DEDUPLICATION & ANOMALY RESOLUTION TOOL
        // =========================================================================

        public class QuickFixPersonRequest
        {
            public string? EmailAlt { get; set; }
            public string? PhoneOtp { get; set; }
            public string? LicenseNo { get; set; }
            public string? FirstNameTh { get; set; }
            public string? LastNameTh { get; set; }
            public bool SyncAdminUserEmail { get; set; } = true;
            public bool SyncRegister { get; set; } = true;
        }

        public class MergePersonsRequest
        {
            public string PrimaryNationId { get; set; } = string.Empty;
            public string DuplicateNationId { get; set; } = string.Empty;
            public bool DeleteDuplicateProfile { get; set; } = true;
        }

        [HttpGet("duplicates")]
        public async Task<IActionResult> ScanDuplicates([FromQuery] string type = "all")
        {
            var (authorized, caller, _) = await AuthorizeDataToolsAsync(requireEdit: false);
            if (!authorized)
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงเครื่องมือตรวจสอบข้อมูลซ้ำ" });

            var persons = await _context.Persons.AsNoTracking().ToListAsync();
            var users = await _context.Users.AsNoTracking().ToListAsync();
            var licenses = await _context.PersonLicenses.AsNoTracking().ToListAsync();
            var affiliations = await _context.PersonAffiliations.AsNoTracking().ToListAsync();
            var branches = await _context.AgentBranches.AsNoTracking().ToDictionaryAsync(b => b.Id, b => b.Name);
            var registers = await _context.Registers
                .AsNoTracking()
                .Select(r => new { r.Id, r.NationalId, r.Email, r.EmailAlt })
                .ToListAsync();

            if (caller.IsBranchScoped)
            {
                var allowedNationIds = await BranchScopeHelper.GetAllowedNationIdsAsync(_context, caller.AllowedBranchIds);
                persons = persons.Where(p => !string.IsNullOrWhiteSpace(p.NationId) && allowedNationIds.Contains(p.NationId.Trim())).ToList();
                users = users.Where(u => !string.IsNullOrWhiteSpace(u.NationId) && allowedNationIds.Contains(u.NationId.Trim())).ToList();
                licenses = licenses.Where(l => !string.IsNullOrWhiteSpace(l.NationId) && allowedNationIds.Contains(l.NationId.Trim())).ToList();
                affiliations = affiliations.Where(a => !string.IsNullOrWhiteSpace(a.NationId) && allowedNationIds.Contains(a.NationId.Trim())).ToList();
                registers = registers.Where(r => !string.IsNullOrWhiteSpace(r.NationalId) && allowedNationIds.Contains(r.NationalId.Trim())).ToList();
            }

            // Precompute child record counts per NationId via fast grouped queries
            var regCounts = await _context.PersonRegistrations.AsNoTracking()
                .Where(x => x.NationId != null)
                .GroupBy(x => x.NationId!)
                .Select(g => new { Key = g.Key, Count = g.Count(), LastTime = g.Max(x => x.completion_time ?? x.start_time) })
                .ToDictionaryAsync(x => x.Key);

            var courseCounts = await _context.PersonCourses.AsNoTracking()
                .Where(x => x.NationId != null)
                .GroupBy(x => x.NationId!)
                .Select(g => new { Key = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.Key, x => x.Count);

            var t5yCounts = await _context.PersonTrainings5y.AsNoTracking()
                .Where(x => x.NationId != null)
                .GroupBy(x => x.NationId!)
                .Select(g => new { Key = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.Key, x => x.Count);

            var stampCounts = await _context.TrainingResults.AsNoTracking()
                .Where(x => x.NationId != null)
                .GroupBy(x => x.NationId!)
                .Select(g => new { Key = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.Key, x => x.Count);

            var docCounts = await _context.PersonDocuments.AsNoTracking()
                .Where(x => x.NationId != null)
                .GroupBy(x => x.NationId!)
                .Select(g => new { Key = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.Key, x => x.Count);

            var userByNation = users
                .Where(u => !string.IsNullOrWhiteSpace(u.NationId))
                .GroupBy(u => u.NationId!.Trim())
                .ToDictionary(g => g.Key, g => g.First());

            var licenseByNation = licenses
                .Where(l => !string.IsNullOrWhiteSpace(l.NationId))
                .GroupBy(l => l.NationId!.Trim())
                .ToDictionary(g => g.Key, g => g.Select(x => x.LicenseNo?.Trim()).FirstOrDefault(x => !string.IsNullOrEmpty(x)) ?? "");

            var branchByNation = affiliations
                .Where(a => !string.IsNullOrWhiteSpace(a.NationId))
                .GroupBy(a => a.NationId!.Trim())
                .ToDictionary(g => g.Key, g =>
                {
                    var bid = g.Select(x => x.BranchId).FirstOrDefault(x => x.HasValue);
                    return bid.HasValue && branches.TryGetValue(bid.Value, out var bn) ? bn : "";
                });

            var personById = persons
                .Where(p => !string.IsNullOrWhiteSpace(p.NationId))
                .ToDictionary(p => p.NationId!.Trim());

            object BuildPersonCard(string nid)
            {
                personById.TryGetValue(nid, out var p);
                userByNation.TryGetValue(nid, out var u);
                licenseByNation.TryGetValue(nid, out var lic);
                branchByNation.TryGetValue(nid, out var br);
                regCounts.TryGetValue(nid, out var rc);

                return new
                {
                    nationId = nid,
                    isValidThaiId = IsValidThaiNationalId(nid),
                    titleTh = p?.TitleTh ?? "",
                    firstNameTh = p?.FirstNameTh ?? "",
                    lastNameTh = p?.LastNameTh ?? "",
                    fullName = p != null ? $"{p.TitleTh}{p.FirstNameTh} {p.LastNameTh}".Trim() : (u?.FullName ?? "(ไม่พบใน person)"),
                    email = p?.EmailAlt ?? "",
                    userEmail = u?.Email ?? "",
                    username = u?.Username ?? "",
                    userId = u?.Id,
                    userRole = u?.Role ?? "",
                    phone = p?.PhoneOtp ?? u?.Phone ?? "",
                    licenseNo = lic ?? "",
                    isPlaceholderLicense = !string.IsNullOrWhiteSpace(lic) && PlaceholderLicenses.Contains(lic),
                    branchName = br ?? "",
                    registrationsCount = rc?.Count ?? 0,
                    coursesCount = courseCounts.GetValueOrDefault(nid, 0),
                    trainings5yCount = t5yCounts.GetValueOrDefault(nid, 0),
                    trainingResultsCount = stampCounts.GetValueOrDefault(nid, 0),
                    documentsCount = docCounts.GetValueOrDefault(nid, 0),
                    lastActivity = rc?.LastTime
                };
            }

            // 1. Duplicate Emails across person.EmailAlt, admin_users.Email, register.email_alt
            var emailMap = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
            void AddEmailRef(string? email, string? nid)
            {
                if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(nid)) return;
                var cleanEmail = email.Trim().ToLowerInvariant();
                if (cleanEmail == "-" || !cleanEmail.Contains('@')) return;
                if (!emailMap.TryGetValue(cleanEmail, out var set))
                {
                    set = new HashSet<string>(StringComparer.Ordinal);
                    emailMap[cleanEmail] = set;
                }
                set.Add(nid.Trim());
            }

            foreach (var p in persons) AddEmailRef(p.EmailAlt, p.NationId);
            foreach (var u in users) AddEmailRef(u.Email, u.NationId);
            foreach (var r in registers)
            {
                AddEmailRef(r.Email, r.NationalId);
                AddEmailRef(r.EmailAlt, r.NationalId);
            }

            var dupEmailGroups = emailMap
                .Where(kv => kv.Value.Count > 1)
                .OrderByDescending(kv => kv.Value.Count)
                .ThenBy(kv => kv.Key)
                .Select(kv => new
                {
                    groupKey = kv.Key,
                    category = "email",
                    label = $"อีเมลซ้ำ: {kv.Key}",
                    count = kv.Value.Count,
                    isPlaceholder = false,
                    members = kv.Value.OrderBy(x => x).Select(BuildPersonCard).ToList()
                })
                .ToList();

            // 2. Duplicate Full Name (TH) across different NationIds (catches swapped-digit NationId typos!)
            var dupNameGroups = persons
                .Where(p => !string.IsNullOrWhiteSpace(p.FirstNameTh) && !string.IsNullOrWhiteSpace(p.LastNameTh) && !string.IsNullOrWhiteSpace(p.NationId))
                .GroupBy(p => $"{p.FirstNameTh!.Trim()} {p.LastNameTh!.Trim()}")
                .Where(g => g.Select(x => x.NationId!.Trim()).Distinct().Count() > 1)
                .OrderByDescending(g => g.Count())
                .ThenBy(g => g.Key)
                .Select(g => new
                {
                    groupKey = g.Key,
                    category = "name",
                    label = $"ชื่อ-สกุลซ้ำ: {g.Key}",
                    count = g.Select(x => x.NationId!.Trim()).Distinct().Count(),
                    isPlaceholder = false,
                    members = g.Select(x => x.NationId!.Trim()).Distinct().OrderBy(x => x).Select(BuildPersonCard).ToList()
                })
                .ToList();

            // 3. Duplicate PhoneOtp (normalized >= 9 digits)
            var dupPhoneGroups = persons
                .Where(p => !string.IsNullOrWhiteSpace(p.NationId))
                .Select(p => new { NationId = p.NationId!.Trim(), Phone = NormalizePhone(p.PhoneOtp) })
                .Where(x => x.Phone.Length >= 9 && !x.Phone.All(c => c == '0'))
                .GroupBy(x => x.Phone)
                .Where(g => g.Select(x => x.NationId).Distinct().Count() > 1)
                .OrderByDescending(g => g.Select(x => x.NationId).Distinct().Count())
                .ThenBy(g => g.Key)
                .Select(g => new
                {
                    groupKey = g.Key,
                    category = "phone",
                    label = $"เบอร์โทรซ้ำ: {g.Key}",
                    count = g.Select(x => x.NationId).Distinct().Count(),
                    isPlaceholder = false,
                    members = g.Select(x => x.NationId).Distinct().OrderBy(x => x).Select(BuildPersonCard).ToList()
                })
                .ToList();

            // 4. Duplicate LicenseNo (including placeholder license numbers like 6804000000.0 / 0000000000 / 0)
            var dupLicenseGroups = licenses
                .Where(l => !string.IsNullOrWhiteSpace(l.LicenseNo) && !string.IsNullOrWhiteSpace(l.NationId))
                .Select(l => new { NationId = l.NationId!.Trim(), LicenseNo = l.LicenseNo!.Trim() })
                .GroupBy(x => x.LicenseNo)
                .Where(g => g.Select(x => x.NationId).Distinct().Count() > 1 || PlaceholderLicenses.Contains(g.Key))
                .OrderBy(g => PlaceholderLicenses.Contains(g.Key) ? 0 : 1)
                .ThenByDescending(g => g.Select(x => x.NationId).Distinct().Count())
                .Select(g => new
                {
                    groupKey = g.Key,
                    category = "license",
                    label = PlaceholderLicenses.Contains(g.Key)
                        ? $"เลขใบอนุญาตค่าเริ่มต้น/ไม่ถูกต้อง: {g.Key}"
                        : $"เลขใบอนุญาตซ้ำ: {g.Key}",
                    count = g.Select(x => x.NationId).Distinct().Count(),
                    isPlaceholder = PlaceholderLicenses.Contains(g.Key),
                    members = g.Select(x => x.NationId).Distinct().OrderBy(x => x).Select(BuildPersonCard).ToList()
                })
                .ToList();

            // 5. Invalid NationId (format/checksum) or duplicate NationId in admin_users
            var invalidIdGroups = new List<object>();
            var invalidPersons = persons
                .Where(p => !IsValidThaiNationalId(p.NationId))
                .Select(p => p.NationId?.Trim() ?? "")
                .Distinct()
                .ToList();

            if (invalidPersons.Count > 0)
            {
                invalidIdGroups.Add(new
                {
                    groupKey = "invalid_thai_id",
                    category = "invalid_id",
                    label = $"เลขบัตรประชาชนไม่ครบ 13 หลัก หรือ Checksum ไม่ถูกต้อง ({invalidPersons.Count} ราย)",
                    count = invalidPersons.Count,
                    isPlaceholder = false,
                    members = invalidPersons.Select(BuildPersonCard).ToList()
                });
            }

            var dupAdminNation = users
                .Where(u => !string.IsNullOrWhiteSpace(u.NationId))
                .GroupBy(u => u.NationId!.Trim())
                .Where(g => g.Count() > 1)
                .ToList();

            foreach (var g in dupAdminNation)
            {
                invalidIdGroups.Add(new
                {
                    groupKey = g.Key,
                    category = "invalid_id",
                    label = $"บัญชีผู้ใช้ (admin_users) ซ้ำซ้อนกับเลขบัตร: {g.Key}",
                    count = g.Count(),
                    isPlaceholder = false,
                    members = g.Select(u => new
                    {
                        nationId = g.Key,
                        isValidThaiId = IsValidThaiNationalId(g.Key),
                        titleTh = "",
                        firstNameTh = u.FullName ?? "",
                        lastNameTh = "",
                        fullName = u.FullName ?? u.Username,
                        email = u.Email ?? "",
                        userEmail = u.Email ?? "",
                        username = u.Username,
                        userId = (int?)u.Id,
                        userRole = u.Role,
                        phone = u.Phone ?? "",
                        licenseNo = "",
                        isPlaceholderLicense = false,
                        branchName = "",
                        registrationsCount = 0,
                        coursesCount = 0,
                        trainings5yCount = 0,
                        trainingResultsCount = 0,
                        documentsCount = 0,
                        lastActivity = u.LastLoginAt
                    }).ToList()
                });
            }

            var placeholderLicenseRecordCount = licenses.Count(l => !string.IsNullOrWhiteSpace(l.LicenseNo) && PlaceholderLicenses.Contains(l.LicenseNo.Trim()));

            var allGroups = new List<object>();
            var t = (type ?? "all").Trim().ToLowerInvariant();
            if (t == "all" || t == "name") allGroups.AddRange(dupNameGroups);
            if (t == "all" || t == "email") allGroups.AddRange(dupEmailGroups);
            if (t == "all" || t == "license") allGroups.AddRange(dupLicenseGroups);
            if (t == "all" || t == "phone") allGroups.AddRange(dupPhoneGroups);
            if (t == "all" || t == "invalid_id") allGroups.AddRange(invalidIdGroups);

            return Ok(new
            {
                summary = new
                {
                    duplicateNameGroups = dupNameGroups.Count,
                    duplicateEmailGroups = dupEmailGroups.Count,
                    duplicatePhoneGroups = dupPhoneGroups.Count,
                    duplicateLicenseGroups = dupLicenseGroups.Count,
                    invalidIdGroups = invalidIdGroups.Count,
                    placeholderLicenseRecordCount,
                    totalGroups = dupNameGroups.Count + dupEmailGroups.Count + dupPhoneGroups.Count + dupLicenseGroups.Count + invalidIdGroups.Count
                },
                groups = allGroups
            });
        }

        [HttpPut("person/{nationId}/quick-fix")]
        public async Task<IActionResult> QuickFixPerson(string nationId, [FromBody] QuickFixPersonRequest req)
        {
            var (authorized, caller, callerUsername) = await AuthorizeDataToolsAsync(requireEdit: true);
            if (!authorized)
                return StatusCode(403, new { message = "ไม่มีสิทธิ์แก้ไขข้อมูลในเมนู Data Tools" });

            var cleanNid = nationId?.Trim() ?? "";
            if (caller.IsBranchScoped &&
                !await BranchScopeHelper.IsPersonInAllowedBranchesAsync(_context, cleanNid, caller.AllowedBranchIds))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์แก้ไขข้อมูลผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
            }

            var person = await _context.Persons.FirstOrDefaultAsync(p => p.NationId == cleanNid);
            if (person == null) return NotFound(new { message = $"ไม่พบข้อมูลผู้สมัครเลขบัตร {cleanNid}" });

            var oldSnapshot = JsonSerializer.Serialize(new
            {
                person.FirstNameTh,
                person.LastNameTh,
                person.EmailAlt,
                person.PhoneOtp
            });

            if (req.EmailAlt != null)
            {
                var newEmail = req.EmailAlt.Trim();
                if (!string.IsNullOrEmpty(newEmail))
                {
                    var conflictUser = await _context.Users
                        .AsNoTracking()
                        .FirstOrDefaultAsync(u => u.Email != null && u.Email.ToLower() == newEmail.ToLower() && u.NationId != cleanNid);
                    if (conflictUser != null)
                    {
                        return BadRequest(new { message = $"อีเมล {newEmail} ถูกใช้งานแล้วโดยบัญชี {conflictUser.Username} ({conflictUser.NationId})" });
                    }
                }
                person.EmailAlt = string.IsNullOrEmpty(newEmail) ? null : newEmail;

                if (req.SyncAdminUserEmail)
                {
                    var user = await _context.Users.FirstOrDefaultAsync(u => u.NationId == cleanNid);
                    if (user != null)
                    {
                        user.Email = string.IsNullOrEmpty(newEmail) ? null : newEmail;
                        user.UpdatedAt = DateTime.UtcNow;
                    }
                }
            }

            if (req.PhoneOtp != null)
            {
                person.PhoneOtp = string.IsNullOrWhiteSpace(req.PhoneOtp) ? null : req.PhoneOtp.Trim();
                var user = await _context.Users.FirstOrDefaultAsync(u => u.NationId == cleanNid);
                if (user != null)
                {
                    user.Phone = person.PhoneOtp;
                    user.UpdatedAt = DateTime.UtcNow;
                }
            }

            if (req.FirstNameTh != null && !string.IsNullOrWhiteSpace(req.FirstNameTh))
            {
                person.FirstNameTh = req.FirstNameTh.Trim();
            }

            if (req.LastNameTh != null && !string.IsNullOrWhiteSpace(req.LastNameTh))
            {
                person.LastNameTh = req.LastNameTh.Trim();
            }

            if (req.LicenseNo != null)
            {
                var cleanLic = req.LicenseNo.Trim();
                var licRows = await _context.PersonLicenses.Where(l => l.NationId == cleanNid).ToListAsync();
                if (licRows.Count == 0 && !string.IsNullOrEmpty(cleanLic))
                {
                    _context.PersonLicenses.Add(new PersonLicense
                    {
                        NationId = cleanNid,
                        LicenseNo = cleanLic
                    });
                }
                else
                {
                    foreach (var l in licRows)
                    {
                        l.LicenseNo = string.IsNullOrEmpty(cleanLic) ? null : cleanLic;
                    }
                }
            }

            if (req.SyncRegister)
            {
                var regRows = await _context.Registers.Where(r => r.NationalId == cleanNid).ToListAsync();
                foreach (var r in regRows)
                {
                    if (req.EmailAlt != null) r.EmailAlt = person.EmailAlt;
                    if (req.PhoneOtp != null) r.PhoneOtp = person.PhoneOtp;
                    if (req.FirstNameTh != null && !string.IsNullOrWhiteSpace(req.FirstNameTh)) r.FirstNameTh = person.FirstNameTh;
                    if (req.LastNameTh != null && !string.IsNullOrWhiteSpace(req.LastNameTh)) r.LastNameTh = person.LastNameTh;
                    if (req.LicenseNo != null) r.LicenseNo = string.IsNullOrWhiteSpace(req.LicenseNo) ? null : req.LicenseNo.Trim();
                    r.UpdatedAt = DateTime.Now;
                }
            }

            _context.RegistrationHistoriesNew.Add(new RegistrationHistoryModel
            {
                NationId = cleanNid,
                EditedByType = "AdminDataTools:QuickFix",
                CreatedBy = callerUsername,
                OldData = oldSnapshot,
                NewData = JsonSerializer.Serialize(new
                {
                    person.FirstNameTh,
                    person.LastNameTh,
                    person.EmailAlt,
                    person.PhoneOtp,
                    req.LicenseNo
                }),
                CreatedAt = DateTime.Now
            });

            await _context.SaveChangesAsync();
            Log.Information("QuickFixPerson {NationId} updated by {User}", cleanNid, callerUsername);

            return Ok(new { message = "บันทึกการแก้ไขข้อมูลเรียบร้อยแล้ว", nationId = cleanNid });
        }

        [HttpPost("fix-placeholder-licenses")]
        public async Task<IActionResult> FixPlaceholderLicenses()
        {
            var (authorized, caller, callerUsername) = await AuthorizeDataToolsAsync(requireEdit: true);
            if (!authorized)
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ล้างค่าเลขใบอนุญาตเริ่มต้นในเมนู Data Tools" });

            var badLicenses = await _context.PersonLicenses
                .Where(l => l.LicenseNo != null && PlaceholderLicenses.Contains(l.LicenseNo.Trim()))
                .ToListAsync();

            if (caller.IsBranchScoped)
            {
                var allowedNationIds = await BranchScopeHelper.GetAllowedNationIdsAsync(_context, caller.AllowedBranchIds);
                badLicenses = badLicenses
                    .Where(l => !string.IsNullOrWhiteSpace(l.NationId) && allowedNationIds.Contains(l.NationId.Trim()))
                    .ToList();
            }

            var affectedNids = badLicenses
                .Where(l => !string.IsNullOrWhiteSpace(l.NationId))
                .Select(l => l.NationId!.Trim())
                .Distinct()
                .ToHashSet();

            foreach (var l in badLicenses)
            {
                l.LicenseNo = null;
            }

            if (affectedNids.Count > 0)
            {
                var badRegs = await _context.Registers
                    .Where(r => r.NationalId != null && affectedNids.Contains(r.NationalId) && r.LicenseNo != null && PlaceholderLicenses.Contains(r.LicenseNo.Trim()))
                    .ToListAsync();
                foreach (var r in badRegs)
                {
                    r.LicenseNo = null;
                    r.UpdatedAt = DateTime.Now;
                }
            }

            await _context.SaveChangesAsync();
            Log.Information("FixPlaceholderLicenses by {User}: cleared {Count} placeholder license rows across {Persons} persons",
                callerUsername, badLicenses.Count, affectedNids.Count);

            return Ok(new
            {
                message = $"ล้างเลขใบอนุญาตค่าเริ่มต้นที่ไม่ถูกต้องเรียบร้อยแล้ว ({badLicenses.Count} รายการ / {affectedNids.Count} คน)",
                clearedCount = badLicenses.Count,
                affectedPersons = affectedNids.Count
            });
        }

        [HttpPost("merge-persons")]
        public async Task<IActionResult> MergePersons([FromBody] MergePersonsRequest req)
        {
            var (authorized, caller, callerUsername) = await AuthorizeDataToolsAsync(requireEdit: true);
            if (!authorized)
                return StatusCode(403, new { message = "ไม่มีสิทธิ์รวมโปรไฟล์ซ้ำซ้อนในเมนู Data Tools" });

            var primaryId = req.PrimaryNationId?.Trim() ?? "";
            var dupId = req.DuplicateNationId?.Trim() ?? "";

            if (string.IsNullOrEmpty(primaryId) || string.IsNullOrEmpty(dupId))
                return BadRequest(new { message = "กรุณาระบุทั้งเลขบัตรหลัก (Primary) และเลขบัตรซ้ำ (Duplicate)" });

            if (primaryId == dupId)
                return BadRequest(new { message = "ไม่สามารถรวมโปรไฟล์เลขบัตรเดียวกันได้" });

            if (caller.IsBranchScoped)
            {
                var primaryInBranch = await BranchScopeHelper.IsPersonInAllowedBranchesAsync(_context, primaryId, caller.AllowedBranchIds);
                var dupInBranch = await BranchScopeHelper.IsPersonInAllowedBranchesAsync(_context, dupId, caller.AllowedBranchIds);
                if (!primaryInBranch || !dupInBranch)
                {
                    return StatusCode(403, new { message = "ไม่สามารถรวมโปรไฟล์ของผู้สมัครนอกสาขาที่ได้รับมอบหมายได้" });
                }
            }

            var primary = await _context.Persons.FirstOrDefaultAsync(p => p.NationId == primaryId);
            var duplicate = await _context.Persons.FirstOrDefaultAsync(p => p.NationId == dupId);

            if (primary == null) return NotFound(new { message = $"ไม่พบโปรไฟล์หลัก ({primaryId})" });
            if (duplicate == null) return NotFound(new { message = $"ไม่พบโปรไฟล์ซ้ำ ({dupId})" });

            // Safety: never merge/delete an Admin/Superadmin account
            var dupUsers = await _context.Users.Where(u => u.NationId == dupId).ToListAsync();
            if (dupUsers.Any(u => RoleHierarchy.GetRoleLevel(u.Role) > 10))
            {
                return BadRequest(new { message = $"ไม่สามารถรวมโปรไฟล์ {dupId} ได้ เนื่องจากมีบัญชีผู้ดูแลระบบ (Admin/Staff) ผูกอยู่" });
            }

            await using var tx = await _context.Database.BeginTransactionAsync();
            try
            {
                var summary = new Dictionary<string, int>();

                // 1. Fill missing scalar fields on primary from duplicate
                if (string.IsNullOrWhiteSpace(primary.EmailAlt) && !string.IsNullOrWhiteSpace(duplicate.EmailAlt)) primary.EmailAlt = duplicate.EmailAlt;
                if (string.IsNullOrWhiteSpace(primary.PhoneOtp) && !string.IsNullOrWhiteSpace(duplicate.PhoneOtp)) primary.PhoneOtp = duplicate.PhoneOtp;
                if (string.IsNullOrWhiteSpace(primary.LineId) && !string.IsNullOrWhiteSpace(duplicate.LineId)) primary.LineId = duplicate.LineId;
                if (primary.BirthDate == null && duplicate.BirthDate != null) primary.BirthDate = duplicate.BirthDate;
                if (primary.IdCardExpiry == null && duplicate.IdCardExpiry != null) primary.IdCardExpiry = duplicate.IdCardExpiry;
                if (!string.IsNullOrWhiteSpace(duplicate.Remark))
                {
                    primary.Remark = string.IsNullOrWhiteSpace(primary.Remark)
                        ? duplicate.Remark
                        : $"{primary.Remark} | [รวมจาก {dupId}]: {duplicate.Remark}";
                }

                // 2. PersonRegistrations: reassign
                var dupRegs = await _context.PersonRegistrations.Where(r => r.NationId == dupId).ToListAsync();
                foreach (var r in dupRegs) r.NationId = primaryId;
                summary["registrations"] = dupRegs.Count;

                // 3. PersonCourses: reassign unique, remove exact duplicates
                var primaryCourseKeys = (await _context.PersonCourses.AsNoTracking()
                    .Where(c => c.NationId == primaryId)
                    .Select(c => new { c.CourseId, c.CourseDateId, c.RenewOtherId })
                    .ToListAsync())
                    .Select(c => (c.CourseId, c.CourseDateId, c.RenewOtherId))
                    .ToHashSet();

                var dupCourses = await _context.PersonCourses.Where(c => c.NationId == dupId).ToListAsync();
                int movedCourses = 0;
                foreach (var c in dupCourses)
                {
                    var key = (c.CourseId, c.CourseDateId, c.RenewOtherId);
                    if (primaryCourseKeys.Add(key))
                    {
                        c.NationId = primaryId;
                        movedCourses++;
                    }
                    else
                    {
                        _context.PersonCourses.Remove(c);
                    }
                }
                summary["courses"] = movedCourses;

                // 4. PersonTrainings5y: reassign unique, remove duplicates
                var primary5y = (await _context.PersonTrainings5y.AsNoTracking()
                    .Where(t => t.NationId == primaryId && t.CourseId != null)
                    .Select(t => t.CourseId!.Value)
                    .ToListAsync())
                    .ToHashSet();

                var dup5y = await _context.PersonTrainings5y.Where(t => t.NationId == dupId).ToListAsync();
                int moved5y = 0;
                foreach (var t in dup5y)
                {
                    if (t.CourseId.HasValue && primary5y.Add(t.CourseId.Value))
                    {
                        t.NationId = primaryId;
                        moved5y++;
                    }
                    else
                    {
                        _context.PersonTrainings5y.Remove(t);
                    }
                }
                summary["trainings5y"] = moved5y;

                // 5. TrnTrainingResults: reassign
                var dupStamps = await _context.TrainingResults.Where(t => t.NationId == dupId).ToListAsync();
                foreach (var s in dupStamps) s.NationId = primaryId;
                summary["trainingResults"] = dupStamps.Count;

                // 6. PersonDocuments: reassign missing DocumentTypes, remove redundant
                var primaryDocTypes = (await _context.PersonDocuments.AsNoTracking()
                    .Where(d => d.NationId == primaryId && d.DocumentType != null)
                    .Select(d => d.DocumentType!.ToLower())
                    .ToListAsync())
                    .ToHashSet();

                var dupDocs = await _context.PersonDocuments.Where(d => d.NationId == dupId).ToListAsync();
                int movedDocs = 0;
                foreach (var d in dupDocs)
                {
                    var dt = (d.DocumentType ?? "").ToLowerInvariant();
                    if (!string.IsNullOrEmpty(dt) && primaryDocTypes.Add(dt))
                    {
                        d.NationId = primaryId;
                        movedDocs++;
                    }
                    else
                    {
                        _context.PersonDocuments.Remove(d);
                    }
                }
                summary["documents"] = movedDocs;

                // 7. PersonAddresses: reassign missing AddressTypes
                var primaryAddrTypes = (await _context.PersonAddresses.AsNoTracking()
                    .Where(a => a.NationId == primaryId)
                    .Select(a => (a.AddressType ?? "").ToLower())
                    .ToListAsync())
                    .ToHashSet();

                var dupAddrs = await _context.PersonAddresses.Where(a => a.NationId == dupId).ToListAsync();
                int movedAddrs = 0;
                foreach (var a in dupAddrs)
                {
                    if (primaryAddrTypes.Add((a.AddressType ?? "").ToLowerInvariant()))
                    {
                        a.NationId = primaryId;
                        movedAddrs++;
                    }
                    else
                    {
                        _context.PersonAddresses.Remove(a);
                    }
                }
                summary["addresses"] = movedAddrs;

                // 8. PersonLicenses: keep primary if valid, else move from duplicate
                var primaryLics = await _context.PersonLicenses.Where(l => l.NationId == primaryId).ToListAsync();
                var dupLics = await _context.PersonLicenses.Where(l => l.NationId == dupId).ToListAsync();
                bool primaryHasValidLic = primaryLics.Any(l => !string.IsNullOrWhiteSpace(l.LicenseNo) && !PlaceholderLicenses.Contains(l.LicenseNo.Trim()));
                int movedLics = 0;
                foreach (var l in dupLics)
                {
                    if (!primaryHasValidLic && !string.IsNullOrWhiteSpace(l.LicenseNo) && !PlaceholderLicenses.Contains(l.LicenseNo.Trim()))
                    {
                        l.NationId = primaryId;
                        primaryHasValidLic = true;
                        movedLics++;
                    }
                    else
                    {
                        _context.PersonLicenses.Remove(l);
                    }
                }
                summary["licenses"] = movedLics;

                // 9. PersonAffiliations
                bool primaryHasAff = await _context.PersonAffiliations.AnyAsync(a => a.NationId == primaryId);
                var dupAffs = await _context.PersonAffiliations.Where(a => a.NationId == dupId).ToListAsync();
                int movedAffs = 0;
                foreach (var a in dupAffs)
                {
                    if (!primaryHasAff)
                    {
                        a.NationId = primaryId;
                        primaryHasAff = true;
                        movedAffs++;
                    }
                    else
                    {
                        _context.PersonAffiliations.Remove(a);
                    }
                }
                summary["affiliations"] = movedAffs;

                // 10. PersonOthers & sub-tables
                bool primaryHasOther = await _context.PersonOthers.AnyAsync(o => o.NationId == primaryId);
                var dupOthers = await _context.PersonOthers.Where(o => o.NationId == dupId).ToListAsync();
                var dupOtherIds = dupOthers.Select(o => o.id).ToList();
                var dupSalesAreas = await _context.PersonOtherSalesAreas.Where(x => x.NationId == dupId || (x.OtherId != null && dupOtherIds.Contains(x.OtherId.Value))).ToListAsync();
                var dupCompanies = await _context.PersonOtherCompanies.Where(x => x.NationId == dupId || (x.OtherId != null && dupOtherIds.Contains(x.OtherId.Value))).ToListAsync();
                var dupSpecs = await _context.PersonOtherSpecialties.Where(x => x.NationId == dupId || (x.OtherId != null && dupOtherIds.Contains(x.OtherId.Value))).ToListAsync();

                if (!primaryHasOther && dupOthers.Count > 0)
                {
                    foreach (var o in dupOthers) o.NationId = primaryId;
                    foreach (var s in dupSalesAreas) s.NationId = primaryId;
                    foreach (var c in dupCompanies) c.NationId = primaryId;
                    foreach (var sp in dupSpecs) sp.NationId = primaryId;
                }
                else
                {
                    _context.PersonOtherSalesAreas.RemoveRange(dupSalesAreas);
                    _context.PersonOtherCompanies.RemoveRange(dupCompanies);
                    _context.PersonOtherSpecialties.RemoveRange(dupSpecs);
                    _context.PersonOthers.RemoveRange(dupOthers);
                }

                // 11. RegistrationHistoriesNew: reassign
                var dupHistories = await _context.RegistrationHistoriesNew.Where(h => h.NationId == dupId).ToListAsync();
                foreach (var h in dupHistories) h.NationId = primaryId;

                // 12. Legacy Register table
                bool primaryHasLegacyReg = await _context.Registers.AnyAsync(r => r.NationalId == primaryId);
                var dupLegacyRegs = await _context.Registers.Where(r => r.NationalId == dupId).ToListAsync();
                if (!primaryHasLegacyReg && dupLegacyRegs.Count > 0)
                {
                    dupLegacyRegs[0].NationalId = primaryId;
                    if (dupLegacyRegs.Count > 1) _context.Registers.RemoveRange(dupLegacyRegs.Skip(1));
                }
                else
                {
                    _context.Registers.RemoveRange(dupLegacyRegs);
                }

                // 13. admin_users (Applicant accounts only)
                bool primaryHasUser = await _context.Users.AnyAsync(u => u.NationId == primaryId);
                if (!primaryHasUser && dupUsers.Count > 0)
                {
                    dupUsers[0].NationId = primaryId;
                    dupUsers[0].UpdatedAt = DateTime.UtcNow;
                    if (dupUsers.Count > 1) _context.Users.RemoveRange(dupUsers.Skip(1));
                }
                else if (dupUsers.Count > 0)
                {
                    _context.Users.RemoveRange(dupUsers);
                }

                // 14. Delete duplicate Person row
                if (req.DeleteDuplicateProfile)
                {
                    _context.Persons.Remove(duplicate);
                }

                // 15. Write Merge Audit Log
                _context.RegistrationHistoriesNew.Add(new RegistrationHistoryModel
                {
                    NationId = primaryId,
                    EditedByType = "AdminDataTools:MergePerson",
                    CreatedBy = callerUsername,
                    OldData = JsonSerializer.Serialize(new
                    {
                        mergedFromNationId = dupId,
                        duplicateName = $"{duplicate.TitleTh}{duplicate.FirstNameTh} {duplicate.LastNameTh}".Trim(),
                        duplicateEmail = duplicate.EmailAlt,
                        duplicatePhone = duplicate.PhoneOtp
                    }),
                    NewData = JsonSerializer.Serialize(new
                    {
                        primaryNationId = primaryId,
                        movedCounts = summary,
                        deletedDuplicate = req.DeleteDuplicateProfile
                    }),
                    CreatedAt = DateTime.Now
                });

                await _context.SaveChangesAsync();

                // Re-sync 5y history on legacy register
                await TrainingImportService.SyncAllPassedStampsToPersonTraining5yAsync(_context, new[] { primaryId });

                await tx.CommitAsync();

                Log.Information("MergePersons by {User}: merged {DupId} into {PrimaryId} ({Summary})",
                    callerUsername, dupId, primaryId, JsonSerializer.Serialize(summary));

                return Ok(new
                {
                    message = $"รวมโปรไฟล์ {dupId} เข้าสู่ {primaryId} เรียบร้อยแล้ว",
                    primaryNationId = primaryId,
                    duplicateNationId = dupId,
                    movedCounts = summary
                });
            }
            catch (Exception ex)
            {
                await tx.RollbackAsync();
                Log.Error(ex, "MergePersons failed: {DupId} -> {PrimaryId}", dupId, primaryId);
                return StatusCode(500, new { message = "เกิดข้อผิดพลาดในการรวมโปรไฟล์: " + ex.Message });
            }
        }
    }
}
