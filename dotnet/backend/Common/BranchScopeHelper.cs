using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using backend.Data;
using backend.Models;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

namespace backend.Common
{
    public class CallerContextInfo
    {
        public int? UserId { get; set; }
        public string? Role { get; set; }
        public string? Username { get; set; }
        public string? NationId { get; set; }
        public string? Email { get; set; }
        public bool IsBranchScoped { get; set; }
        public HashSet<int> AllowedBranchIds { get; set; } = new();
    }

    public static class BranchScopeHelper
    {
        public static List<int> ParseBranchIds(string? csv)
        {
            if (string.IsNullOrWhiteSpace(csv)) return new List<int>();
            return csv.Split(',', StringSplitOptions.RemoveEmptyEntries)
                .Select(s => s.Trim())
                .Where(s => int.TryParse(s, out _))
                .Select(int.Parse)
                .Distinct()
                .OrderBy(id => id)
                .ToList();
        }

        public static string? SerializeBranchIds(IEnumerable<int>? ids)
        {
            if (ids == null) return null;
            var clean = ids.Where(id => id > 0).Distinct().OrderBy(id => id).ToList();
            return clean.Count == 0 ? null : string.Join(",", clean);
        }

        public static string NormalizeBranchName(string? name)
        {
            if (string.IsNullOrWhiteSpace(name)) return "";
            var s = name.Trim().ToLowerInvariant().Replace(" ", "");
            if (s.StartsWith("สาขา")) s = s.Substring("สาขา".Length);
            return s;
        }

