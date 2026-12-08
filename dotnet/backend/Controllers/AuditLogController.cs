using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using backend.Common;
using backend.Data;
using backend.Repositories;
using Microsoft.AspNetCore.Authorization;

namespace backend.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    // [Authorize] // Uncomment when JWT is fully integrated
    public class AuditLogController : ControllerBase
    {
        private readonly IRegisterHistoryRepository _repository;

        public AuditLogController(IRegisterHistoryRepository repository)
        {
            _repository = repository;
        }

        private static async Task<HashSet<int>> GetAllowedRegisterIdsAsync(AppDbContext context, HashSet<int> allowedBranchIds)
        {
            var allowedNationIds = await BranchScopeHelper.GetAllowedNationIdsAsync(context, allowedBranchIds);
            if (allowedNationIds.Count == 0) return new HashSet<int>();

            var regIds1 = await context.Registers
                .AsNoTracking()
                .Where(r => r.NationalId != null && allowedNationIds.Contains(r.NationalId))
                .Select(r => r.Id)
                .ToListAsync();
            var regIds2 = await context.PersonRegistrations
                .AsNoTracking()
                .Where(r => r.NationId != null && allowedNationIds.Contains(r.NationId))
                .Select(r => r.Id)
                .ToListAsync();

            var result = regIds1.ToHashSet();
            foreach (var id in regIds2) result.Add(id);
            return result;
        }

        [HttpGet]
        public async Task<IActionResult> GetAll([FromServices] AppDbContext context)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, context);
            if (!await BranchScopeHelper.HasAnyMenuPermissionAsync(context, caller, new[] { "audit_logs", "trainees" }, requireEdit: false))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ดูประวัติการแก้ไขข้อมูล (Audit Logs)" });
            }

            var logs = await _repository.GetAllAsync();
            if (caller.IsBranchScoped)
            {
                var allowedRegIds = await GetAllowedRegisterIdsAsync(context, caller.AllowedBranchIds);
                logs = logs.Where(l => allowedRegIds.Contains(l.RegisterId));
            }
            return Ok(logs);
        }

        [HttpGet("register/{registerId}")]
        public async Task<IActionResult> GetByRegisterId(int registerId, [FromServices] AppDbContext context)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, context);
            if (!await BranchScopeHelper.HasAnyMenuPermissionAsync(context, caller, new[] { "audit_logs", "trainees" }, requireEdit: false))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ดูประวัติการแก้ไขข้อมูล (Audit Logs)" });
            }

            if (caller.IsBranchScoped)
            {
                var allowedRegIds = await GetAllowedRegisterIdsAsync(context, caller.AllowedBranchIds);
                if (!allowedRegIds.Contains(registerId))
                {
                    return StatusCode(403, new { message = "ไม่มีสิทธิ์ดูประวัติการแก้ไขของผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
                }
            }

            var logs = await _repository.GetByRegisterIdAsync(registerId);
            return Ok(logs);
        }
    }
}
