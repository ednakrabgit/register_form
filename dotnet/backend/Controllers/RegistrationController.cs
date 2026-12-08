using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using backend.Common;
using backend.Data;
using backend.Models;
using backend.Repositories;
using backend.Services;

namespace backend.Controllers
{
    /// <summary>
    /// API สำหรับจัดการข้อมูลการลงทะเบียนอบรม (Registration Form)
    /// </summary>
    [Route("api/[controller]")]
    [ApiController]
    public class RegistrationController : ControllerBase
    {
        private readonly IRegisterRepository _repository;

        public RegistrationController(IRegisterRepository repository)
        {
            _repository = repository;
        }

        /// <summary>
        /// ดึงข้อมูลการลงทะเบียนตาม ID
        /// </summary>
        /// <param name="id">ID ของผู้ลงทะเบียน</param>
        /// <returns>ข้อมูลผู้ลงทะเบียน</returns>
        [HttpGet("{id}")]
        public async Task<IActionResult> Get(int id, [FromServices] AppDbContext context)
        {
            var register = await _repository.GetByIdAsync(id);
            if (register == null) return NotFound();

            var caller = BranchScopeHelper.GetCallerContext(HttpContext, context);
            if (caller.IsBranchScoped &&
                !await BranchScopeHelper.IsPersonInAllowedBranchesAsync(context, register.NationalId, caller.AllowedBranchIds))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ดูข้อมูลการลงทะเบียนนอกสาขาที่ได้รับมอบหมาย" });
            }

            return Ok(register);
        }

        /// <summary>
        /// บันทึกข้อมูลการลงทะเบียนใหม่ (Submit Form)
        /// </summary>
        /// <param name="register">ข้อมูลจากหน้าฟอร์ม React</param>
        /// <returns>สถานะการบันทึก และ ID ที่เพิ่งสร้าง</returns>
        [HttpPost]
        public async Task<IActionResult> Create([FromBody] Register register)
        {
            // If the caller is authenticated as an Applicant, enforce that register.NationalId == token's NationId
            if (User.Identity?.IsAuthenticated == true)
            {
                var role = User.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value;
                var tokenNationId = User.FindFirst("NationId")?.Value;
                if (role == "Applicant" && !string.IsNullOrEmpty(tokenNationId))
                {
                    var cleanReqId = System.Text.RegularExpressions.Regex.Replace(register.NationalId ?? "", @"\D", "");
                    if (cleanReqId != tokenNationId)
                    {
                        return StatusCode(403, new { message = "ไม่อนุญาตให้ลงทะเบียนด้วยเลขบัตรประชาชนอื่นที่ไม่ตรงกับบัญชีของท่าน" });
                    }
                }
            }

            if (!string.IsNullOrWhiteSpace(register.LicenseNo))
            {
                var cleanLic = register.LicenseNo.Trim();
                if (!System.Text.RegularExpressions.Regex.IsMatch(cleanLic, @"^\d{2}(02|04|06)\d{6}$"))
                {
                    return BadRequest(new { message = "เลขที่ใบอนุญาตต้องเป็นตัวเลข 10 หลัก และหลักที่ 3 และ 4 ต้องเป็น 02, 04 หรือ 06 เท่านั้น" });
                }
            }

            bool consentAccepted = register.PdpaConsent == "true"
                || register.PdpaConsent == "1"
                || string.Equals(register.PdpaConsent, "yes", StringComparison.OrdinalIgnoreCase);
            if (!consentAccepted)
            {
                return BadRequest(new { message = "กรุณาอ่านและกดรับทราบนโยบายคุ้มครองข้อมูลส่วนบุคคล (PDPA) ก่อนส่งข้อมูล" });
            }

            try
            {
                var id = await _repository.CreateAsync(register);
                register.Id = id;
                return CreatedAtAction(nameof(Get), new { id = id }, register);
            }
            catch (RegistrationClosedException ex)
            {
                return BadRequest(new
                {
                    code = "REGISTRATION_CLOSED",
                    message = ex.Message,
                    itemName = ex.ItemName,
                    courseDate = ex.CourseDate,
                    closeDate = ex.CloseDate,
                    advanceDays = ex.AdvanceDays
                });
            }
            catch (DuplicatePassedSubjectException ex)
            {
                return BadRequest(new
                {
                    code = "DUPLICATE_PASSED_SUBJECT",
                    message = ex.Message,
                    subjectId = ex.SubjectId,
                    subjectName = ex.SubjectName
                });
            }
            catch (SeatCapacityExceededException ex)
            {
                return Conflict(new
                {
                    code = "SEAT_FULL",
                    message = ex.Message,
                    itemId = ex.ItemId,
                    itemName = ex.ItemName,
                    maxSeats = ex.MaxSeats,
                    enrolledCount = ex.EnrolledCount
                });
            }
        }

        /// <summary>
        /// อัปเดตข้อมูลการลงทะเบียนเดิม
        /// </summary>
        /// <param name="id">ID ของผู้ลงทะเบียน</param>
        /// <param name="register">ข้อมูลที่ต้องการแก้ไข</param>
        /// <returns>NoContent เมื่อสำเร็จ</returns>
        [HttpPut("{id}")]
        public async Task<IActionResult> Update(int id, [FromBody] Register register, [FromServices] AppDbContext context)
        {
            if (id != register.Id) return BadRequest();

            var caller = BranchScopeHelper.GetCallerContext(HttpContext, context);
            if (!string.IsNullOrWhiteSpace(caller.Role))
            {
                var existing = await context.Registers.AsNoTracking().FirstOrDefaultAsync(r => r.Id == id);
                var targetNid = (existing?.NationalId ?? register.NationalId ?? "").Replace("-", "").Trim();

                if (string.Equals(caller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
                {
                    var callerNid = caller.NationId?.Replace("-", "").Trim();
                    if (!string.IsNullOrEmpty(callerNid) && !string.Equals(callerNid, targetNid, StringComparison.OrdinalIgnoreCase))
                    {
                        return StatusCode(403, new { message = "ผู้สมัครสามารถแก้ไขได้เฉพาะข้อมูลของตนเองเท่านั้น" });
                    }
                }
                else
                {
                    if (!await BranchScopeHelper.HasMenuPermissionAsync(context, caller, "trainees", requireEdit: true))
                    {
                        return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์แก้ไขข้อมูลการลงทะเบียน" });
                    }
                    if (caller.IsBranchScoped &&
                        !await BranchScopeHelper.IsPersonInAllowedBranchesAsync(context, targetNid, caller.AllowedBranchIds))
                    {
                        return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์แก้ไขข้อมูลการลงทะเบียนนอกสาขาที่ได้รับมอบหมาย" });
                    }
                }
            }

            await _repository.UpdateAsync(register);
            return NoContent();
        }
    }
}
