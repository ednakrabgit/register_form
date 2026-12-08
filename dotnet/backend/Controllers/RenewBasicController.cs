using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using backend.Data;
using backend.Models;

namespace backend.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class RenewBasicController : ControllerBase
    {
        private readonly AppDbContext _context;

        public RenewBasicController(AppDbContext context)
        {
            _context = context;
        }

        [HttpGet]
        public async Task<IActionResult> GetAll([FromQuery] bool all = false)
        {
            var query = _context.RenewBasics.AsQueryable();
            var now = DateTime.Now;
            var today = backend.Services.RegistrationCutoffHelper.GetBangkokToday();
            var advanceDays = await backend.Services.RegistrationCutoffHelper.GetAdvanceDaysAsync(_context);
            var cutoffDate = backend.Services.RegistrationCutoffHelper.GetCutoffDate(advanceDays, today);

            if (!all)
            {
                query = query.Where(b => b.IsActiveFrontend 
                    && (b.StartActiveDatetime == null || now >= b.StartActiveDatetime) 
                    && (b.EndActiveDatetime == null || now <= b.EndActiveDatetime) 
                    && b.Status == "active");
            }

            var datesById = await _context.RenewDates
                .AsNoTracking()
                .ToDictionaryAsync(d => d.Id, d => d);

            var data = await query
                .OrderBy(x => x.Id)
                .ToListAsync();

            if (!all)
            {
                data = data.Where(b =>
                {
                    if (!b.DateId.HasValue) return true;
                    if (!datesById.TryGetValue(b.DateId.Value, out var d)) return false;
                    return d.IsActiveFrontend
                        && string.Equals(d.Status, "active", StringComparison.OrdinalIgnoreCase)
                        && (d.StartActiveDatetime == null || now >= d.StartActiveDatetime)
                        && (d.EndActiveDatetime == null || now <= d.EndActiveDatetime)
                        && d.CourseDate >= cutoffDate;
                }).ToList();
            }

            var currQ = _context.CourseCurriculums
                .Include(c => c.SubDetails)
                .Where(c => c.CourseType == "basic");
            if (!all)
            {
                currQ = currQ.Where(c => c.IsActiveFrontend && (c.StartActiveDatetime == null || now >= c.StartActiveDatetime) && (c.EndActiveDatetime == null || now <= c.EndActiveDatetime) && c.Status == "active");
            }
            var curriculums = await currQ.OrderBy(c => c.DisplayOrder).ToListAsync();

            var curriculumsByCourseId = curriculums.GroupBy(c => c.CourseId).ToDictionary(g => g.Key, g => g.ToList());
            var seatMap = await backend.Services.SeatAllocationHelper.GetBasicCourseSeatStatsAsync(_context);

            var result = data.Select(b =>
            {
                var st = seatMap.GetValueOrDefault(b.Id) ?? new backend.Services.SeatStatsDto();
                MstRenewDate? d = b.DateId.HasValue && datesById.TryGetValue(b.DateId.Value, out var dt) ? dt : null;
                DateTime? courseDate = d?.CourseDate;
                DateTime? closeDate = courseDate.HasValue
                    ? backend.Services.RegistrationCutoffHelper.GetRegistrationCloseDate(courseDate.Value, advanceDays)
                    : null;
                bool isRegClosed = backend.Services.RegistrationCutoffHelper.IsRoundClosed(courseDate, advanceDays, today);

                return new
                {
                    b.Id,
                    b.CourseName,
                    b.Status,
                    b.DateId,
                    CourseDate = courseDate,
                    CourseDateDisplay = d?.CourseDateDisplay,
                    AdvanceDays = advanceDays,
                    RegistrationCloseDate = closeDate,
                    IsRegistrationClosed = isRegClosed,
                    b.AgentType,
                    b.IsActiveBackend,
                    b.IsActiveFrontend,
                    b.StartActiveDatetime,
                    b.EndActiveDatetime,
                    MaxSeats = b.MaxSeats,
                    WaitlistEnabled = b.WaitlistEnabled,
                    EffectiveMaxSeats = st.MaxSeats,
                    EffectiveWaitlistEnabled = st.WaitlistEnabled,
                    EnrolledCount = st.EnrolledCount,
                    WaitlistCount = st.WaitlistCount,
                    RemainingSeats = st.RemainingSeats,
                    IsFull = st.IsFull,
                    SeatStatusLabel = st.SeatStatusLabel,
                    Curriculums = curriculumsByCourseId.GetValueOrDefault(b.Id, new List<MstCourseCurriculum>())
                };
            });

            return Ok(result);
        }

        private async Task<bool> CanEditMasterDataAsync()
        {
            var caller = backend.Common.BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (caller.IsBranchScoped) return false;
            return await backend.Common.BranchScopeHelper.HasMenuPermissionAsync(_context, caller, "master_data", requireEdit: true);
        }

        [HttpPost]
        public async Task<IActionResult> Create([FromBody] MstRenewBasic model)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เพิ่มหลักสูตร (Master Data)" });
            if (model.MaxSeats < 0) model.MaxSeats = 0;
            _context.RenewBasics.Add(model);
            await _context.SaveChangesAsync();
            return Ok(model);
        }

        [HttpPut("{id}")]
        public async Task<IActionResult> Update(int id, [FromBody] MstRenewBasic model)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์แก้ไขหลักสูตร (Master Data)" });
            var existing = await _context.RenewBasics.FindAsync(id);
            if (existing == null) return NotFound();
            existing.CourseName = model.CourseName;
            existing.AgentType = model.AgentType;
            existing.DateId = model.DateId;
            existing.Status = model.Status;
            existing.IsActiveBackend = model.IsActiveBackend;
            existing.IsActiveFrontend = model.IsActiveFrontend;
            existing.StartActiveDatetime = model.StartActiveDatetime;
            existing.EndActiveDatetime = model.EndActiveDatetime;
            existing.MaxSeats = Math.Max(0, model.MaxSeats);
            existing.WaitlistEnabled = model.WaitlistEnabled;

            await _context.SaveChangesAsync();
            return Ok(existing);
        }

        [HttpDelete("{id}")]
        public async Task<IActionResult> Delete(int id)
        {
            if (!await CanEditMasterDataAsync())
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ลบหลักสูตร (Master Data)" });
            var existing = await _context.RenewBasics.FindAsync(id);
            if (existing == null) return NotFound();

            existing.Status = "inactive";
            existing.IsActiveFrontend = false;
            await _context.SaveChangesAsync();
            return Ok(new { message = "Deleted successfully" });
        }
    }
}
