using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using backend.Data;
using backend.Models;

namespace backend.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class AgentMasterController : ControllerBase
    {
        private readonly AppDbContext _context;

        public AgentMasterController(AppDbContext context)
        {
            _context = context;
        }

        private async Task<bool> CanEditMasterDataAsync()
        {
            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (caller.IsBranchScoped) return false;
            return await backend.Common.BranchScopeHelper.HasMenuPermissionAsync(_context, caller, "master_data", requireEdit: true);
        }

        // --- REGIONS ---
        [HttpGet("regions")]
        public async Task<IActionResult> GetRegions([FromQuery] bool all = false)
        {
            var query = _context.AgentRegions.AsQueryable();
            if (!all)
            {
                var now = DateTime.Now;
                query = query.Where(r => r.IsActiveFrontend && (r.StartActiveDatetime == null || now >= r.StartActiveDatetime) && (r.EndActiveDatetime == null || now <= r.EndActiveDatetime));
            }
            var data = await query.OrderBy(r => r.Name).ToListAsync();
            return Ok(data);
        }

        [HttpPost("regions")]
        public async Task<IActionResult> CreateRegion([FromBody] MstAgentRegion region)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เพิ่มข้อมูลภาค (Master Data)" });
            _context.AgentRegions.Add(region);
            await _context.SaveChangesAsync();
            return Ok(region);
        }

        [HttpPut("regions/{id}")]
        public async Task<IActionResult> UpdateRegion(int id, [FromBody] MstAgentRegion region)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์แก้ไขข้อมูลภาค (Master Data)" });
            var existing = await _context.AgentRegions.FindAsync(id);
            if (existing == null) return NotFound();
            
            existing.Name = region.Name;
            existing.IsActiveBackend = region.IsActiveBackend;
            existing.IsActiveFrontend = region.IsActiveFrontend;
            existing.StartActiveDatetime = region.StartActiveDatetime;
            existing.EndActiveDatetime = region.EndActiveDatetime;
            
            await _context.SaveChangesAsync();
            return Ok(existing);
        }

        [HttpDelete("regions/{id}")]
        public async Task<IActionResult> DeleteRegion(int id)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ลบข้อมูลภาค (Master Data)" });
            var existing = await _context.AgentRegions.FindAsync(id);
            if (existing == null) return NotFound();

            // Check if used in branches
            if (await _context.AgentBranches.AnyAsync(b => b.RegionId == id))
            {
                return BadRequest("Cannot delete region because it is being used by branches.");
            }

            _context.AgentRegions.Remove(existing);
            await _context.SaveChangesAsync();
            return Ok(new { message = "Deleted successfully" });
        }

        // --- BRANCHES ---
        [HttpGet("branches")]
        public async Task<IActionResult> GetBranches([FromQuery] bool all = false)
        {
            var query = _context.AgentBranches.AsQueryable();
            if (!all)
            {
                var now = DateTime.Now;
                query = query.Where(b => b.IsActiveFrontend && (b.StartActiveDatetime == null || now >= b.StartActiveDatetime) && (b.EndActiveDatetime == null || now <= b.EndActiveDatetime));
            }
            var data = await query.OrderBy(b => b.Name).ToListAsync();
            return Ok(data);
        }

        [HttpPost("branches")]
        public async Task<IActionResult> CreateBranch([FromBody] MstAgentBranch branch)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เพิ่มข้อมูลสาขา (Master Data)" });
            _context.AgentBranches.Add(branch);
            await _context.SaveChangesAsync();
            return Ok(branch);
        }

        [HttpPut("branches/{id}")]
        public async Task<IActionResult> UpdateBranch(int id, [FromBody] MstAgentBranch branch)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์แก้ไขข้อมูลสาขา (Master Data)" });
            var existing = await _context.AgentBranches.FindAsync(id);
            if (existing == null) return NotFound();
            
            existing.Name = branch.Name;
            existing.RegionId = branch.RegionId;
            existing.BranchCode = branch.BranchCode;
            existing.DepartmentName = branch.DepartmentName;
            existing.WorkGroup = branch.WorkGroup;
            existing.HouseNo = branch.HouseNo;
            existing.BuildingName = branch.BuildingName;
            existing.Soi = branch.Soi;
            existing.Road = branch.Road;
            existing.Village = branch.Village;
            existing.SubDistrict = branch.SubDistrict;
            existing.District = branch.District;
            existing.Province = branch.Province;
            existing.Postcode = branch.Postcode;
            existing.Phone = branch.Phone;
            existing.Fax = branch.Fax;
            existing.IsActiveBackend = branch.IsActiveBackend;
            existing.IsActiveFrontend = branch.IsActiveFrontend;
            existing.StartActiveDatetime = branch.StartActiveDatetime;
            existing.EndActiveDatetime = branch.EndActiveDatetime;
            
            await _context.SaveChangesAsync();
            return Ok(existing);
        }

        [HttpDelete("branches/{id}")]
        public async Task<IActionResult> DeleteBranch(int id)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ลบข้อมูลสาขา (Master Data)" });
            var existing = await _context.AgentBranches.FindAsync(id);
            if (existing == null) return NotFound();

            _context.AgentBranches.Remove(existing);
            await _context.SaveChangesAsync();
            return Ok(new { message = "Deleted successfully" });
        }
    }
}
