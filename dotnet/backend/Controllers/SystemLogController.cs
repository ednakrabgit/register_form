using Microsoft.AspNetCore.Mvc;
using backend.Common;
using backend.Data;
using System.IO;

namespace backend.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class SystemLogController : ControllerBase
    {
        private readonly string _logDirectory = Path.Combine(Directory.GetCurrentDirectory(), "logs");

        private async Task<bool> CanAccessSystemLogsAsync(AppDbContext context)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, context);
            if (caller.IsBranchScoped) return false;
            return await BranchScopeHelper.HasMenuPermissionAsync(context, caller, "system_logs", requireEdit: false);
        }

        [HttpGet("files")]
        public async Task<IActionResult> GetLogFiles([FromServices] AppDbContext context)
        {
            if (!await CanAccessSystemLogsAsync(context))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงบันทึกระบบ (System Logs)" });
            }

            if (!Directory.Exists(_logDirectory))
            {
                return Ok(new List<string>());
            }

            var files = Directory.GetFiles(_logDirectory, "*.txt")
                                 .Select(Path.GetFileName)
                                 .OrderByDescending(f => f)
                                 .ToList();
            
            return Ok(files);
        }

        [HttpGet("files/{filename}")]
        public async Task<IActionResult> GetLogContent(string filename, [FromServices] AppDbContext context)
        {
            if (!await CanAccessSystemLogsAsync(context))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์เข้าถึงบันทึกระบบ (System Logs)" });
            }

            // Simple security check to prevent directory traversal
            if (filename.Contains("..") || filename.Contains("/") || filename.Contains("\\"))
            {
                return BadRequest("Invalid filename.");
            }

            var filePath = Path.Combine(_logDirectory, filename);
            if (!System.IO.File.Exists(filePath))
            {
                return NotFound("Log file not found.");
            }

            // Using FileStream to read file that might be currently locked by Serilog
            using var fileStream = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            using var streamReader = new StreamReader(fileStream);
            var content = streamReader.ReadToEnd();
            
            return Content(content, "text/plain");
        }
    }
}
