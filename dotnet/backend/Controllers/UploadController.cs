using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using backend.Common;
using backend.Data;
using backend.Models;
using backend.Services;
using System.IO;
using System;
using System.Linq;
using System.Net.Http;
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
            if (string.IsNullOrEmpty(nationalId)) return BadRequest("National ID is required");

            var cleanNationId = nationalId.Replace("-", "").Trim();
            var uploadCaller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!string.IsNullOrWhiteSpace(uploadCaller.Role))
            {
                if (string.Equals(uploadCaller.Role, "Applicant", StringComparison.OrdinalIgnoreCase))
                {
                    var callerNid = uploadCaller.NationId?.Replace("-", "").Trim();
                    if (!string.IsNullOrEmpty(callerNid) && !string.Equals(callerNid, cleanNationId, StringComparison.OrdinalIgnoreCase))
                    {
                        return StatusCode(403, new { message = "ผู้สมัครสามารถอัปโหลดเอกสารได้เฉพาะของตนเองเท่านั้น" });
                    }
                }
                else
                {
                    if (!await BranchScopeHelper.HasAnyMenuPermissionAsync(_context, uploadCaller, new[] { "trainees", "document_queue" }, requireEdit: true))
                    {
                        return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์อัปโหลดหรือแก้ไขเอกสาร" });
                    }
                    if (uploadCaller.IsBranchScoped &&
                        !await BranchScopeHelper.IsPersonInAllowedBranchesAsync(_context, cleanNationId, uploadCaller.AllowedBranchIds))
                    {
                        return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์อัปโหลดหรือแก้ไขเอกสารของผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
                    }
                }
            }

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
                        docType,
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
                    WasAutoFlipped = processed.WasAutoFlipped,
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

        public class TransformDocumentRequest
        {
            public int RotateDegrees { get; set; } = 0;
            public bool FlipHorizontal { get; set; } = false;
        }

        [Authorize]
        [HttpPost("transform/{docId:int}")]
        public async Task<IActionResult> TransformDocument(int docId, [FromBody] TransformDocumentRequest request)
        {
            var caller = BranchScopeHelper.GetCallerContext(HttpContext, _context);
            if (!await BranchScopeHelper.HasAnyMenuPermissionAsync(_context, caller, new[] { "trainees", "document_queue" }, requireEdit: true))
            {
                return StatusCode(403, new { message = "ไม่มีสิทธิ์ปรับทิศทาง/กลับภาพเอกสาร" });
            }

            if (request == null || (request.RotateDegrees % 360 == 0 && !request.FlipHorizontal))
            {
                return BadRequest(new { message = "กรุณาระบุการหมุนภาพหรือกลับภาพซ้าย-ขวา" });
            }

            var doc = await _context.PersonDocuments.FirstOrDefaultAsync(d => d.Id == docId);
            if (doc == null)
            {
                return NotFound(new { message = "ไม่พบเอกสารที่ต้องการแก้ไข" });
            }

            if (caller.IsBranchScoped)
            {
                var inBranch = await BranchScopeHelper.IsPersonInAllowedBranchesAsync(_context, doc.NationId, caller.AllowedBranchIds);
                if (!inBranch)
                {
                    return StatusCode(403, new { message = "ท่านไม่มีสิทธิ์แก้ไขเอกสารของผู้สมัครนอกสาขาที่ได้รับมอบหมาย" });
                }
            }

            byte[]? sourceBytes = null;
            string? oldObjectName = null;
            if (_gcsStorage.TryExtractObjectName(doc.FilePath, out var gcsObj))
            {
                oldObjectName = gcsObj;
                var downloaded = await _gcsStorage.DownloadObjectAsync(gcsObj, HttpContext.RequestAborted);
                sourceBytes = downloaded?.Data;
            }
            else if (!string.IsNullOrWhiteSpace(doc.FilePath) &&
                     (doc.FilePath.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
                      doc.FilePath.StartsWith("http://", StringComparison.OrdinalIgnoreCase)))
            {
                using var http = new HttpClient();
                sourceBytes = await http.GetByteArrayAsync(doc.FilePath, HttpContext.RequestAborted);
            }
            else if (doc.FileData != null && doc.FileData.Length > 0)
            {
                sourceBytes = doc.FileData;
            }

            if (sourceBytes == null || sourceBytes.Length == 0)
            {
                return NotFound(new { message = "ไม่สามารถดึงไฟล์รูปภาพต้นฉบับจากระบบจัดเก็บได้" });
            }

            ProcessedImageResult processed;
            try
            {
                processed = await _imageProcessing.TransformAndNormalizeAsync(
                    sourceBytes,
                    request.RotateDegrees,
                    request.FlipHorizontal,
                    ImageProcessingService.DefaultMaxTargetBytes,
                    HttpContext.RequestAborted);
            }
            catch (InvalidImageUploadException ex)
            {
                return BadRequest(new { message = ex.Message });
            }

            var docType = string.IsNullOrWhiteSpace(doc.DocumentType) ? "Document" : doc.DocumentType;
            var fileName = $"{doc.NationId}_{docType}{processed.FileExtension}";
            string newObjName;
            string newPublicUrl;
            using (var ms = new MemoryStream(processed.Bytes, writable: false))
            {
                (newObjName, newPublicUrl) = await _gcsStorage.UploadDocumentAsync(
                    doc.NationId,
                    docType,
                    ms,
                    processed.ContentType,
                    fileName,
                    HttpContext.RequestAborted);
            }

            var oldPath = doc.FilePath;
            doc.FilePath = newPublicUrl;
            doc.FileData = null;
            doc.ContentType = processed.ContentType;
            doc.UploadedAt = DateTime.Now;
            _context.PersonDocuments.Update(doc);

            var callerUsername = User?.Identity?.Name ?? caller.Username ?? caller.Role ?? "admin";
            var reg = await _context.PersonRegistrations
                .OrderByDescending(r => r.Id)
                .FirstOrDefaultAsync(r => r.NationId == doc.NationId);

            var oldSnap = new { doc.Id, doc.NationId, doc.DocumentType, FilePath = oldPath };
            var newSnap = new
            {
                Action = "ปรับหมุน/กลับภาพซ้าย-ขวาเอกสาร (Admin)",
                doc.Id,
                doc.NationId,
                doc.DocumentType,
                FilePath = newPublicUrl,
                RotateDegrees = request.RotateDegrees,
                FlipHorizontal = request.FlipHorizontal,
                UpdatedBy = callerUsername
            };

            _context.RegisterHistories.Add(new RegisterHistory
            {
                RegisterId = reg?.Id ?? 0,
                EditedByType = (caller.Role ?? "admin").ToLowerInvariant(),
                CreatedBy = callerUsername,
                OldData = JsonSerializer.Serialize(oldSnap),
                NewData = JsonSerializer.Serialize(newSnap),
                CreatedAt = DateTime.Now
            });
            _context.RegistrationHistoriesNew.Add(new RegistrationHistoryModel
            {
                NationId = doc.NationId,
                RegisterId = reg?.Id,
                EditedByType = (caller.Role ?? "admin").ToLowerInvariant(),
                CreatedBy = callerUsername,
                OldData = JsonSerializer.Serialize(oldSnap),
                NewData = JsonSerializer.Serialize(newSnap),
                CreatedAt = DateTime.Now
            });

            await _context.SaveChangesAsync();

            if (!string.IsNullOrEmpty(oldObjectName) && oldObjectName != newObjName)
            {
                await _gcsStorage.DeleteObjectAsync(oldObjectName, HttpContext.RequestAborted);
            }

            return Ok(new
            {
                message = "ปรับแต่งทิศทางรูปภาพเรียบร้อยแล้ว",
                documentId = doc.Id,
                documentType = doc.DocumentType,
                publicUrl = newPublicUrl,
                filePath = $"/api/admin/documents/{doc.Id}/file",
                width = processed.Width,
                height = processed.Height,
                sizeBytes = processed.FinalSizeBytes,
                uploadedAt = doc.UploadedAt
            });
        }
    }
}