        /// <summary>
        /// ดึงข้อมูลผู้เรียก API พร้อมสิทธิ์สาขา (AllowedBranchIds) จากฐานข้อมูลแบบ Real-time
        /// </summary>
        public static CallerContextInfo GetCallerContext(HttpContext? httpContext, AppDbContext context)
        {
            var info = new CallerContextInfo();
            if (httpContext == null) return info;

            try
            {
                IEnumerable<Claim>? claims = null;
                var authHeader = httpContext.Request.Headers["Authorization"].FirstOrDefault();
                if (!string.IsNullOrWhiteSpace(authHeader) && authHeader.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
                {
                    var tokenStr = authHeader.Substring("Bearer ".Length).Trim();
                    var handler = new JwtSecurityTokenHandler();
                    if (handler.CanReadToken(tokenStr))
                    {
                        claims = handler.ReadJwtToken(tokenStr).Claims;
                    }
                }
                else if (httpContext.User?.Identity?.IsAuthenticated == true)
                {
                    claims = httpContext.User.Claims;
                }

                if (claims == null) return info;

                var claimList = claims.ToList();
                var userIdStr = claimList.FirstOrDefault(c => c.Type == ClaimTypes.NameIdentifier || c.Type == "nameid" || c.Type == "sub")?.Value;
                var role = claimList.FirstOrDefault(c => c.Type == ClaimTypes.Role || c.Type == "role")?.Value;
                var username = claimList.FirstOrDefault(c => c.Type == ClaimTypes.Name || c.Type == "unique_name" || c.Type == "name")?.Value;
                var nationId = claimList.FirstOrDefault(c => c.Type == "NationId" || c.Type == "nationId")?.Value;
                var email = claimList.FirstOrDefault(c => c.Type == ClaimTypes.Email || c.Type == "email")?.Value;
                var claimBranches = claimList.FirstOrDefault(c => c.Type == "AllowedBranchIds")?.Value;

                Models.User? dbUser = null;
                if (int.TryParse(userIdStr, out var uid) && uid > 0 && uid != 999)
                {
                    dbUser = context.Users.AsNoTracking().FirstOrDefault(u => u.Id == uid);
                }
                if (dbUser == null && !string.IsNullOrWhiteSpace(username))
                {
                    dbUser = context.Users.AsNoTracking().FirstOrDefault(u => u.Username == username);
                }

                if (dbUser != null)
                {
                    info.UserId = dbUser.Id;
                    info.Role = dbUser.Role ?? role;
                    info.Username = dbUser.Username ?? username;
                    info.NationId = dbUser.NationId ?? nationId;
                    info.Email = dbUser.Email ?? email;
                    info.AllowedBranchIds = ParseBranchIds(dbUser.AllowedBranchIds).ToHashSet();
                }
                else
                {
                    if (int.TryParse(userIdStr, out var fallbackUid)) info.UserId = fallbackUid;
                    info.Role = role;
                    info.Username = username;
                    info.NationId = nationId;
                    info.Email = email;
                    info.AllowedBranchIds = ParseBranchIds(claimBranches).ToHashSet();
                }

                var roleLower = info.Role?.Trim().ToLower();
                bool isUnrestrictedSuperadmin = roleLower == "superadmin";
                // Enforce branch scope strictly for branch.manager (fail-closed even if empty),
                // or for any non-Superadmin, non-applicant role that has AllowedBranchIds explicitly assigned.
                info.IsBranchScoped = RoleHierarchy.IsBranchScopedRole(info.Role)
                    || (!isUnrestrictedSuperadmin && roleLower != "applicant" && info.AllowedBranchIds.Count > 0);
            }
            catch
            {
                // Ignore malformed tokens
            }

            return info;
        }

        /// <summary>
        /// คืนชุด NationId ของผู้สมัคร/ผู้อบรมทั้งหมดที่สังกัดอยู่ในสาขาที่กำหนด (รองรับทั้ง BranchId และ fallback BrokerBranch)
        /// </summary>
        public static async Task<HashSet<string>> GetAllowedNationIdsAsync(AppDbContext context, HashSet<int> allowedBranchIds)
        {
            var result = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (allowedBranchIds == null || allowedBranchIds.Count == 0)
            {
                return result; // Fail-closed: no branches assigned => no access
            }

            var allowedBranchNames = (await context.AgentBranches
                .AsNoTracking()
                .Where(b => allowedBranchIds.Contains(b.Id))
                .Select(b => b.Name)
                .ToListAsync())
                .Select(NormalizeBranchName)
                .Where(n => !string.IsNullOrEmpty(n))
                .ToHashSet();

            var affiliations = await context.PersonAffiliations
                .AsNoTracking()
                .Select(a => new { a.NationId, a.BranchId, a.BrokerBranch })
                .ToListAsync();

            foreach (var a in affiliations)
            {
                if (string.IsNullOrWhiteSpace(a.NationId)) continue;
                if (a.BranchId.HasValue && allowedBranchIds.Contains(a.BranchId.Value))
                {
                    result.Add(a.NationId.Trim());
                }
                else if (!a.BranchId.HasValue && !string.IsNullOrWhiteSpace(a.BrokerBranch))
                {
                    var norm = NormalizeBranchName(a.BrokerBranch);
                    if (allowedBranchNames.Contains(norm))
                    {
                        result.Add(a.NationId.Trim());
                    }
                }
            }

            return result;
        }

        /// <summary>
        /// ตรวจสอบว่า NationId รายนี้สังกัดอยู่ในสาขาที่อนุญาตหรือไม่
        /// </summary>
        public static async Task<bool> IsPersonInAllowedBranchesAsync(AppDbContext context, string? nationId, HashSet<int> allowedBranchIds)
        {
            if (string.IsNullOrWhiteSpace(nationId) || allowedBranchIds == null || allowedBranchIds.Count == 0)
            {
                return false;
            }

            var cleanId = nationId.Replace("-", "").Trim();
            var affs = await context.PersonAffiliations
                .AsNoTracking()
                .Where(a => a.NationId == cleanId || a.NationId == nationId)
                .Select(a => new { a.BranchId, a.BrokerBranch })
                .ToListAsync();

            if (affs.Count == 0) return false;

            if (affs.Any(a => a.BranchId.HasValue && allowedBranchIds.Contains(a.BranchId.Value)))
            {
                return true;
            }

            var fallbackNames = affs
                .Where(a => !a.BranchId.HasValue && !string.IsNullOrWhiteSpace(a.BrokerBranch))
                .Select(a => NormalizeBranchName(a.BrokerBranch))
                .Where(n => !string.IsNullOrEmpty(n))
                .ToList();

            if (fallbackNames.Count == 0) return false;

            var allowedBranchNames = (await context.AgentBranches
                .AsNoTracking()
                .Where(b => allowedBranchIds.Contains(b.Id))
                .Select(b => b.Name)
                .ToListAsync())
                .Select(NormalizeBranchName)
                .Where(n => !string.IsNullOrEmpty(n))
                .ToHashSet();

            return fallbackNames.Any(n => allowedBranchNames.Contains(n));
        }

        public static async Task<List<object>> GetBranchDetailsAsync(AppDbContext context, IEnumerable<int> branchIds)
        {
            var idList = branchIds?.Distinct().ToList() ?? new List<int>();
            if (idList.Count == 0) return new List<object>();

            var data = await context.AgentBranches
                .AsNoTracking()
                .Where(b => idList.Contains(b.Id))
                .Join(context.AgentRegions.AsNoTracking(),
                    b => b.RegionId,
                    r => r.Id,
                    (b, r) => new
                    {
                        branchId = b.Id,
                        branchName = b.Name,
                        regionId = r.Id,
                        regionName = r.Name
                    })
                .OrderBy(x => x.regionId)
                .ThenBy(x => x.branchName)
                .ToListAsync();

            return data.Cast<object>().ToList();
        }

        private static readonly HashSet<string> DefaultBranchManagerViewMenus = new(StringComparer.OrdinalIgnoreCase)
        {
            "dashboard", "trainees", "reports", "branch_radar", "attendance",
            "document_queue", "oic_batch", "training_import", "profile", "audit_logs", "data_tools"
        };

        private static readonly HashSet<string> DefaultBranchManagerEditMenus = new(StringComparer.OrdinalIgnoreCase)
        {
            "attendance", "profile"
        };

        private static readonly HashSet<string> DefaultViewerViewMenus = new(StringComparer.OrdinalIgnoreCase)
        {
            "dashboard", "trainees", "reports", "branch_radar", "attendance",
            "document_queue", "oic_batch", "training_import", "profile", "audit_logs"
        };

        /// <summary>
        /// ตรวจสอบสิทธิ์เข้าดู/แก้ไขเมนูแบบ Real-time จาก admin_role_permissions (พร้อม fallback สำหรับ unit test)
        /// </summary>
        public static Task<bool> HasMenuPermissionAsync(AppDbContext context, CallerContextInfo caller, string menuKey, bool requireEdit = false)
            => HasAnyMenuPermissionAsync(context, caller, new[] { menuKey }, requireEdit);

        /// <summary>
        /// ตรวจสอบว่า Caller มีสิทธิ์เข้าดูหรือแก้ไขอย่างน้อย 1 เมนูในรายการที่ระบุหรือไม่
        /// </summary>
        public static async Task<bool> HasAnyMenuPermissionAsync(AppDbContext context, CallerContextInfo caller, IEnumerable<string> menuKeys, bool requireEdit = false)
        {
            if (caller == null || string.IsNullOrWhiteSpace(caller.Role)) return false;

            var keys = (menuKeys ?? Array.Empty<string>())
                .Where(k => !string.IsNullOrWhiteSpace(k))
                .Select(k => k.Trim().ToLowerInvariant())
                .Distinct()
                .ToList();
            if (keys.Count == 0) return false;

            if (string.Equals(caller.Role.Trim(), "Superadmin", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }

            var roleLower = caller.Role.Trim().ToLowerInvariant();
            var dbRole = await context.Roles
                .AsNoTracking()
                .FirstOrDefaultAsync(r => r.RoleCode.ToLower() == roleLower);

            if (dbRole != null)
            {
                var perms = await context.RolePermissions
                    .AsNoTracking()
                    .Where(p => p.RoleId == dbRole.Id && keys.Contains(p.MenuKey.ToLower()))
                    .ToListAsync();
                return perms.Any(p => requireEdit ? p.CanEdit : (p.CanView || p.CanEdit));
            }

            // Fallback when role table is not seeded (e.g., isolated unit tests)
            if (roleLower == "admin") return true;
            if (roleLower == "branch.manager")
            {
                return requireEdit
                    ? keys.Any(k => DefaultBranchManagerEditMenus.Contains(k))
                    : keys.Any(k => DefaultBranchManagerViewMenus.Contains(k));
            }
            if (roleLower == "viewer")
            {
                return !requireEdit && keys.Any(k => DefaultViewerViewMenus.Contains(k));
            }
            return false;
        }

        /// <summary>
        /// ตรวจสอบว่า Target User อยู่ภายใต้สาขาที่ Caller มีสิทธิ์หรือไม่
        /// </summary>
        public static async Task<bool> IsUserInAllowedBranchesAsync(AppDbContext context, User targetUser, HashSet<int> allowedBranchIds, int? callerUserId = null)
        {
            if (targetUser == null) return false;
            if (callerUserId.HasValue && targetUser.Id == callerUserId.Value) return true;
            if (allowedBranchIds == null || allowedBranchIds.Count == 0) return false;

            var targetBranches = ParseBranchIds(targetUser.AllowedBranchIds);
            if (targetBranches.Count > 0)
            {
                return targetBranches.All(b => allowedBranchIds.Contains(b));
            }

            if (!string.IsNullOrWhiteSpace(targetUser.NationId))
            {
                return await IsPersonInAllowedBranchesAsync(context, targetUser.NationId, allowedBranchIds);
            }

            return false;
        }
    }
}
