using backend.Common;
using backend.Data;
using backend.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend.Controllers
{
    [Route("api/announcements")]
    [ApiController]
    public class AnnouncementController : ControllerBase
    {
        private readonly AppDbContext _context;

        public AnnouncementController(AppDbContext context)
        {
            _context = context;
        }

        private static readonly HashSet<string> AllowedSeverities = new(StringComparer.OrdinalIgnoreCase)
        {
            "Info", "Warning", "Urgent"
        };

        private static readonly HashSet<string> AllowedAudiences = new(StringComparer.OrdinalIgnoreCase)
        {
            "public", "applicant", "branch_manager"
        };

        private static bool IsAdminOrSuperadmin(CallerContextInfo caller)
        {
            var r = caller.Role?.Trim().ToLowerInvariant();
            return (r == "superadmin" || r == "admin")
                && !RoleHierarchy.IsViewerOnlyRole(caller.Role)
                && !caller.IsBranchScoped;
        }

        private static string NormalizeSeverity(string? severity)
        {
            var s = (severity ?? "Info").Trim();
            if (s.Equals("urgent", StringComparison.OrdinalIgnoreCase)) return "Urgent";
            if (s.Equals("warning", StringComparison.OrdinalIgnoreCase)) return "Warning";
            return "Info";
        }

        private static int SeverityRank(string? severity)
        {
            return NormalizeSeverity(severity) switch
            {
                "Urgent" => 0,
                "Warning" => 1,
                _ => 2
            };
        }

        private static string NormalizeTargetAudience(string? raw, List<string>? list)
        {
            var tokens = new List<string>();
            if (list != null && list.Count > 0)
            {
                tokens.AddRange(list);
            }
            else if (!string.IsNullOrWhiteSpace(raw))
            {
                tokens.AddRange(raw.Split(',', StringSplitOptions.RemoveEmptyEntries));
            }

            var cleaned = new List<string>();
            foreach (var t in tokens)
            {
                var norm = t.Trim().ToLowerInvariant();
                if (norm == "all")
                {
                    return "public,applicant,branch_manager";
                }
                if (AllowedAudiences.Contains(norm) && !cleaned.Contains(norm))
                {
                    cleaned.Add(norm);
                }
            }

            return cleaned.Count > 0 ? string.Join(",", cleaned) : "public,applicant,branch_manager";
        }

        private static List<string> ParseAudiences(string? targetAudience)
        {
            if (string.IsNullOrWhiteSpace(targetAudience))
                return new List<string> { "public", "applicant", "branch_manager" };

            if (targetAudience.Trim().Equals("all", StringComparison.OrdinalIgnoreCase))
                return new List<string> { "public", "applicant", "branch_manager" };

            var list = targetAudience
                .Split(',', StringSplitOptions.RemoveEmptyEntries)
                .Select(x => x.Trim().ToLowerInvariant())
                .Where(x => AllowedAudiences.Contains(x))
                .Distinct()
                .ToList();

            return list.Count > 0 ? list : new List<string> { "public", "applicant", "branch_manager" };
        }

        private static DateTime? ToUtcOrNull(DateTime? dt)
        {
            if (!dt.HasValue) return null;
            return dt.Value.Kind switch
            {
                DateTimeKind.Utc => dt.Value,
                DateTimeKind.Local => dt.Value.ToUniversalTime(),
                _ => DateTime.SpecifyKind(dt.Value, DateTimeKind.Utc)
            };
        }

        private static string? ValidateLinkUrl(string? url, out string? error)
        {
            error = null;
            if (string.IsNullOrWhiteSpace(url)) return null;
            var trimmed = url.Trim();
            if (trimmed.StartsWith("/", StringComparison.Ordinal))
            {
                if (trimmed.StartsWith("//", StringComparison.Ordinal))
                {
                    error = "ลิงก์ภายในต้องขึ้นต้นด้วย '/' เพียงตัวเดียว";
                    return null;
                }
                return trimmed;
            }
            if (Uri.TryCreate(trimmed, UriKind.Absolute, out var uri)
                && (uri.Scheme.Equals(Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase)
                    || uri.Scheme.Equals(Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)))
            {
                return trimmed;
            }
            error = "ลิงก์แนบต้องขึ้นต้นด้วย http://, https:// หรือ / เท่านั้น";
            return null;
        }

        private static string ComputeRuntimeStatus(SystemAnnouncement a, DateTime nowUtc)
        {
            if (!a.IsActive) return "Inactive";
            var startUtc = ToUtcOrNull(a.StartAt);
            var endUtc = ToUtcOrNull(a.EndAt);
            if (startUtc.HasValue && startUtc.Value > nowUtc) return "Scheduled";
            if (endUtc.HasValue && endUtc.Value < nowUtc) return "Expired";
            return "Active";
        }

        private static object ToDto(SystemAnnouncement a, DateTime nowUtc)
        {
            return new
            {
                a.Id,
                a.Title,
                a.Message,
                severity = NormalizeSeverity(a.Severity),
                targetAudience = a.TargetAudience,
                audiences = ParseAudiences(a.TargetAudience),
                a.LinkUrl,
                a.LinkLabel,
                startAt = ToUtcOrNull(a.StartAt),
                endAt = ToUtcOrNull(a.EndAt),
                a.IsActive,
                a.IsDismissible,
                a.DisplayOrder,
                a.CreatedBy,
                createdAt = ToUtcOrNull(a.CreatedAt),
                updatedAt = ToUtcOrNull(a.UpdatedAt),
                runtimeStatus = ComputeRuntimeStatus(a, nowUtc)
            };
        }

        // =====================================================================
        // Public Active Banner Endpoint
        // =====================================================================

        [AllowAnonymous]
        [HttpGet("active")]
        public async Task<IActionResult> GetActiveAnnouncements([FromQuery] string? audience = null)
        {
            var nowUtc = DateTime.UtcNow;
            var reqAud = (audience ?? "").Trim().ToLowerInvariant();

            var candidates = await _context.SystemAnnouncements
                .AsNoTracking()
                .Where(a => a.IsActive)
                .ToListAsync();

            var filtered = candidates
                .Where(a =>
                {
                    var startUtc = ToUtcOrNull(a.StartAt);
                    var endUtc = ToUtcOrNull(a.EndAt);
                    if (startUtc.HasValue && startUtc.Value > nowUtc) return false;
                    if (endUtc.HasValue && endUtc.Value < nowUtc) return false;

                    if (string.IsNullOrEmpty(reqAud) || reqAud == "all") return true;
                    var targets = ParseAudiences(a.TargetAudience);
                    return targets.Contains(reqAud);
                })
                .OrderBy(a => SeverityRank(a.Severity))
                .ThenBy(a => a.DisplayOrder)
                .ThenByDescending(a => ToUtcOrNull(a.UpdatedAt) ?? DateTime.MinValue)
                .Select(a => ToDto(a, nowUtc))
                .ToList();

            return Ok(filtered);
        }

        // =====================================================================
        // Admin Management Endpoints
        // =====================================================================

        [Authorize]
        [HttpGet]
        public async Task<IActionResult> GetAllAnnouncements()
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (string.Equals(caller.Role?.Trim(), "applicant", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงการจัดการประกาศ" });
            }

            var nowUtc = DateTime.UtcNow;
            var all = await _context.SystemAnnouncements
                .AsNoTracking()
                .ToListAsync();

            var sorted = all
                .OrderBy(a => a.IsActive ? 0 : 1)
                .ThenBy(a => SeverityRank(a.Severity))
                .ThenBy(a => a.DisplayOrder)
                .ThenByDescending(a => ToUtcOrNull(a.UpdatedAt) ?? DateTime.MinValue)
                .Select(a => ToDto(a, nowUtc))
                .ToList();

            return Ok(new
            {
                canEdit = IsAdminOrSuperadmin(caller),
                items = sorted
            });
        }

        public class UpsertAnnouncementRequest
        {
            public string Title { get; set; } = "";
            public string Message { get; set; } = "";
            public string Severity { get; set; } = "Info";
            public string? TargetAudience { get; set; }
            public List<string>? Audiences { get; set; }
            public string? LinkUrl { get; set; }
            public string? LinkLabel { get; set; }
            public DateTime? StartAt { get; set; }
            public DateTime? EndAt { get; set; }
            public bool IsActive { get; set; } = true;
            public bool IsDismissible { get; set; } = true;
            public int DisplayOrder { get; set; } = 0;
        }

        [Authorize]
        [HttpPost]
        public async Task<IActionResult> CreateAnnouncement([FromBody] UpsertAnnouncementRequest request)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!IsAdminOrSuperadmin(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์สร้างประกาศ (เฉพาะผู้ดูแลระบบ Admin / Superadmin)" });
            }

            if (string.IsNullOrWhiteSpace(request?.Title))
                return BadRequest(new { message = "กรุณาระบุหัวข้อประกาศ" });

            if (string.IsNullOrWhiteSpace(request?.Message))
                return BadRequest(new { message = "กรุณาระบุข้อความประกาศ" });

            if (!string.IsNullOrWhiteSpace(request.Severity) && !AllowedSeverities.Contains(request.Severity.Trim()))
                return BadRequest(new { message = "ระดับความสำคัญต้องเป็น Info, Warning หรือ Urgent เท่านั้น" });

            var cleanLink = ValidateLinkUrl(request.LinkUrl, out var linkErr);
            if (linkErr != null)
                return BadRequest(new { message = linkErr });

            var startUtc = ToUtcOrNull(request.StartAt);
            var endUtc = ToUtcOrNull(request.EndAt);
            if (startUtc.HasValue && endUtc.HasValue && endUtc.Value < startUtc.Value)
                return BadRequest(new { message = "วัน-เวลาสิ้นสุดต้องไม่น้อยกว่าวัน-เวลาเริ่มแสดงผล" });

            var nowUtc = DateTime.UtcNow;
            var actor = caller.Username ?? User.Identity?.Name ?? caller.Role ?? "admin";
            var title = request.Title.Trim();
            if (title.Length > 200) title = title.Substring(0, 200);
            var msg = request.Message.Trim();
            if (msg.Length > 1500) msg = msg.Substring(0, 1500);

            var entity = new SystemAnnouncement
            {
                Title = title,
                Message = msg,
                Severity = NormalizeSeverity(request.Severity),
                TargetAudience = NormalizeTargetAudience(request.TargetAudience, request.Audiences),
                LinkUrl = cleanLink,
                LinkLabel = string.IsNullOrWhiteSpace(request.LinkLabel) ? null : request.LinkLabel.Trim(),
                StartAt = startUtc,
                EndAt = endUtc,
                IsActive = request.IsActive,
                IsDismissible = request.IsDismissible,
                DisplayOrder = request.DisplayOrder,
                CreatedBy = actor,
                CreatedAt = nowUtc,
                UpdatedAt = nowUtc
            };

            _context.SystemAnnouncements.Add(entity);
            await _context.SaveChangesAsync();

            return Ok(ToDto(entity, DateTime.UtcNow));
        }

        [Authorize]
        [HttpPut("{id}")]
        public async Task<IActionResult> UpdateAnnouncement(int id, [FromBody] UpsertAnnouncementRequest request)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!IsAdminOrSuperadmin(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์แก้ไขประกาศ" });
            }

            var entity = await _context.SystemAnnouncements.FirstOrDefaultAsync(a => a.Id == id);
            if (entity == null)
                return NotFound(new { message = "ไม่พบประกาศที่ต้องการแก้ไข" });

            if (string.IsNullOrWhiteSpace(request?.Title))
                return BadRequest(new { message = "กรุณาระบุหัวข้อประกาศ" });

            if (string.IsNullOrWhiteSpace(request?.Message))
                return BadRequest(new { message = "กรุณาระบุข้อความประกาศ" });

            if (!string.IsNullOrWhiteSpace(request.Severity) && !AllowedSeverities.Contains(request.Severity.Trim()))
                return BadRequest(new { message = "ระดับความสำคัญต้องเป็น Info, Warning หรือ Urgent เท่านั้น" });

            var cleanLink = ValidateLinkUrl(request.LinkUrl, out var linkErr);
            if (linkErr != null)
                return BadRequest(new { message = linkErr });

            var startUtc = ToUtcOrNull(request.StartAt);
            var endUtc = ToUtcOrNull(request.EndAt);
            if (startUtc.HasValue && endUtc.HasValue && endUtc.Value < startUtc.Value)
                return BadRequest(new { message = "วัน-เวลาสิ้นสุดต้องไม่น้อยกว่าวัน-เวลาเริ่มแสดงผล" });

            var title = request.Title.Trim();
            if (title.Length > 200) title = title.Substring(0, 200);
            var msg = request.Message.Trim();
            if (msg.Length > 1500) msg = msg.Substring(0, 1500);

            entity.Title = title;
            entity.Message = msg;
            entity.Severity = NormalizeSeverity(request.Severity);
            entity.TargetAudience = NormalizeTargetAudience(request.TargetAudience, request.Audiences);
            entity.LinkUrl = cleanLink;
            entity.LinkLabel = string.IsNullOrWhiteSpace(request.LinkLabel) ? null : request.LinkLabel.Trim();
            entity.StartAt = startUtc;
            entity.EndAt = endUtc;
            entity.IsActive = request.IsActive;
            entity.IsDismissible = request.IsDismissible;
            entity.DisplayOrder = request.DisplayOrder;
            entity.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();
            return Ok(ToDto(entity, DateTime.UtcNow));
        }

        [Authorize]
        [HttpPatch("{id}/toggle")]
        [HttpPost("{id}/toggle")]
        public async Task<IActionResult> ToggleAnnouncement(int id)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!IsAdminOrSuperadmin(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เปลี่ยนสถานะประกาศ" });
            }

            var entity = await _context.SystemAnnouncements.FirstOrDefaultAsync(a => a.Id == id);
            if (entity == null)
                return NotFound(new { message = "ไม่พบประกาศ" });

            entity.IsActive = !entity.IsActive;
            entity.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            return Ok(ToDto(entity, DateTime.UtcNow));
        }

        [Authorize]
        [HttpDelete("{id}")]
        public async Task<IActionResult> DeleteAnnouncement(int id)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!IsAdminOrSuperadmin(caller))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ลบประกาศ" });
            }

            var entity = await _context.SystemAnnouncements.FirstOrDefaultAsync(a => a.Id == id);
            if (entity == null)
                return NotFound(new { message = "ไม่พบประกาศที่ต้องการลบ" });

            _context.SystemAnnouncements.Remove(entity);
            await _context.SaveChangesAsync();
            return Ok(new { id, message = "ลบประกาศเรียบร้อยแล้ว" });
        }
    }
}
