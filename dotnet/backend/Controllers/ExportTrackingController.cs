using System.Text.Json;
using backend.Common;
using backend.Data;
using backend.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend.Controllers
{
    [Route("api/export-tracking")]
    [ApiController]
    [Authorize]
    public class ExportTrackingController : ControllerBase
    {
        private readonly AppDbContext _context;

        public ExportTrackingController(AppDbContext context)
        {
            _context = context;
        }

        public static string? ResolveClientIp(HttpContext? httpContext)
        {
            if (httpContext == null) return null;
            var forwarded = httpContext.Request.Headers["X-Forwarded-For"].FirstOrDefault();
            if (!string.IsNullOrWhiteSpace(forwarded))
            {
                return forwarded.Split(',')[0].Trim();
            }
            return httpContext.Connection?.RemoteIpAddress?.ToString();
        }

        public static string? ResolveUserAgent(HttpContext? httpContext)
        {
            var ua = httpContext?.Request?.Headers["User-Agent"].FirstOrDefault();
            if (string.IsNullOrWhiteSpace(ua)) return null;
            ua = ua.Trim();
            return ua.Length > 240 ? ua.Substring(0, 240) : ua;
        }

        public static async Task<ExportAuditLog> RecordExportLogAsync(
            AppDbContext context,
            HttpContext? httpContext,
            CallerContextInfo caller,
            string reportSource,
            string reportTitle,
            string fileFormat,
            string? fileName,
            int rowCount,
            string? columnMode,
            object? filterCriteria,
            string? filterSummary,
            string? branchScope,
            string status = "Success",
            string? presetName = null,
            int? presetId = null)
        {
            var username = !string.IsNullOrWhiteSpace(caller.Username)
                ? caller.Username!
                : (!string.IsNullOrWhiteSpace(caller.Email) ? caller.Email! : "anonymous");

            var log = new ExportAuditLog
            {
                UserId = caller.UserId,
                ExporterUsername = username,
                ExporterRole = caller.Role,
                ReportSource = string.IsNullOrWhiteSpace(reportSource) ? "export_data" : reportSource.Trim(),
                ReportTitle = string.IsNullOrWhiteSpace(reportTitle) ? null : reportTitle.Trim(),
                FileFormat = string.IsNullOrWhiteSpace(fileFormat) ? "xlsx" : fileFormat.Trim().ToLowerInvariant(),
                FileName = string.IsNullOrWhiteSpace(fileName) ? null : fileName.Trim(),
                RowCount = Math.Max(0, rowCount),
                ColumnMode = string.IsNullOrWhiteSpace(columnMode) ? null : columnMode.Trim(),
                FilterCriteriaJson = filterCriteria == null ? null : JsonSerializer.Serialize(filterCriteria),
                FilterSummary = string.IsNullOrWhiteSpace(filterSummary)
                    ? null
                    : (filterSummary.Length > 590 ? filterSummary.Substring(0, 590) : filterSummary.Trim()),
                BranchScope = string.IsNullOrWhiteSpace(branchScope) ? null : branchScope.Trim(),
                IpAddress = ResolveClientIp(httpContext),
                UserAgent = ResolveUserAgent(httpContext),
                Status = string.IsNullOrWhiteSpace(status) ? "Success" : status.Trim(),
                PresetName = string.IsNullOrWhiteSpace(presetName) ? null : presetName.Trim(),
                ExportedAt = DateTime.UtcNow
            };

            context.ExportAuditLogs.Add(log);

            if (presetId.HasValue && presetId.Value > 0)
            {
                var preset = await context.SavedReportPresets.FirstOrDefaultAsync(p => p.Id == presetId.Value);
                if (preset != null)
                {
                    preset.UseCount += 1;
                    preset.LastUsedAt = DateTime.UtcNow;
                }
            }

            await context.SaveChangesAsync();
            return log;
        }

        private static bool IsApplicant(CallerContextInfo caller)
            => string.Equals(caller.Role?.Trim(), "applicant", StringComparison.OrdinalIgnoreCase);

        private static bool IsAdminOrSuperadmin(CallerContextInfo caller)
        {
            var r = caller.Role?.Trim().ToLowerInvariant();
            return r == "superadmin" || r == "admin";
        }

        private static bool CanManagePersonalPresets(CallerContextInfo caller)
        {
            var r = caller.Role?.Trim().ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(r)) return false;
            return r != "applicant" && r != "viewer";
        }

        // =====================================================================
        // 1. Export Audit Logs
        // =====================================================================

        [HttpGet("logs")]
        public async Task<IActionResult> GetExportLogs(
            [FromQuery] string? source = null,
            [FromQuery] string? format = null,
            [FromQuery] string? status = null,
            [FromQuery] string? username = null,
            [FromQuery] string? search = null,
            [FromQuery] DateTime? fromDate = null,
            [FromQuery] DateTime? toDate = null,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 50)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (IsApplicant(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงประวัติการส่งออกข้อมูล" });
            }

            page = Math.Max(1, page);
            pageSize = Math.Clamp(pageSize, 1, 200);

            var query = _context.ExportAuditLogs.AsNoTracking().AsQueryable();

            // Branch-scoped managers see only their own export activity (cannot inspect other branches)
            if (caller.IsBranchScoped)
            {
                var myUsername = caller.Username ?? "";
                query = query.Where(l =>
                    (caller.UserId.HasValue && l.UserId == caller.UserId.Value)
                    || (!string.IsNullOrEmpty(myUsername) && l.ExporterUsername == myUsername));
            }

            if (!string.IsNullOrWhiteSpace(source) && !source.Equals("all", StringComparison.OrdinalIgnoreCase))
            {
                var src = source.Trim();
                query = query.Where(l => l.ReportSource == src);
            }

            if (!string.IsNullOrWhiteSpace(format) && !format.Equals("all", StringComparison.OrdinalIgnoreCase))
            {
                var fmt = format.Trim().ToLowerInvariant();
                query = query.Where(l => l.FileFormat.ToLower().Contains(fmt));
            }

            if (!string.IsNullOrWhiteSpace(status) && !status.Equals("all", StringComparison.OrdinalIgnoreCase))
            {
                var st = status.Trim();
                query = query.Where(l => l.Status == st);
            }

            if (!string.IsNullOrWhiteSpace(username))
            {
                var u = username.Trim().ToLowerInvariant();
                query = query.Where(l => l.ExporterUsername.ToLower().Contains(u));
            }

            if (fromDate.HasValue)
            {
                var startUtc = DateTime.SpecifyKind(fromDate.Value.Date, DateTimeKind.Utc).AddHours(-7);
                query = query.Where(l => l.ExportedAt >= startUtc);
            }

            if (toDate.HasValue)
            {
                var endUtc = DateTime.SpecifyKind(toDate.Value.Date.AddDays(1), DateTimeKind.Utc).AddHours(-7);
                query = query.Where(l => l.ExportedAt < endUtc);
            }

            if (!string.IsNullOrWhiteSpace(search))
            {
                var q = search.Trim().ToLowerInvariant();
                query = query.Where(l =>
                    l.ExporterUsername.ToLower().Contains(q)
                    || (l.ReportTitle != null && l.ReportTitle.ToLower().Contains(q))
                    || (l.FileName != null && l.FileName.ToLower().Contains(q))
                    || (l.FilterSummary != null && l.FilterSummary.ToLower().Contains(q))
                    || (l.BranchScope != null && l.BranchScope.ToLower().Contains(q))
                    || (l.PresetName != null && l.PresetName.ToLower().Contains(q)));
            }

            var totalCount = await query.CountAsync();

            var summaryRows = await query
                .Select(l => new
                {
                    l.RowCount,
                    l.FileFormat,
                    l.ExporterUsername,
                    l.ExportedAt,
                    l.Status
                })
                .ToListAsync();

            var todayBangkokStartUtc = DateTime.UtcNow.AddHours(7).Date.AddHours(-7);
            var todayExports = summaryRows.Count(r => r.ExportedAt >= todayBangkokStartUtc);
            var totalRowsExported = summaryRows.Sum(r => (long)r.RowCount);
            var uniqueExporters = summaryRows
                .Select(r => r.ExporterUsername)
                .Where(u => !string.IsNullOrWhiteSpace(u))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .Count();

            var items = await query
                .OrderByDescending(l => l.ExportedAt)
                .ThenByDescending(l => l.Id)
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .ToListAsync();

            return Ok(new
            {
                page,
                pageSize,
                totalCount,
                totalPages = (int)Math.Ceiling(totalCount / (double)pageSize),
                summary = new
                {
                    totalExports = totalCount,
                    todayExports,
                    totalRowsExported,
                    uniqueExporters
                },
                items = items.Select(l => new
                {
                    l.Id,
                    l.UserId,
                    l.ExporterUsername,
                    l.ExporterRole,
                    l.ReportSource,
                    l.ReportTitle,
                    l.FileFormat,
                    l.FileName,
                    l.RowCount,
                    l.ColumnMode,
                    l.FilterCriteriaJson,
                    l.FilterSummary,
                    l.BranchScope,
                    l.IpAddress,
                    l.Status,
                    l.PresetName,
                    l.ExportedAt
                })
            });
        }

        public class CreateExportLogRequest
        {
            public string ReportSource { get; set; } = "export_data";
            public string? ReportTitle { get; set; }
            public string FileFormat { get; set; } = "csv";
            public string? FileName { get; set; }
            public int RowCount { get; set; }
            public string? ColumnMode { get; set; }
            public object? FilterCriteria { get; set; }
            public string? FilterSummary { get; set; }
            public string? BranchScope { get; set; }
            public string? Status { get; set; }
            public string? PresetName { get; set; }
            public int? PresetId { get; set; }
        }

        [HttpPost("logs")]
        public async Task<IActionResult> CreateExportLog([FromBody] CreateExportLogRequest request)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (IsApplicant(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์บันทึกประวัติการส่งออก" });
            }

            request ??= new CreateExportLogRequest();

            var log = await RecordExportLogAsync(
                _context,
                HttpContext,
                caller,
                request.ReportSource,
                request.ReportTitle ?? request.ReportSource,
                request.FileFormat,
                request.FileName,
                request.RowCount,
                request.ColumnMode,
                request.FilterCriteria,
                request.FilterSummary,
                request.BranchScope,
                request.Status ?? "Success",
                request.PresetName,
                request.PresetId);

            return Ok(new { id = log.Id, exportedAt = log.ExportedAt });
        }

        public class FinalizeExportLogRequest
        {
            public string? FileFormat { get; set; }
            public string? FileName { get; set; }
            public int? RowCount { get; set; }
            public string? Status { get; set; }
            public string? PresetName { get; set; }
            public string? ColumnMode { get; set; }
            public string? FilterSummary { get; set; }
        }

        [HttpPatch("logs/{id}/finalize")]
        [HttpPost("logs/{id}/finalize")]
        public async Task<IActionResult> FinalizeExportLog(int id, [FromBody] FinalizeExportLogRequest request)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (IsApplicant(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์แก้ไขประวัติการส่งออก" });
            }

            var log = await _context.ExportAuditLogs.FirstOrDefaultAsync(l => l.Id == id);
            if (log == null)
            {
                return NotFound(new { message = "ไม่พบรายการ Export Log" });
            }

            bool isOwner = (caller.UserId.HasValue && log.UserId == caller.UserId.Value)
                || (!string.IsNullOrWhiteSpace(caller.Username) && string.Equals(log.ExporterUsername, caller.Username, StringComparison.OrdinalIgnoreCase));
            if (!isOwner && !IsAdminOrSuperadmin(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์อัปเดตรายการ Export Log ของผู้ใช้อื่น" });
            }

            if (!string.IsNullOrWhiteSpace(request?.FileFormat)) log.FileFormat = request.FileFormat.Trim().ToLowerInvariant();
            if (!string.IsNullOrWhiteSpace(request?.FileName)) log.FileName = request.FileName.Trim();
            if (request?.RowCount.HasValue == true) log.RowCount = Math.Max(0, request.RowCount.Value);
            if (!string.IsNullOrWhiteSpace(request?.Status)) log.Status = request.Status.Trim();
            if (!string.IsNullOrWhiteSpace(request?.PresetName)) log.PresetName = request.PresetName.Trim();
            if (!string.IsNullOrWhiteSpace(request?.ColumnMode)) log.ColumnMode = request.ColumnMode.Trim();
            if (!string.IsNullOrWhiteSpace(request?.FilterSummary))
            {
                log.FilterSummary = request.FilterSummary.Length > 590
                    ? request.FilterSummary.Substring(0, 590)
                    : request.FilterSummary.Trim();
            }

            await _context.SaveChangesAsync();
            return Ok(new { id = log.Id, fileFormat = log.FileFormat, fileName = log.FileName, status = log.Status });
        }

        // =====================================================================
        // 2. Saved Report Presets
        // =====================================================================

        [HttpGet("presets")]
        public async Task<IActionResult> GetPresets([FromQuery] string? source = null)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (IsApplicant(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึง Preset รายงาน" });
            }

            var query = _context.SavedReportPresets.AsNoTracking().AsQueryable();
            if (!string.IsNullOrWhiteSpace(source))
            {
                var s = source.Trim();
                query = query.Where(p => p.ReportSource == s);
            }

            var myUsername = caller.Username ?? "";
            if (!IsAdminOrSuperadmin(caller))
            {
                query = query.Where(p =>
                    p.IsShared
                    || (caller.UserId.HasValue && p.OwnerUserId == caller.UserId.Value)
                    || (!string.IsNullOrEmpty(myUsername) && p.OwnerUsername == myUsername));
            }
            else
            {
                // Even Admins see their own + shared presets (not other admins' private presets unless shared)
                query = query.Where(p =>
                    p.IsShared
                    || (caller.UserId.HasValue && p.OwnerUserId == caller.UserId.Value)
                    || (!string.IsNullOrEmpty(myUsername) && p.OwnerUsername == myUsername));
            }

            var presets = await query
                .OrderByDescending(p => p.IsShared)
                .ThenByDescending(p => p.LastUsedAt ?? p.UpdatedAt)
                .ToListAsync();

            bool canCreate = CanManagePersonalPresets(caller);
            bool canShare = IsAdminOrSuperadmin(caller);

            return Ok(new
            {
                canCreate,
                canShare,
                items = presets.Select(p =>
                {
                    bool isOwner = (caller.UserId.HasValue && p.OwnerUserId == caller.UserId.Value)
                        || (!string.IsNullOrEmpty(myUsername) && string.Equals(p.OwnerUsername, myUsername, StringComparison.OrdinalIgnoreCase));
                    return new
                    {
                        p.Id,
                        p.Name,
                        p.Description,
                        p.ReportSource,
                        p.OwnerUserId,
                        p.OwnerUsername,
                        p.IsShared,
                        p.ConfigJson,
                        p.UseCount,
                        p.LastUsedAt,
                        p.CreatedAt,
                        p.UpdatedAt,
                        canEdit = canCreate && (isOwner || (p.IsShared && canShare)),
                        isOwner
                    };
                })
            });
        }

        public class SavePresetRequest
        {
            public string Name { get; set; } = "";
            public string? Description { get; set; }
            public string ReportSource { get; set; } = "export_data";
            public bool IsShared { get; set; }
            public JsonElement Config { get; set; }
            public string? ConfigJson { get; set; }
        }

        [HttpPost("presets")]
        public async Task<IActionResult> CreatePreset([FromBody] SavePresetRequest request)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!CanManagePersonalPresets(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์บันทึกชุดรูปแบบรายงาน (Saved Preset)" });
            }

            if (string.IsNullOrWhiteSpace(request?.Name))
            {
                return BadRequest(new { message = "กรุณาระบุชื่อชุดรายงาน (Preset Name)" });
            }

            var name = request.Name.Trim();
            if (name.Length > 120) name = name.Substring(0, 120);

            string configStr = !string.IsNullOrWhiteSpace(request.ConfigJson)
                ? request.ConfigJson
                : (request.Config.ValueKind != JsonValueKind.Undefined && request.Config.ValueKind != JsonValueKind.Null
                    ? request.Config.GetRawText()
                    : "{}");

            try
            {
                using var _ = JsonDocument.Parse(configStr);
            }
            catch
            {
                return BadRequest(new { message = "รูปแบบ Config JSON ไม่ถูกต้อง" });
            }

            bool allowShared = IsAdminOrSuperadmin(caller) && request.IsShared;
            var ownerUsername = !string.IsNullOrWhiteSpace(caller.Username) ? caller.Username! : (caller.Email ?? "admin");
            var now = DateTime.UtcNow;

            var preset = new SavedReportPreset
            {
                Name = name,
                Description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim(),
                ReportSource = string.IsNullOrWhiteSpace(request.ReportSource) ? "export_data" : request.ReportSource.Trim(),
                OwnerUserId = caller.UserId,
                OwnerUsername = ownerUsername,
                IsShared = allowShared,
                ConfigJson = configStr,
                UseCount = 0,
                CreatedAt = now,
                UpdatedAt = now
            };

            _context.SavedReportPresets.Add(preset);
            await _context.SaveChangesAsync();

            return Ok(new
            {
                preset.Id,
                preset.Name,
                preset.Description,
                preset.ReportSource,
                preset.OwnerUsername,
                preset.IsShared,
                preset.ConfigJson,
                preset.UseCount,
                preset.CreatedAt,
                preset.UpdatedAt,
                canEdit = true,
                isOwner = true,
                message = "บันทึกชุดรายงานสำเร็จ"
            });
        }

        [HttpPut("presets/{id}")]
        public async Task<IActionResult> UpdatePreset(int id, [FromBody] SavePresetRequest request)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!CanManagePersonalPresets(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์แก้ไขชุดรายงาน" });
            }

            var preset = await _context.SavedReportPresets.FirstOrDefaultAsync(p => p.Id == id);
            if (preset == null)
            {
                return NotFound(new { message = "ไม่พบ Preset ที่ต้องการแก้ไข" });
            }

            bool isOwner = (caller.UserId.HasValue && preset.OwnerUserId == caller.UserId.Value)
                || (!string.IsNullOrWhiteSpace(caller.Username) && string.Equals(preset.OwnerUsername, caller.Username, StringComparison.OrdinalIgnoreCase));
            if (!isOwner && !(preset.IsShared && IsAdminOrSuperadmin(caller)))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์แก้ไข Preset ของผู้ใช้อื่น" });
            }

            if (!string.IsNullOrWhiteSpace(request?.Name))
            {
                var n = request.Name.Trim();
                preset.Name = n.Length > 120 ? n.Substring(0, 120) : n;
            }
            if (request?.Description != null)
            {
                preset.Description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim();
            }
            if (IsAdminOrSuperadmin(caller) && request != null)
            {
                preset.IsShared = request.IsShared;
            }

            if (request != null)
            {
                string? configStr = !string.IsNullOrWhiteSpace(request.ConfigJson)
                    ? request.ConfigJson
                    : (request.Config.ValueKind != JsonValueKind.Undefined && request.Config.ValueKind != JsonValueKind.Null
                        ? request.Config.GetRawText()
                        : null);

                if (configStr != null)
                {
                    try
                    {
                        using var _ = JsonDocument.Parse(configStr);
                        preset.ConfigJson = configStr;
                    }
                    catch
                    {
                        return BadRequest(new { message = "รูปแบบ Config JSON ไม่ถูกต้อง" });
                    }
                }
            }

            preset.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            return Ok(new
            {
                preset.Id,
                preset.Name,
                preset.Description,
                preset.IsShared,
                preset.ConfigJson,
                preset.UpdatedAt,
                message = "อัปเดตชุดรายงานเรียบร้อยแล้ว"
            });
        }

        [HttpPost("presets/{id}/use")]
        public async Task<IActionResult> MarkPresetUsed(int id)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (IsApplicant(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึง Preset รายงาน" });
            }

            var preset = await _context.SavedReportPresets.FirstOrDefaultAsync(p => p.Id == id);
            if (preset == null)
            {
                return NotFound(new { message = "ไม่พบ Preset" });
            }

            bool isOwner = (caller.UserId.HasValue && preset.OwnerUserId == caller.UserId.Value)
                || (!string.IsNullOrWhiteSpace(caller.Username) && string.Equals(preset.OwnerUsername, caller.Username, StringComparison.OrdinalIgnoreCase));
            if (!preset.IsShared && !isOwner && !IsAdminOrSuperadmin(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ใช้งาน Preset นี้" });
            }

            preset.UseCount += 1;
            preset.LastUsedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            return Ok(new { id = preset.Id, useCount = preset.UseCount, lastUsedAt = preset.LastUsedAt });
        }

        [HttpDelete("presets/{id}")]
        public async Task<IActionResult> DeletePreset(int id)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!CanManagePersonalPresets(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ลบชุดรายงาน" });
            }

            var preset = await _context.SavedReportPresets.FirstOrDefaultAsync(p => p.Id == id);
            if (preset == null)
            {
                return NotFound(new { message = "ไม่พบ Preset ที่ต้องการลบ" });
            }

            bool isOwner = (caller.UserId.HasValue && preset.OwnerUserId == caller.UserId.Value)
                || (!string.IsNullOrWhiteSpace(caller.Username) && string.Equals(preset.OwnerUsername, caller.Username, StringComparison.OrdinalIgnoreCase));
            if (!isOwner && !(preset.IsShared && IsAdminOrSuperadmin(caller)))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ลบ Preset ของผู้ใช้อื่น" });
            }

            _context.SavedReportPresets.Remove(preset);
            await _context.SaveChangesAsync();

            return Ok(new { id, message = "ลบชุดรายงานเรียบร้อยแล้ว" });
        }
    }
}
