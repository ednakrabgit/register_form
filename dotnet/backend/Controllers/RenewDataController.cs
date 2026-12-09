using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using backend.Data;
using backend.Models;

namespace backend.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class RenewDataController : ControllerBase
    {
        private readonly AppDbContext _context;

        public RenewDataController(AppDbContext context)
        {
            _context = context;
        }

        // --- Renew Dates ---
        [HttpGet("dates")]
        public async Task<IActionResult> GetRenewDates([FromQuery] bool all = false)
        {
            var query = _context.RenewDates.AsQueryable();
            var today = backend.Services.RegistrationCutoffHelper.GetBangkokToday();
            var advanceDays = await backend.Services.RegistrationCutoffHelper.GetAdvanceDaysAsync(_context);
            var cutoffDate = backend.Services.RegistrationCutoffHelper.GetCutoffDate(advanceDays, today);

            if (!all)
            {
                var now = DateTime.Now;
                query = query.Where(d => d.IsActiveFrontend 
                    && (d.StartActiveDatetime == null || now >= d.StartActiveDatetime) 
                    && (d.EndActiveDatetime == null || now <= d.EndActiveDatetime) 
                    && d.Status == "active"
                    && d.CourseDate >= cutoffDate);
            }
            var datesList = await query.OrderBy(d => d.DisplayOrder).ToListAsync();
            var dateSeatMap = await backend.Services.SeatAllocationHelper.GetRenewDateSeatStatsAsync(_context);
            return Ok(datesList.Select(d =>
            {
                var st = dateSeatMap.GetValueOrDefault(d.Id) ?? new backend.Services.SeatStatsDto();
                var closeDate = backend.Services.RegistrationCutoffHelper.GetRegistrationCloseDate(d.CourseDate, advanceDays);
                bool isRegClosed = backend.Services.RegistrationCutoffHelper.IsRoundClosed(d.CourseDate, advanceDays, today);
                return new
                {
                    d.Id,
                    d.CourseDateDisplay,
                    d.CourseDate,
                    d.Status,
                    d.IsActiveBackend,
                    d.IsActiveFrontend,
                    d.StartActiveDatetime,
                    d.EndActiveDatetime,
                    d.DisplayOrder,
                    AdvanceDays = advanceDays,
                    RegistrationCloseDate = closeDate,
                    IsRegistrationClosed = isRegClosed,
                    MaxSeats = d.MaxSeats,
                    WaitlistEnabled = d.WaitlistEnabled,
                    EnrolledCount = st.EnrolledCount,
                    WaitlistCount = st.WaitlistCount,
                    RemainingSeats = st.RemainingSeats,
                    IsFull = st.IsFull,
                    SeatStatusLabel = st.SeatStatusLabel
                };
            }));
        }

        private async Task<bool> CanEditMasterDataAsync()
        {
            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (caller.IsBranchScoped) return false;
            return await backend.Common.BranchScopeHelper.HasMenuPermissionAsync(_context, caller, "master_data", requireEdit: true);
        }

        [HttpPost("dates")]
        public async Task<IActionResult> CreateRenewDate([FromBody] MstRenewDate dto)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เพิ่มรอบวันอบรม (Master Data)" });
            if (dto.MaxSeats < 0) dto.MaxSeats = 0;

            if (dto.CourseDate != default && (!dto.StartActiveDatetime.HasValue || !dto.EndActiveDatetime.HasValue))
            {
                var advanceDays = await backend.Services.RegistrationCutoffHelper.GetAdvanceDaysAsync(_context);
                var today = backend.Services.RegistrationCutoffHelper.GetBangkokToday();
                var (defaultStart, defaultEnd) = backend.Services.RegistrationCutoffHelper.GetDefaultActiveWindow(dto.CourseDate, advanceDays, today);
                dto.StartActiveDatetime ??= defaultStart;
                dto.EndActiveDatetime ??= defaultEnd;
            }

            _context.RenewDates.Add(dto);
            await _context.SaveChangesAsync();
            return Ok(new { message = "Created successfully" });
        }

        [HttpPut("dates/{id}")]
        public async Task<IActionResult> UpdateRenewDate(int id, [FromBody] MstRenewDate dto)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์แก้ไขรอบวันอบรม (Master Data)" });
            var existing = await _context.RenewDates.FindAsync(id);
            if (existing == null) return NotFound();
            
            existing.Status = dto.Status;
            existing.DisplayOrder = dto.DisplayOrder;
            existing.CourseDateDisplay = dto.CourseDateDisplay;
            existing.CourseDate = dto.CourseDate;
            existing.IsActiveBackend = dto.IsActiveBackend;
            existing.IsActiveFrontend = dto.IsActiveFrontend;
            existing.StartActiveDatetime = dto.StartActiveDatetime;
            existing.EndActiveDatetime = dto.EndActiveDatetime;
            existing.MaxSeats = Math.Max(0, dto.MaxSeats);
            existing.WaitlistEnabled = dto.WaitlistEnabled;
            
            await _context.SaveChangesAsync();
            return Ok(new { message = "Updated successfully" });
        }

        [HttpDelete("dates/{id}")]
        public async Task<IActionResult> DeleteRenewDate(int id)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ลบรอบวันอบรม (Master Data)" });
            var existing = await _context.RenewDates.FindAsync(id);
            if (existing != null) {
                existing.Status = "inactive";
                existing.IsActiveFrontend = false;
                await _context.SaveChangesAsync();
            }
            return Ok(new { message = "Deleted successfully" });
        }

        // --- Renew Mappings ---
        [HttpGet("mappings")]
        public async Task<IActionResult> GetRenewMappings([FromQuery] bool all = false)
        {
            var now = DateTime.Now;
            var today = backend.Services.RegistrationCutoffHelper.GetBangkokToday();
            var advanceDays = await backend.Services.RegistrationCutoffHelper.GetAdvanceDaysAsync(_context);
            var cutoffDate = backend.Services.RegistrationCutoffHelper.GetCutoffDate(advanceDays, today);

            var query = _context.RenewOthers
                .Join(_context.RenewPillars, o => o.PillarId, p => p.Id, (o, p) => new { o, p })
                .Join(_context.RenewDates, x => x.o.DateId, d => d.Id, (x, d) => new { x.o, x.p, d })
                .Join(_context.RenewCourses, y => y.o.SubjectId, c => c.Id, (y, c) => new { 
                    Id = y.o.Id,
                    PillarId = y.o.PillarId,
                    PillarName = y.p.Name,
                    DateId = y.o.DateId,
                    DateDisplay = y.d.CourseDateDisplay,
                    CourseDate = y.d.CourseDate,
                    SubjectId = y.o.SubjectId,
                    SubjectName = c.Name,
                    Status = y.o.Status,
                    IsActiveBackend = y.o.IsActiveBackend,
                    IsActiveFrontend = y.o.IsActiveFrontend,
                    StartActiveDatetime = y.o.StartActiveDatetime,
                    EndActiveDatetime = y.o.EndActiveDatetime,
                    DisplayOrder = y.o.DisplayOrder,
                    MaxSeats = y.o.MaxSeats,
                    WaitlistEnabled = y.o.WaitlistEnabled
                });
            
            if (!all)
            {
                query = query.Where(m => m.IsActiveFrontend 
                    && (m.StartActiveDatetime == null || now >= m.StartActiveDatetime) 
                    && (m.EndActiveDatetime == null || now <= m.EndActiveDatetime) 
                    && m.Status == "active"
                    && m.CourseDate >= cutoffDate);
            }
            
            var rawMappings = await query.OrderBy(m => m.CourseDate).ThenBy(m => m.PillarId).ThenBy(m => m.DisplayOrder).ToListAsync();
            var roSeatMap = await backend.Services.SeatAllocationHelper.GetRenewOtherSeatStatsAsync(_context);
            return Ok(rawMappings.Select(m =>
            {
                var st = roSeatMap.GetValueOrDefault(m.Id) ?? new backend.Services.SeatStatsDto();
                var closeDate = backend.Services.RegistrationCutoffHelper.GetRegistrationCloseDate(m.CourseDate, advanceDays);
                bool isRegClosed = backend.Services.RegistrationCutoffHelper.IsRoundClosed(m.CourseDate, advanceDays, today);
                return new
                {
                    m.Id,
                    m.PillarId,
                    m.PillarName,
                    m.DateId,
                    m.DateDisplay,
                    m.CourseDate,
                    m.SubjectId,
                    m.SubjectName,
                    m.Status,
                    m.IsActiveBackend,
                    m.IsActiveFrontend,
                    m.StartActiveDatetime,
                    m.EndActiveDatetime,
                    m.DisplayOrder,
                    AdvanceDays = advanceDays,
                    RegistrationCloseDate = closeDate,
                    IsRegistrationClosed = isRegClosed,
                    m.MaxSeats,
                    m.WaitlistEnabled,
                    EffectiveMaxSeats = st.MaxSeats,
                    EffectiveWaitlistEnabled = st.WaitlistEnabled,
                    EnrolledCount = st.EnrolledCount,
                    WaitlistCount = st.WaitlistCount,
                    RemainingSeats = st.RemainingSeats,
                    IsFull = st.IsFull,
                    SeatStatusLabel = st.SeatStatusLabel
                };
            }));
        }

        [HttpPost("mappings")]
        public async Task<IActionResult> CreateRenewMapping([FromBody] MstRenewOther dto)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เพิ่มรอบวิชาต่ออายุ (Master Data)" });

            var normalizedStatus = string.IsNullOrWhiteSpace(dto.Status) ? "active" : dto.Status.Trim();
            dto.Status = normalizedStatus;
            if (string.Equals(normalizedStatus, "active", StringComparison.OrdinalIgnoreCase))
            {
                bool hasDup = await _context.RenewOthers.AnyAsync(o =>
                    o.DateId == dto.DateId &&
                    o.SubjectId == dto.SubjectId &&
                    o.Status == "active");
                if (hasDup)
                    return Conflict(new { message = "รอบวันที่และวิชานี้มีอยู่ในระบบแล้ว ไม่สามารถเพิ่มซ้ำได้" });
            }

            if (dto.MaxSeats < 0) dto.MaxSeats = 0;
            _context.RenewOthers.Add(dto);
            await _context.SaveChangesAsync();
            return Ok(new { message = "Created successfully" });
        }

        [HttpPut("mappings/{id}")]
        public async Task<IActionResult> UpdateRenewMapping(int id, [FromBody] MstRenewOther dto)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์แก้ไขรอบวิชาต่ออายุ (Master Data)" });
            var existing = await _context.RenewOthers.FindAsync(id);
            if (existing == null) return NotFound();

            var normalizedStatus = string.IsNullOrWhiteSpace(dto.Status) ? "active" : dto.Status.Trim();
            if (string.Equals(normalizedStatus, "active", StringComparison.OrdinalIgnoreCase))
            {
                bool hasDup = await _context.RenewOthers.AnyAsync(o =>
                    o.Id != id &&
                    o.DateId == dto.DateId &&
                    o.SubjectId == dto.SubjectId &&
                    o.Status == "active");
                if (hasDup)
                    return Conflict(new { message = "รอบวันที่และวิชานี้มีอยู่ในระบบแล้ว ไม่สามารถตั้งค่าซ้ำได้" });
            }
            
            existing.PillarId = dto.PillarId;
            existing.DateId = dto.DateId;
            existing.SubjectId = dto.SubjectId;
            existing.Status = normalizedStatus;
            existing.DisplayOrder = dto.DisplayOrder;
            existing.IsActiveBackend = dto.IsActiveBackend;
            existing.IsActiveFrontend = dto.IsActiveFrontend;
            existing.StartActiveDatetime = dto.StartActiveDatetime;
            existing.EndActiveDatetime = dto.EndActiveDatetime;
            existing.MaxSeats = Math.Max(0, dto.MaxSeats);
            existing.WaitlistEnabled = dto.WaitlistEnabled;
            
            await _context.SaveChangesAsync();
            return Ok(new { message = "Updated successfully" });
        }

        [HttpDelete("mappings/{id}")]
        public async Task<IActionResult> DeleteRenewMapping(int id)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ลบรอบวิชาต่ออายุ (Master Data)" });
            var existing = await _context.RenewOthers.FindAsync(id);
            if (existing != null) {
                existing.Status = "inactive";
                existing.IsActiveFrontend = false;
                await _context.SaveChangesAsync();
            }
            return Ok(new { message = "Deleted successfully" });
        }
    }
}
