using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using backend.Common;
using backend.Data;
using backend.Models;
using backend.Services;
using System.IO;
using System;
using System.Linq;
using System.Threading.Tasks;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace backend.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    [EnableRateLimiting(RateLimitPolicies.Upload)]
    public class UploadController : ControllerBase
    {
        private readonly AppDbContext _context;
        private readonly IWebHostEnvironment _env;
        private readonly IGcsStorageService _gcsStorage;
        private readonly IImageProcessingService _imageProcessing;

        public UploadController(
            AppDbContext context,
            IWebHostEnvironment env,
            IGcsStorageService gcsStorage,
            IImageProcessingService imageProcessing)
        {
            _context = context;
            _env = env;
            _gcsStorage = gcsStorage;
            _imageProcessing = imageProcessing;
        }

        [HttpPost]
        public async Task<IActionResult> UploadDocuments([FromForm] string nationalId, [FromForm] string? phone = null)
        {
            var uploadCallerRole = backend.Common.RoleHierarchy.GetCallerRole(HttpContext);
            if (backend.Common.RoleHierarchy.IsViewerOnlyRole(uploadCallerRole))
            {
                return StatusCode(403, new { message = "ผู้ใช้งานในบทบาท Viewer / branch.manager ไม่มีสิทธิ์อัปโหลดหรือแก้ไขเอกสาร" });
            }

            if (string.IsNullOrEmpty(nationalId)) return BadRequest("National ID is required");
            
            var cleanNationId = nationalId.Replace("-", "");

            // Check if user exists
            var person = await _context.Persons
                .Include(p => p.Registrations)
                .FirstOrDefaultAsync(p => p.NationId == cleanNationId);
                
            if (person == null) return NotFound("Person not found");

            // Snapshot old documents before updating
            var oldDocs = await _context.PersonDocuments
                .Where(d => d.NationId == cleanNationId)
                .Select(d => new
                {
                    d.DocumentType,
                    d.FilePath,
                    UploadedAt = d.UploadedAt.HasValue ? d.UploadedAt.Value.ToString("yyyy-MM-dd HH:mm:ss") : null,
                    SizeBytes = d.FileData != null ? d.FileData.Length : 0
                })
                .ToListAsync();

            var files = Request.Form.Files;
            if (files.Count == 0)
            {
                return BadRequest(new { message = "กรุณาเลือกไฟล์รูปภาพอย่างน้อย 1 ไฟล์" });
            }

            var uploadedSummary = new System.Collections.Generic.List<object>();
            var oldGcsObjectsToDelete = new System.Collections.Generic.List<string>();

            // Validate & auto-compress all uploaded files BEFORE mutating GCS or DB
            var preparedUploads = new System.Collections.Generic.List<(string DocType, string FileName, ProcessedImageResult Processed)>();
            foreach (var file in files)
            {
                if (file.Length <= 0)
                {
                    return BadRequest(new { message = $"ไฟล์ '{file.FileName}' ว่างเปล่า กรุณาเลือกไฟล์รูปภาพใหม่" });
                }

                var rawDocType = file.Name;
                var docType = rawDocType;
                if (rawDocType.Equals("profile", StringComparison.OrdinalIgnoreCase)) docType = "Profile";
                else if (rawDocType.Equals("idcardface", StringComparison.OrdinalIgnoreCase) || rawDocType.Equals("idcardwithface", StringComparison.OrdinalIgnoreCase)) docType = "IDCardFace";
                else if (rawDocType.Equals("idcard", StringComparison.OrdinalIgnoreCase)) docType = "IDCard";
                else if (rawDocType.Equals("masterdegreedoc", StringComparison.OrdinalIgnoreCase) || rawDocType.Equals("masterdegree", StringComparison.OrdinalIgnoreCase)) docType = "MasterDegreeDoc";
                else if (rawDocType.Equals("licensedoc", StringComparison.OrdinalIgnoreCase) || rawDocType.Equals("license", StringComparison.OrdinalIgnoreCase)) docType = "LicenseDoc";

                try
                {
                    using var rawStream = file.OpenReadStream();
                    var processed = await _imageProcessing.ValidateAndNormalizeAsync(
                        rawStream,
                        file.FileName,
                        ImageProcessingService.DefaultMaxTargetBytes,
                        HttpContext.RequestAborted);
                    preparedUploads.Add((docType, file.FileName, processed));
                }
                catch (InvalidImageUploadException ex)
                {
                    return BadRequest(new { message = ex.Message, fileName = file.FileName, documentType = docType });
                }
            }

            foreach (var item in preparedUploads)
            {
                var docType = item.DocType;
                var processed = item.Processed;
                var contentType = processed.ContentType;
                var normalizedFileName = Path.ChangeExtension(item.FileName, processed.FileExtension);

                string objectName;
                string publicUrl;
                using (var uploadStream = new MemoryStream(processed.Bytes, writable: false))
                {
                    (objectName, publicUrl) = await _gcsStorage.UploadDocumentAsync(
                        cleanNationId,
                        docType,
                        uploadStream,
                        contentType,
                        normalizedFileName,
                        HttpContext.RequestAborted);
                }

                var existingDoc = await _context.PersonDocuments.FirstOrDefaultAsync(d => d.NationId == cleanNationId && d.DocumentType == docType);
                if (existingDoc != null)
                {
                    if (_gcsStorage.TryExtractObjectName(existingDoc.FilePath, out var prevObj) && prevObj != objectName)
                    {
                        oldGcsObjectsToDelete.Add(prevObj);
                    }

                    // Update existing record with GCS public URL and reset verification state to Pending
                    existingDoc.FilePath = publicUrl;
                    existingDoc.FileData = null;
                    existingDoc.ContentType = contentType;
                    existingDoc.UploadedAt = DateTime.Now;
                    existingDoc.VerifyStatus = "Pending";
                    existingDoc.RejectReason = null;
                    existingDoc.VerifiedBy = null;
                    existingDoc.VerifiedAt = null;
                    _context.PersonDocuments.Update(existingDoc);
                }
                else
                {
                    // Add new record pointing to GCS bucket
                    var doc = new PersonDocument
                    {
                        NationId = cleanNationId,
                        DocumentType = docType,
                        FilePath = publicUrl,
                        FileData = null,
                        ContentType = contentType,
                        UploadedAt = DateTime.Now,
                        VerifyStatus = "Pending",
                        RejectReason = null,
                        VerifiedBy = null,
                        VerifiedAt = null
                    };
                    _context.PersonDocuments.Add(doc);
                }

                uploadedSummary.Add(new
                {
                    DocumentType = docType,
                    FileName = normalizedFileName,
                    OriginalSizeBytes = processed.OriginalSizeBytes,
                    SizeBytes = processed.FinalSizeBytes,
                    WasCompressed = processed.WasCompressed,
                    WasAutoRotated = processed.WasAutoRotated,
                    AutoRotatedDegrees = processed.AutoRotatedDegrees,
                    OrientationMethod = processed.OrientationMethod,
                    Width = processed.Width,
                    Height = processed.Height,
                    ContentType = contentType,
                    PublicUrl = publicUrl,
                    StoragePath = $"gs://{_gcsStorage.BucketName}/{objectName}",
                    UploadedAt = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss")
                });
            }

            // Once documents are uploaded, we consider the registration fully confirmed
            var registration = _context.PersonRegistrations.OrderByDescending(r => r.Id).FirstOrDefault(r => r.NationId == cleanNationId);
            if (registration != null)
            {
                registration.confirmed = true;
                registration.completion_time = DateTime.Now;
            }

            // Extract caller user info from JWT token if available
            string callerUsername = person.EmailAlt ?? person.FirstNameTh ?? "applicant";
            string callerRole = "applicant";
            try
            {
                var authHeader = Request.Headers["Authorization"].FirstOrDefault();
                if (!string.IsNullOrEmpty(authHeader) && authHeader.StartsWith("Bearer "))
                {
                    var token = authHeader.Substring("Bearer ".Length).Trim();
                    var tokenHandler = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler();
                    if (tokenHandler.CanReadToken(token))
                    {
                        var jwt = tokenHandler.ReadJwtToken(token);
                        var uName = jwt.Claims.FirstOrDefault(c => c.Type == System.Security.Claims.ClaimTypes.Name || c.Type == "unique_name" || c.Type == "sub")?.Value;
                        var uRole = jwt.Claims.FirstOrDefault(c => c.Type == System.Security.Claims.ClaimTypes.Role || c.Type == "role")?.Value;
                        if (!string.IsNullOrEmpty(uName)) callerUsername = uName;
                        if (!string.IsNullOrEmpty(uRole)) callerRole = uRole.ToLower();
                    }
                }
            }
            catch { }

            var regId = registration?.Id ?? 0;
            var oldSnapshot = new
            {
                Action = "อัปโหลด / แก้ไขรูปภาพและเอกสารประจำตัว",
                NationId = cleanNationId,
                TitleTh = person.TitleTh,
                FirstNameTh = person.FirstNameTh,
                LastNameTh = person.LastNameTh,
                Documents = oldDocs
            };

            var newSnapshot = new
            {
                Action = "อัปโหลด / แก้ไขรูปภาพและเอกสารประจำตัว",
                NationId = cleanNationId,
                TitleTh = person.TitleTh,
                FirstNameTh = person.FirstNameTh,
                LastNameTh = person.LastNameTh,
                UploadedFiles = uploadedSummary,
                UpdatedBy = callerUsername
            };

            var historyRecord = new RegisterHistory
            {
                RegisterId = regId,
                EditedByType = callerRole,
                CreatedBy = callerUsername,
                OldData = JsonSerializer.Serialize(oldSnapshot),
                NewData = JsonSerializer.Serialize(newSnapshot),
                CreatedAt = DateTime.Now
            };
            _context.RegisterHistories.Add(historyRecord);

            var regHistoryNew = new RegistrationHistoryModel
            {
                NationId = cleanNationId,
                RegisterId = registration != null ? registration.Id : null,
                EditedByType = callerRole,
                CreatedBy = callerUsername,
                OldData = JsonSerializer.Serialize(oldSnapshot),
                NewData = JsonSerializer.Serialize(newSnapshot),
                CreatedAt = DateTime.Now
            };
            _context.RegistrationHistoriesNew.Add(regHistoryNew);

            await _context.SaveChangesAsync();

            // Clean up replaced GCS objects only after DB commit succeeds
            foreach (var prevObj in oldGcsObjectsToDelete)
            {
                await _gcsStorage.DeleteObjectAsync(prevObj, HttpContext.RequestAborted);
            }

            return Ok(new { message = "Files uploaded successfully to Google Cloud Storage and history recorded", files = uploadedSummary });
        }
    }
}
