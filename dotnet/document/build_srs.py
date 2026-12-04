# -*- coding: utf-8 -*-
"""
Generate System Requirements Specification (SRS / SRC) for Viriyah Insurance Registration System.
Output: 2_System_Requirements_Specification_SRS.docx
Updated: December 2026 (v5.0)
"""

import os
from docx.shared import Inches, Pt
from doc_helper import (
    create_document, add_cover_header, add_heading_1, add_heading_2, add_heading_3,
    add_paragraph, add_bullet, add_callout, add_table_data
)


def build_srs():
    doc = create_document()

    # 1. Header & Metadata
    add_cover_header(
        doc,
        doc_title_th="เอกสารกำหนดข้อกำหนดทางระบบและซอฟต์แวร์\n(System Requirements Specification - SRS / SRC)",
        doc_title_en="Viriyah Insurance Agent & Broker License Registration System — Decoupled Architecture, GCS Image/OCR Pipeline, High-Speed Export, Attendance & QR Check-in, Data Quality Tools, Off-Site Backup & 22-Controller REST API Contracts",
        doc_type="SYSTEM REQUIREMENTS SPECIFICATION (SRS / SRC)",
        version="5.0",
        date_str="4 ธันวาคม 2569"
    )

    # Section 1: Introduction & Technical Overview
    add_heading_1(doc, "1. บทนำและภาพรวมเชิงเทคนิค (Introduction & Technical Architecture)")
    add_paragraph(doc,
        "เอกสารกำหนดข้อกำหนดทางระบบและซอฟต์แวร์ (System Requirements Specification - SRS / SRC) ฉบับปรับปรุงเวอร์ชัน 5.0 "
        "จัดทำขึ้นเพื่อเป็นเอกสารอ้างอิงทางเทคนิคฉบับล่าสุด (Master Technical Baseline) ของระบบ Viriyah Agent Portal "
        "(ระบบลงทะเบียนขอรับและขอต่ออายุใบอนุญาตตัวแทนและนายหน้าประกันวินาศภัย บมจ. วิริยะประกันภัย) "
        "ครอบคลุมสถาปัตยกรรมระบบที่เปิดใช้งานจริงบน Production (https://agentportal.วิริยะ.com/), "
        "ข้อกำหนดเชิงหน้าที่ทั้งหมด 8 โมดูลหลัก (รวม GCS Image & Tesseract OCR Auto-Orientation, High-Speed Export Engine, "
        "License Expiry Alert, 5-Year 4-Pillar Hours Bar, Attendance Sheet & QR/Admin Check-in, Data Quality Tools และ Off-Site Cloud Backup), "
        "ข้อกำหนดด้านคุณภาพและความมั่นคงปลอดภัย (PBKDF2-HMAC-SHA512, ปิด Swagger บน UAT/PRD, Response Compression, SonarQube 0 Issues), "
        "สัญญาเชื่อมต่อ RESTful API ครบทั้ง 22 Controllers และโครงสร้างพื้นฐาน Production"
    )

    add_heading_2(doc, "1.1 นิยาม คำย่อ และคำศัพท์เทคนิค (Definitions & Acronyms)")
    acronyms_headers = ["คำย่อ / ศัพท์เทคนิค", "ความหมายภาษาอังกฤษ", "คำอธิบายเชิงปฏิบัติการในระบบ"]
    acronyms_rows = [
        ["SPA", "Single Page Application", "เว็บแอปพลิเคชันหน้าเดียว React 18 + Vite + Tailwind CSS + `qrcode` + `jsqr` + `xlsx` + `jszip` สื่อสารกับ .NET 8 API"],
        ["RESTful API", "Representational State Transfer", "บริการเว็บแบบ JSON ผ่าน HTTPS ครอบคลุม 22 Controllers (~135+ Endpoints) บน ASP.NET Core 8 + Gzip/Brotli Compression"],
        ["JWT & PBKDF2", "JWT Bearer / PBKDF2-HMAC-SHA512", "ยืนยันตัวตนแบบ Stateless JWT คู่กับการแฮชรหัสผ่านด้วย `PasswordSecurityHelper` (PBKDF2-HMAC-SHA512 ครบ 4,485 บัญชี)"],
        ["EF Core & Dapper", "Entity Framework Core 8 / Dapper", "ORM หลักสำหรับ Entity & Migration คู่กับ 2-Phase Zero-Join Flat-Batch `AsNoTracking` สำหรับ Export/Query ความเร็วสูง"],
        ["WAL Mode", "Write-Ahead Logging (SQLite)", "โหมดการทำงานของ SQLite 3.40.1 บน Production VM ที่รองรับการอ่านพร้อมกันหลายคำขอและสำรองด้วย `.backup` อย่างปลอดภัย"],
        ["GCS & SkiaSharp", "Google Cloud Storage / Image Engine", "จัดเก็บรูปเอกสารบน `gs://iptc-register` (`uploads/{YYYY}/{MM}/`) บีบอัด ≤ 500 KB ด้วย SkiaSharp + หมุนภาพด้วย Tesseract OCR 5.3.0"],
        ["Off-Site Backup", "Private GCS Disaster Recovery", "สำรองฐานข้อมูล SQLite รายวันแบบบีบอัด (`gzip -9`) ขึ้น Private Bucket `gs://viriyah-register-backups-86010b3e` (Retention 30 วัน)"],
        ["Dynamic RBAC", "Role-Based Access Control", "ระบบควบคุมสิทธิ์ตามบทบาทลำดับชั้น (Superadmin/Admin/Viewer/branch.manager/Applicant) และสิทธิ์รายเมนู 15 เมนู"],
        ["Branch Scope", "Multi-Branch Data Isolation", "กลไก `BranchScopeHelper` ตรวจสอบ `admin_users.AllowedBranchIds` (41 บัญชี / 42 สาขา) แบบ Real-Time และ Fail-Closed"],
        ["Training Stamp", "Official Training Pass Stamping", "การนำเข้าผลอบรม Excel คปภ./ITA Post + เครื่องมือเคลียร์ผล 1/2 วิชา เพื่อประทับสถานะผ่านจริงแยกขาดจากสถานะลงทะเบียน"],
        ["QR Check-in", "Encrypted QR Attendance Engine", "สร้าง QR เข้ารหัส (`CitizenIdSecurity`) บนใบยืนยันการสมัครและสแกนเช็คอินผ่านกล้อง (`jsqr`), เครื่องยิงบาร์โค้ด หรือ Admin Checkbox"],
        ["Diff Engine", "Differential Audit Engine", "กลไกเปรียบเทียบความแตกต่างของข้อมูลและบันทึกเฉพาะฟิลด์ที่เปลี่ยนแปลงเป็น JSON Snapshot พร้อม Visual Diff UI"]
    ]
    add_table_data(doc, acronyms_headers, acronyms_rows)

    add_heading_2(doc, "1.2 สถาปัตยกรรมระบบโดยรวม (Modern Decoupled Production Architecture)")
    add_paragraph(doc,
        "ระบบพัฒนาบนสถาปัตยกรรม Modern Decoupled Architecture แยกชั้น Presentation, Application, Cloud Storage/Backup, Data และ Integration ออกจากกันอย่างชัดเจน:"
    )
    add_bullet(doc, "Presentation Tier (Front-End SPA)",
        "พัฒนาด้วย React 18, Vite, Tailwind CSS, Lucide Icons, SweetAlert2, `qrcode`, `jsqr`, `xlsx` และ `jszip` รองรับ Responsive ทุกอุปกรณ์ "
        "ประกอบด้วย 3 กลุ่มหลัก: Public (`/`, `/enquiry`, `/my-registrations`), Auth (`/login`, `/register`) และ Back-Office (`/admin/*`) "
        "พร้อม Reusable Components ได้แก่ `ImagePreviewModal`, `BranchContactCard`, `TrainingHours5ySummary`, `LicenseExpiryAlertWidget`, `RegistrationConfirmationModal`, `AttendanceSheet` และ `DataTools`")
    add_bullet(doc, "Application Tier (Back-End .NET 8 Web API)",
        "พัฒนาด้วย ASP.NET Core 8 Web API (C# .NET 8) ประกอบด้วย **22 Controllers** และบริการแกนกลาง ได้แก่ "
        "`PasswordSecurityHelper` (PBKDF2-HMAC-SHA512), `BranchScopeHelper` (Fail-Closed Multi-Branch), `BranchContactHelper` (ข้อมูลติดต่อ 42 สาขา), "
        "`TrainingHoursHelper` (คำนวณชั่วโมงสะสม 5 ปี 4 Pillars / 50 ชม.), `TrainingImportService` (Stamp & Pass Rules), "
        "`ImageProcessingService` (SkiaSharp ≤ 500 KB), `ImageOrientationService` (Tesseract OCR 5.3.0), `CitizenIdSecurity` (Encrypted Token/QR), "
        "Response Compression (Gzip/Brotli) และ Auto-Migration / Index Creation / Startup Sync ใน `Program.cs`")
    add_bullet(doc, "Cloud Storage & Off-Site Backup Tier (Google Cloud Storage)",
        "• Public Image Bucket: `gs://iptc-register` (Project `iptc-chatbot`) เก็บรูปภาพเอกสารในโครงสร้าง `uploads/{YYYY}/{MM}/{NationId}_{DocType}_{guid}.{ext}` (รวม legacy ที่ map แล้ว 3,934 ไฟล์)\n"
        "• Private Backup Bucket: `gs://viriyah-register-backups-86010b3e` (Project `project-86010b3e-ea84-4c5a-8ec`, `us-central1`, Uniform Bucket-Level Access, Public Access Prevention Enforced, Lifecycle Delete 30 วันบน `daily/`)")
    add_bullet(doc, "Data Tier (Hybrid Dual-Database Architecture)",
        "• Production VM: SQLite 3.40.1 (WAL Mode) ที่ `/opt/register_form/dotnet/backend/app.db` (**47 ตาราง, 520 คอลัมน์**) พร้อม Performance/Unique Indexes ครบถ้วน\n"
        "• Enterprise & Local Standard: รองรับ Microsoft SQL Server 2022/2025 Enterprise Edition ผ่าน EF Core และ Docker Compose (`mssql2025`)")
    add_bullet(doc, "Reverse Proxy & HTTPS Security Tier",
        "Nginx 1.22.1 Serve ไฟล์ Static ของ React SPA และ Reverse Proxy เส้นทาง `/api/*` ไปยัง Kestrel (`127.0.0.1:8085`) ภายใต้ใบรับรอง SSL/TLS จาก Let's Encrypt (Auto-Renew) ที่โดเมน https://agentportal.วิริยะ.com/ พร้อมปิด Swagger UI บน UAT/Production")
    add_bullet(doc, "Source Code Control & CI Standard",
        "จัดเก็บซอร์สโค้ดทั้งหมดที่ https://github.com/ednakrabgit/register_form ผ่านการตรวจคุณภาพโค้ดด้วย SonarQube (0 High/Medium Issues)")

    # Section 2: Detailed Functional Requirements
    add_heading_1(doc, "2. ข้อกำหนดเชิงหน้าที่อย่างละเอียด (Detailed Functional Requirements - FR)")
    add_paragraph(doc, "ข้อกำหนดเชิงหน้าที่ของระบบแบ่งออกเป็น 8 โมดูลหลัก ครอบคลุมตั้งแต่การตั้งค่า, ลงทะเบียน/อัปโหลด GCS, ยืนยันตัวตน/RBAC, ประทับผล/แจ้งเตือนหมดอายุ/ชั่วโมง 5 ปี, ใบลงชื่อ/QR Check-in, เครื่องมือคุณภาพข้อมูล, รายงานความเร็วสูง และ OIC Gateway:")

    # Module 1
    add_heading_2(doc, "2.1 โมดูลควบคุมระบบและตารางเวลา (Module 1: System Schedule & Configuration)")
    add_bullet(doc, "FR-CFG-01: การตั้งเวลาเปิด-ปิดรับสมัคร (Time Windows Engine)",
        "กำหนดช่วงเวลาเปิด-ปิดรับสมัครได้หลายช่วงเวลาผ่าน JSON Array ใน `sys_config` เรียกดูผ่าน `GET /api/config/system-info` พร้อม `POST /api/config/reset-defaults`")
    add_bullet(doc, "FR-CFG-02: หน้านับถอยหลังและแจ้งเตือนระบบปิด (Countdown & Closed View)",
        "เมื่อเวลาปัจจุบันอยู่นอกช่วงเปิดรับสมัคร ระบบ Redirect ไปหน้า `SystemClosed.jsx` แสดงนาฬิกานับถอยหลังสู่รอบถัดไปและประกาศบริษัท")
    add_bullet(doc, "FR-CFG-03: ช่วงเวลาเปิด-ปิดรายหลักสูตร (Course Active Schedule Windows)",
        "ตาราง `mst_course_curriculum` และ `mst_course_sub_detail` รองรับ `is_active_frontend`, `is_active_backend`, `start_active_datetime` และ `end_active_datetime`")

    # Module 2
    add_heading_2(doc, "2.2 โมดูลลงทะเบียน 6 ขั้นตอน, GCS Image/OCR Pipeline และข้อมูลติดต่อ 42 สาขา (Module 2)")
    reg_fr_headers = ["รหัส FR", "ขั้นตอน / Component", "ข้อกำหนดทางเทคนิคและการทำงาน (Technical Specification)"]
    reg_fr_rows = [
        ["FR-REG-01", "Tab 1: Consent",
         "แสดงนโยบาย PDPA และรับความยินยอมอย่างชัดแจ้ง บันทึก `PdpaConsent=1` พร้อม Timestamp"],
        ["FR-REG-02", "Tab 2: Modulo 11",
         "ตรวจสอบเลขประจำตัวประชาชน 13 หลักด้วยสูตร Modulo 11 แบบ Real-Time ป้องกันเลขสุ่มหรือเลขผิด"],
        ["FR-REG-03", "Tab 2: Smart Auto-Fill",
         "เรียก `GET /api/person/{nationId}` (และ `POST /api/person/refresh-oic/{nationId}`) เพื่อดึงข้อมูลเดิม, โปรไฟล์ คปภ., `trainingHoursSummary`, `branchContact` และ `secureCode`"],
        ["FR-REG-04", "Tab 3: Cascading Address",
         "ที่อยู่ลดหลั่น 4 ระดับ (จังหวัด -> อำเภอ -> ตำบล -> รหัสไปรษณีย์อัตโนมัติ) พร้อมปุ่มคัดลอกที่อยู่ตามบัตรประชาชน"],
        ["FR-REG-05", "Tab 4: License & 42-Branch Contact",
         "เลือกสังกัดภาค/สาขา (42 สาขา) แสดง `BranchContactCard` (รหัสสาขา, ที่อยู่เต็ม, เบอร์โทร, แฟกซ์) ทันที รองรับ Referral URL Injection, การศึกษา, ประสบการณ์ (M:N) และสิทธิขอยกเว้น"],
        ["FR-REG-06", "Tab 5: Standard Courses & 4 Pillars",
         "หลักสูตรขอรับใหม่/ต่อ 1–3 (`mst_renew_basic` 11 หลักสูตร) และต่ออายุ 4+ (`mst_renew_course` 36 วิชา, 4 Pillars 50 ชม.) พร้อม Collision Detection ป้องกันเวลาชน 100%"],
        ["FR-REG-07", "Tab 6: GCS Upload, Compression & OCR",
         "อัปโหลดผ่าน `POST /api/upload`: ตรวจภาพเปิดดูได้, บีบอัด ≤ 500 KB (Frontend Canvas + Backend SkiaSharp `ImageProcessingService`), ตรวจ/หมุนภาพกลับหัวด้วย Tesseract OCR 5.3.0 (`ImageOrientationService`) และจัดเก็บขึ้น `gs://iptc-register/uploads/{YYYY}/{MM}/{NationId}_{DocType}_{guid}.{ext}` บันทึก URL ลง `persondocument.FilePath`"],
        ["FR-REG-08", "Tab 6 & Success: Atomic Submit + PDF/QR",
         "ส่ง `POST /api/registration` แบบ Atomic Transaction พร้อมสร้างบัญชี `Applicant` อัตโนมัติ และในหน้า `SuccessPage` เปิดพิมพ์ใบยืนยันการสมัคร (`RegistrationConfirmationModal`) พร้อม Encrypted QR Code ได้ทันที"]
    ]
    add_table_data(doc, reg_fr_headers, reg_fr_rows)

    # Module 3: Auth & Multi-Branch RBAC
    add_heading_2(doc, "2.3 โมดูลการยืนยันตัวตน, PBKDF2-SHA512 และ Dynamic RBAC 15 เมนู (Module 3)")
    add_bullet(doc, "FR-AUTH-01: Flexible Multi-Identifier Login (`POST /api/auth/login`)",
        "รองรับการเข้าสู่ระบบด้วย (1) เลขบัตร ปชช. 13 หลัก, (2) อีเมล (Case-Insensitive), หรือ (3) Username พร้อมสร้างบัญชี `Applicant` แบบ On-the-Fly หากมีข้อมูลใน `person`")
    add_bullet(doc, "FR-AUTH-02: Default Password Policy & PBKDF2-HMAC-SHA512 Upgrade",
        "• ผู้เข้าอบรมที่ยังไม่เคยล็อกอิน (`LastLoginAt == null`) และบัญชีใหม่ที่ไม่ได้ระบุรหัสผ่าน จะใช้รหัสผ่านเริ่มต้นเป็น **เลข 5 หลักท้ายบัตรประชาชน**\n"
        "• อัปเกรดรหัสผ่านทั้ง 4,485 บัญชีใน `admin_users` เป็น **PBKDF2-HMAC-SHA512** ผ่าน `PasswordSecurityHelper` (รองรับ Auto-Rehash เมื่อพบ Hash รูปแบบเก่า)")
    add_bullet(doc, "FR-AUTH-03: Dynamic Menu (15 เมนู) & Role Hierarchy (`RoleHierarchy` + `RolesController`)",
        "ลำดับชั้นสิทธิ์: `Superadmin (100)` > `Admin (50)` > `Custom Roles (30)` > `Viewer (20)` / `branch.manager (20)` > `Applicant (10)` "
        "ควบคุมสิทธิ์ `CanView` / `CanEdit` ครบ 15 เมนู (เพิ่ม `attendance` `/admin/attendance` สำหรับ Superadmin/Admin/branch.manager(Edit)/Viewer(View) และ `data_tools` `/admin/data-tools` สำหรับ Superadmin/Admin)")
    add_bullet(doc, "FR-AUTH-04: Multi-Branch Access Control สำหรับ `branch.manager` (41 บัญชี / 42 สาขา)",
        "จัดเก็บ `admin_users.AllowedBranchIds` (CSV), ตรวจสอบจากฐานข้อมูลแบบ Real-Time ทุก API ผ่าน `BranchScopeHelper` แบบ **Fail-Closed** "
        "ครอบคลุม `AdminController` (รวม License Expiry Alert), `ReportsController`, `TrainingStampController`, `AttendanceController` และ `UploadController`")

    # Module 4: Training Stamp, 5-Year 4-Pillar Hours & License Expiry Alert
    add_heading_2(doc, "2.4 โมดูลประทับผลอบรม, แถบชั่วโมงสะสม 5 ปี และแจ้งเตือนใบอนุญาตใกล้หมดอายุ (Module 4)")
    add_bullet(doc, "FR-TRN-01: Excel Import, Preview & Deduplicated Upsert (`TrainingStampController`)",
        "ดาวน์โหลดแม่แบบ (`GET /api/trainingstamp/template`), พรีวิวตรวจ `is_data_mismatch` (`POST /api/trainingstamp/preview`), บันทึกแบบ Deduplicated Upsert (`POST /api/trainingstamp/execute`) พร้อมอัปเดต `deduction_privilege` และ Auto-Merge วิชาที่ผ่านต่อ 4+ เข้า `persontraining5y` (ปัจจุบัน 23,929 แถว)")
    add_bullet(doc, "FR-TRN-02: Decoupled Pass Engine (`IsTrainingPassed` & `IsBasicCourseMatch`)",
        "แยก `personregistration.confirmed` ออกจากสถานะผ่านอบรมอย่างเด็ดขาด โดยนับผ่านเฉพาะผล Stamp ทางการหรือสถานะที่ Admin ยืนยันวิชาแล้ว (`ยืนยันวิชาแล้ว`, `ยืนยันครบ`) และจับคู่หลักสูตรขอรับใหม่/ต่อ 1–3 ให้ตรงทั้งระดับและประเภทใบอนุญาต")
    add_bullet(doc, "FR-TRN-03: 5-Year 4-Pillar 50-Hour Progress Engine (`TrainingHoursHelper` & `TrainingHours5ySummary.jsx`)",
        "ให้บริการผ่าน `GET /api/person/{nationId}/training-hours` และฝังใน Response ของ `PersonController` และ `EnquiryController` (Masked NationId) "
        "คำนวณชั่วโมงสะสมจริงจาก `trn_training_result` + `persontraining5y` (3 ชม./วิชา, เป้าหมาย 50 ชม.) แยกตาม 4 Pillars พร้อมลิ้นชักแสดงวิชาที่ผ่าน/Stamp แล้วและวิชาที่ยังขาด แสดงผลใน `MyRegistrations.jsx`, `EnquiryPage.jsx` และ `TraineeEditModal.jsx` (แท็บ 4, โต้ตอบได้แม้ในโหมด Read-Only)")
    add_bullet(doc, "FR-TRN-04: License Expiry Alert Widget (`GET /api/admin/license-expiry-alerts` & `LicenseExpiryAlertWidget.jsx`)",
        "แสดงบน `Dashboard.jsx` รองรับตัวกรอง 30 / 60 / 90 วัน และหมดอายุแล้ว (≤ 1 ปี), กรองสถานะ (`not_passed`, `incomplete_50h`, `all`), "
        "จำกัดสิทธิ์สาขาอัตโนมัติสำหรับ 41 บัญชี `branch.manager`, มีปุ่ม Export CSV และ Deep-Link `/admin/trainees?search={nationId}`")

    # Module 5: Attendance Sheet & QR Check-in
    add_heading_2(doc, "2.5 โมดูลใบยืนยันการสมัคร, ใบลงชื่อเข้าอบรม (PDF) และ QR / Admin Check-in (Module 5)")
    add_bullet(doc, "FR-ATT-01: Dynamic Session Aggregation — ครบทั้ง 103 รอบลงทะเบียนจริง (`GET /api/attendance/sessions`)",
        "ดึงรอบอบรมทั้งหมดที่มีผู้ลงทะเบียนจริง ได้แก่ 21 รอบขอรับใหม่/ต่อ 1–3 จาก `(CourseId, CourseDateId)` ใน `personcourse` และครบ 82/82 รอบต่อ 4+ ผ่าน `BuildRenewOtherRegistrantsMapAsync` ที่ผสานข้อมูลจากทั้ง `register.renew_other` และ `personcourse` (เช่น รอบ 8 ต.ค. 2569 มีผู้ลงทะเบียน 164 และ 192 คน)")
    add_bullet(doc, "FR-ATT-02: Attendance Sheet PDF (A4 Landscape), CSV & Branch Contacts (`GET /api/attendance/sheet`)",
        "แสดงรายชื่อผู้ลงทะเบียนพร้อมสรุปยอดลงทะเบียน/เช็คอินแล้ว/รอเช็คอิน, กรองตามสาขา 42 แห่ง (พร้อมการ์ดข้อมูลติดต่อสาขา), สั่งพิมพ์ใบลงชื่อเข้าห้องอบรม A4 แนวนอน (PDF) พร้อมช่องลายเซ็น และ Export CSV UTF-8 BOM")
    add_bullet(doc, "FR-ATT-03: Registration Confirmation Slip (PDF + Encrypted QR Code)",
        "Component `RegistrationConfirmationModal.jsx` สร้าง QR Code แบบ Offline ด้วยไลบรารี `qrcode` บรรจุ Token เข้ารหัส (`CitizenIdSecurity`) แสดงข้อมูลผู้สมัคร หลักสูตรที่ลงทะเบียน และข้อมูลติดต่อสาขาต้นสังกัด เรียกพิมพ์ได้จาก `SuccessPage`, `EnquiryPage`, `MyRegistrations` และ `AttendanceSheet`")
    add_bullet(doc, "FR-ATT-04: Multi-Mode Check-in — Webcam QR, Scanner, Admin 1-Click Checkbox & Batch Check-in",
        "รองรับการเช็คอิน 3 รูปแบบบันทึกลง `trn_attendance_checkin` (Unique ต่อ `(nation_id, session_key)`): "
        "(1) สแกน QR ด้วยกล้องเว็บแคมแบบ Real-Time (`jsqr`), (2) เครื่องยิงบาร์โค้ด/พิมพ์รหัสหรือเลขบัตร, และ (3) **Checkbox ด้านซ้ายตารางให้ Admin/ผู้จัดการสาขาเช็คอินรายบุคคลในคลิกเดียว** (`POST /api/attendance/checkin`) หรือเลือกเช็คอินแบบกลุ่ม (`POST /api/attendance/batch-checkin`) พร้อมยกเลิกเช็คอิน (`DELETE /api/attendance/checkin/{id}`)")

    # Module 6: Data Quality Tools
    add_heading_2(doc, "2.6 โมดูลเครื่องมือเคลียร์ผล 1/2 วิชา และรวมข้อมูลซ้ำซ้อน (Module 6: Admin Data Quality Tools)")
    add_bullet(doc, "FR-DTL-01: Partial Pass (1/2 วิชา) Resolver (`DataToolsController` — `/api/datatools/partial-passes`)",
        "รวบรวมรายการผลอบรมสถานะ `ผ่าน (1/2 วิชา)` ทั้ง 174 รายการ (37 รอบ) พร้อมจับคู่ 2 วิชาผู้สมัครอัตโนมัติและแสดงสถานะประวัติ 5 ปีเดิม ให้ Admin เลือกยืนยัน 1 หรือ 2 วิชาที่ผ่านจริงเพื่อ Stamp ลง `persontraining5y` และซิงค์ `register.past_training_5y` แบบรายรายการ (`/resolve`) หรือแบบกลุ่ม (`/batch-resolve`), บันทึกไม่ผ่าน หรือย้อนกลับสถานะเดิม")
    add_bullet(doc, "FR-DTL-02: Data Deduplication & Transactional Profile Merge (`/api/datatools/duplicates` & `/merge-persons`)",
        "สแกนความผิดปกติ 5 หมวดหมู่: (1) ชื่อ-สกุลไทยซ้ำ, (2) อีเมลซ้ำ, (3) เลขใบอนุญาตซ้ำ + ปุ่มล้างเลข Placeholder 50 รายการ (`/fix-placeholder-licenses`), (4) เบอร์โทรซ้ำ, และ (5) เลขบัตร ปชช. ผิดรูปแบบ/ไม่ตรง `admin_users` "
        "รองรับ Quick-Fix Modal (`/person/{id}/quick-fix`) และ **Transactional Profile Merge** รวมข้อมูลผู้สมัครต้นทางเข้าปลายทางครบทั้ง 12 ตารางลูก + `register` + `admin_users` ภายใต้ Transaction พร้อมบันทึก Audit Log")

    # Module 7: Back-Office, Public Enquiry & High-Speed Export
    add_heading_2(doc, "2.7 โมดูลหลังบ้าน, Public Enquiry และระบบส่งออกความเร็วสูง (Module 7)")
    add_bullet(doc, "FR-ADM-01: Trainee Management 6 Tabs, Image Preview Popup & Quick Remark",
        "ดู/แก้ไขข้อมูลผู้สมัครครบ 6 แท็บ (รวมแท็บ 4 แถบชั่วโมงสะสม 5 ปี และแท็บ `6. รูปภาพ & เอกสาร` ที่มี `ImagePreviewModal` ขยายภาพพร้อมปุ่มคัดลอก Public Link GCS) และแก้ไขหมายเหตุ (`PUT /api/admin/trainees/{nationId}/remark`) พร้อม Visual Diff Audit Trail")
    add_bullet(doc, "FR-ADM-02: High-Speed 2-Phase Zero-Join Export Engine (`POST /api/reports/export`)",
        "เขียนใหม่ด้วย 2-Phase Zero-Join Flat-Batch Pipeline (`AsNoTracking`) ข้าม 6 ตารางลูกขนาดใหญ่ในโหมด `MainInfoOnly` / `BulkLms`, ลดขนาด Payload ผ่าน Gzip/Brotli Response Compression (21.4 MB → 2.9 MB) และใช้ 5 Composite SQLite Indexes ทำให้ Export 1 รอบเร็วขึ้นจาก 23.98s → 0.30s และ Export ทั้ง 4,441 รายเหลือ 1.09s (Local) / 3.69s (PRD)")
    add_bullet(doc, "FR-ADM-03: Resilient Export UX — Live Status Banner, Timeout Alert & BIFF8 Safety",
        "หน้า `ExportDataReport.jsx` และ `TraineesList.jsx` สร้าง CSV RFC 4180 (UTF-8 BOM) โดยตรง, ตัดข้อความยาวเกิน 32,700 ตัวอักษรป้องกัน BIFF8 Excel error, แสดงแถบสถานะกำลังทำงาน (Pulsing Dot, Spinner, Progress Bar, ตัวจับเวลาวินาที, ปุ่มยกเลิก) และจับ Timeout 45 วินาทีผ่าน `AbortController` + HTTP 408/504 พร้อมกล่องแจ้งเตือนชัดเจน")
    add_bullet(doc, "FR-ADM-04: Public Enquiry Portal & Master Data CRUD",
        "หน้า `/enquiry` รองรับ Encrypted Token (`CitizenIdSecurity`), Masked ID, แถบ 50 ชม., การ์ดติดต่อสาขา และใบยืนยัน PDF+QR ส่วนหน้า `MasterDataDashboard.jsx` จัดการข้อมูลหลักทุกหมวด (รวมข้อมูลที่อยู่/เบอร์โทร/แฟกซ์ของทั้ง 42 สาขา)")

    # Module 8: OIC Gateway
    add_heading_2(doc, "2.8 โมดูลเชื่อมต่อและบูรณาการข้อมูล คปภ. (Module 8: OIC Gateway Integration)")
    add_bullet(doc, "FR-OIC-01: OIC API Request/Response Logging & Raw Store",
        "บันทึกทุก Transaction ลง `oic_api_request_log`, เก็บ Raw JSON ใน `oic_raw_api_store` และแปลงเป็นโปรไฟล์พร้อมใช้ใน `oic_agent_profile_store`")
    add_bullet(doc, "FR-OIC-02: Dynamic Field & Value Mapping CRUD (`AdminOicController`)",
        "จัดการกฎจับคู่ชื่อฟิลด์ (`oic_field_mapping`) และแปลงค่ารหัส (`oic_value_mapping`) ผ่าน Back-Office โดยไม่ต้องแก้โค้ด")

    # Section 3: Non-Functional Requirements
    add_heading_1(doc, "3. ข้อกำหนดด้านประสิทธิภาพ ความมั่นคงปลอดภัย และความทนทาน (Non-Functional Requirements - NFR)")
    nfr_headers = ["หมวดหมู่ NFR", "รหัสข้อกำหนด", "เกณฑ์มาตรฐานทางเทคนิค (Specification & Target Metrics)"]
    nfr_rows = [
        ["Performance", "NFR-PERF-01", "RESTful API ปกติ ≤ 200 ms; Export 1 รอบ ≤ 0.5 s; Export ทั้งหมด 4,441 ราย (55 คอลัมน์) ≤ 4 s บน Production ด้วย 2-Phase Zero-Join + Gzip/Brotli"],
        ["Resilience UX", "NFR-UX-01", "การส่งออกรายงานต้องมี `AbortController` Timeout 45 วินาที พร้อมแจ้งเตือนเมื่อ Timeout/408/504 และแสดงสถานะทำงาน (Spinner + Timer + Cancel)"],
        ["Concurrency", "NFR-CONC-01", "SQLite ทำงานใน WAL Mode (`PRAGMA journal_mode=WAL; busy_timeout=5000`) และรองรับการย้ายสู่ SQL Server 2022/2025 Enterprise"],
        ["Scalability", "NFR-SCAL-01", "รองรับผู้สมัครใช้งานพร้อมกัน ≥ 1,000 Concurrent Users โดยมีอัตราความสำเร็จ ≥ 99.9% และบีบอัด HTTP Response ด้วย Brotli/Gzip"],
        ["Security", "NFR-SEC-01", "บังคับ HTTPS (TLS 1.2/1.3) ผ่าน Nginx + Let's Encrypt Auto-Renew, ปิด Swagger UI บน UAT/Production, และเข้ารหัสรหัสผ่านทั้งหมด 4,485 บัญชีด้วย PBKDF2-HMAC-SHA512"],
        ["Security", "NFR-SEC-02", "ป้องกัน SQL Injection 100% ด้วย Parameterized Queries, ป้องกันไฟล์ภาพเสีย/ขนาดใหญ่ด้วย SkiaSharp ≤ 500 KB + OCR Auto-Rotate และเก็บไฟล์บน GCS"],
        ["Security", "NFR-SEC-03", "บังคับ Multi-Branch Isolation Real-Time (`BranchScopeHelper`) แบบ Fail-Closed ทุก Endpoint และใช้ Encrypted Token (`CitizenIdSecurity`) ใน Enquiry & QR Code"],
        ["Disaster Recovery", "NFR-DR-01", "สำรองฐานข้อมูล SQLite รายวันแบบ WAL-safe (`.backup` + `integrity_check` + `gzip -9`) ขึ้น Private GCS (`gs://viriyah-register-backups-86010b3e`) เก็บย้อนหลัง 30 วัน พร้อมเคลียร์ไฟล์เก่าบน VM อัตโนมัติ"],
        ["Code Quality", "NFR-QUAL-01", "ผ่านการตรวจสอบ Static Analysis ด้วย SonarQube ระดับ 0 High / 0 Medium Issues และรองรับ WCAG Accessibility"],
        ["Reliability", "NFR-RELI-01", "การลงทะเบียน, Stamp ผล และ Profile Merge ทำงานภายใต้ ACID Transaction พร้อม `/health` และ Systemd Auto-Restart"]
    ]
    add_table_data(doc, nfr_headers, nfr_rows)

    # Section 4: API Specifications (Actual Live 22 Controllers)
    add_heading_1(doc, "4. รายละเอียดส่วนต่อประสานโปรแกรม (RESTful API Contracts — 22 Controllers)")
    add_paragraph(doc,
        "ระบบ Back-End ให้บริการ RESTful API บน ASP.NET Core 8 รวมทั้งสิ้น **22 Controllers (~135+ Endpoints)** โดยสรุป Endpoint หลักที่ใช้งานจริงในระบบปัจจุบันดังนี้:"
    )

    api_headers = ["หมวด / Controller", "HTTP & API Route", "สิทธิ์เข้าถึง", "คำอธิบายการทำงานหลัก"]
    api_rows = [
        ["System Health & Config\n(ConfigController)", "GET /health\nGET /api/config/system-info\nGET, PUT /api/config", "Public / Admin",
         "ตรวจสอบสถานะระบบ, ช่วงเวลาเปิด-ปิดรับสมัคร (Time Windows) และตั้งค่าระบบ"],
        ["Authentication & Profile\n(AuthController)", "POST /api/auth/login | /register\nGET /api/auth/me\nGET, PUT /api/auth/profile\nPUT /api/auth/change-password", "Public / Auth",
         "Login ด้วยเลขบัตร/Email/Username (PBKDF2-SHA512 + Default 5 หลักท้าย), ดึงสิทธิ์ 15 เมนู, จัดการโปรไฟล์และรหัสผ่าน"],
        ["Person & 5y Hours\n(PersonController)", "GET /api/person/{nationId}\nPOST /api/person/refresh-oic/{nationId}\nGET /api/person/{nationId}/training-hours", "Public / Auth",
         "Smart Auto-Fill จาก DB/คปภ., คำนวณชั่วโมงสะสม 5 ปี 4 Pillars (50 ชม.), ข้อมูลติดต่อสาขา และ `secureCode`"],
        ["Registration & GCS Upload\n(RegistrationController,\nUploadController)", "POST /api/registration\nPOST /api/upload", "Public / Auth",
         "บันทึกใบสมัคร 6 ขั้นตอนแบบ Transaction + สร้างบัญชี Applicant; ตรวจ/บีบอัดภาพ ≤500KB + OCR Auto-Rotate อัปโหลดขึ้น GCS"],
        ["Public Enquiry\n(EnquiryController)", "GET /api/enquiry/encode/{citizenId}\nGET /api/enquiry/{citizenIdOrCode}", "Public",
         "สร้าง Token เข้ารหัส และดูสถานะสมัคร/ผลผ่านจริงแบบ Masked ID พร้อมแถบชั่วโมง 5 ปี (`trainingHoursSummary`) และ `branchContact`"],
        ["Dashboard, License Alert & Trainees\n(AdminController)", "GET /api/admin/dashboard-stats\nGET /api/admin/license-expiry-alerts\nGET /api/admin/trainee-training-status\nGET /api/admin/trainees | /{nationId}/full", "Admin / Viewer /\nbranch.manager",
         "สถิติ Dashboard ลำดับชั้น, แจ้งเตือนใบอนุญาตใกล้หมดอายุ 30/60/90 วัน, สืบค้นรายบุคคล และรายชื่อ/รายละเอียดผู้สมัคร (Branch Scoped)"],
        ["Trainee Edit, Remark & Docs\n(AdminController)", "PUT /api/admin/trainees/{nationId}\nPUT /api/admin/trainees/{nationId}/remark\nGET /api/admin/trainees/{nationId}/documents\nGET /api/admin/documents/{id}/file", "Admin (Edit) /\nScoped Viewer (Read)",
         "แก้ไขข้อมูลผู้สมัคร/หมายเหตุพร้อม Audit Diff และเปิดดูไฟล์เอกสาร GCS/BLOB (Redirect/Stream ตามขอบเขตสาขา)"],
        ["Attendance & QR Check-in\n(AttendanceController — NEW)", "GET /api/attendance/sessions\nGET /api/attendance/sheet\nPOST /api/attendance/checkin\nPOST /api/attendance/batch-checkin\nDELETE /api/attendance/checkin/{id}", "Admin / branch.manager (Edit) /\nViewer (Read)",
         "ดึงครบ 103 รอบลงทะเบียนจริง, ข้อมูลใบเซ็นชื่อแยกสาขา 42 แห่ง, เช็คอินด้วย QR/Checkbox รายคนหรือ Batch และยกเลิกเช็คอิน"],
        ["Data Quality Tools\n(DataToolsController — NEW)", "GET /api/datatools/partial-passes\nPOST /api/datatools/partial-passes/resolve | /batch-resolve\nGET /api/datatools/duplicates\nPUT /api/datatools/person/{id}/quick-fix\nPOST /api/datatools/fix-placeholder-licenses | /merge-persons", "Superadmin / Admin",
         "เคลียร์ผลผ่าน 1/2 วิชา (174 รายการ) Stamp เข้าประวัติ 5 ปี, สแกนข้อมูลซ้ำ 5 หมวด, ล้าง Placeholder License และรวมโปรไฟล์ซ้ำ 12 ตารางแบบ Transaction"],
        ["Training Stamp Import\n(TrainingStampController)", "GET /api/trainingstamp/template\nPOST /api/trainingstamp/preview | /execute\nGET /api/trainingstamp/results\nPOST /api/trainingstamp/sync-verified/{resultId}", "Admin (Import) /\nbranch.manager (View)",
         "พรีวิวและประทับผลอบรม Excel คปภ./ITA Post แบบ Deduplicated Upsert, ดูผลประทับ (Scoped) และซิงค์ข้อมูลยืนยัน"],
        ["High-Speed Reports & Export\n(ReportsController)", "GET /api/reports/Remarks\nPOST /api/reports/export", "Admin / Viewer /\nbranch.manager",
         "รายงานหมายเหตุ และส่งออก 2-Phase Zero-Join (CSV / XLS / XLSX / LMS Bulk / ZIP) บีบอัด Gzip/Brotli ตามขอบเขตสาขา"],
        ["Users & Dynamic RBAC\n(UsersController, RolesController)", "GET, POST, PUT, DELETE /api/users\nPATCH /api/users/{id}/toggle-status\nGET, POST, PUT, DELETE /api/roles | /roles/menus", "Superadmin / Admin",
         "จัดการผู้ใช้ 4,485 บัญชี (`AllowedBranchIds` 41 branch.manager), 7 บทบาท และ 15 Dynamic Menus"],
        ["Master Data & OIC\n(6 Master + AdminOic Controllers)", "/api/location/* | /api/agentmaster/*\n/api/masterdata/* | /api/coursecurriculum/*\n/api/renewbasic/* | /api/renewdata/*\n/api/admin/oic/*", "Public (Read) /\nAdmin (CRUD)",
         "จัดการจังหวัด/อำเภอ/ตำบล, 6 ภาค 42 สาขา (+ที่อยู่/โทร/แฟกซ์), 36 วิชา คปภ., รอบวันอบรม และ OIC Field/Value Mapping"],
        ["Audit & System Logs\n(AuditLogController,\nSystemLogController)", "GET /api/auditlog | /register/{registerId}\nGET /api/systemlog/files", "Superadmin / Admin",
         "ตรวจสอบประวัติการแก้ไขข้อมูลแบบ Visual Diff และดาวน์โหลด/ดู Log ระบบหลังบ้าน"]
    ]
    add_table_data(doc, api_headers, api_rows)

    # Section 5: Deployment & Infrastructure
    add_heading_1(doc, "5. โครงสร้างพื้นฐานและการติดตั้งใช้งานจริง (Production Deployment & Infrastructure)")
    add_paragraph(doc,
        "ระบบถูกออกแบบให้รองรับการทำงานทั้งบน Production Cloud VM ที่เปิดให้บริการจริงอยู่ในปัจจุบัน และสภาพแวดล้อม Local Docker / Enterprise SQL Server:"
    )

    add_heading_2(doc, "5.1 สถาปัตยกรรม Production ปัจจุบัน (Live Google Compute Engine VM & GCS)")
    infra_headers = ["องค์ประกอบ (Component)", "รายละเอียดการติดตั้งจริง (Live Production Specification)"]
    infra_rows = [
        ["Domain & Public Endpoint", "https://agentportal.วิริยะ.com/ (Punycode: https://agentportal.xn--z3cbl2brb.com) | Static/External IP: 34.29.162.204"],
        ["Cloud Compute Node", "Google Compute Engine VM `free-tier-vm` (Zone: `us-central1-a`, Project: `project-86010b3e-ea84-4c5a-8ec`, `e2-micro` + 2 GiB Swap) | OS: Debian 12 (Bookworm)"],
        ["Web Server & TLS", "Nginx 1.22.1 Serve React Static Build (`/opt/register_form/dotnet/frontend/dist`) + Reverse Proxy `/api/*` -> `127.0.0.1:8085` | SSL/TLS: Let's Encrypt Auto-Renew | Swagger ปิดบน UAT/Production"],
        ["Application Runtime & OCR", "Native ASP.NET Core 8.0 (`viriyah-backend.service`, systemd Auto-Restart, `127.0.0.1:8085`, Gzip/Brotli Compression) + Tesseract OCR 5.3.0 (`tesseract-ocr-osd`, `tesseract-ocr-tha`) + SkiaSharp"],
        ["Production Database", "SQLite 3.40.1 (WAL Mode) ที่ `/opt/register_form/dotnet/backend/app.db` (**47 ตาราง, 520 คอลัมน์**, 26 Indexes) พร้อม Auto-Schema & Index Bootstrap ใน `Program.cs`"],
        ["GCS Public Image Storage", "`gs://iptc-register` (Project `iptc-chatbot`) — จัดเก็บภาพเอกสารที่บีบอัด ≤ 500 KB และหมุนตั้งตรงแล้ว (`uploads/{YYYY}/{MM}/...`, 3,934 ไฟล์)"],
        ["GCS Off-Site Automated Backup", "Private Bucket `gs://viriyah-register-backups-86010b3e` (`us-central1`, Uniform Access, Public Prevention Enforced, 30-day Lifecycle Delete บน `daily/`) รันทุกวัน `19:00 UTC` (`02:00 ICT`) ผ่าน `/home/ednak/backup_sqlite.sh` (`dotnet/scripts/backup_sqlite_gcs.sh`) ทำ WAL-safe `.backup` + `PRAGMA integrity_check` + `gzip -9` + เคลียร์ไฟล์เก่าบน VM อัตโนมัติ"],
        ["Deployment Pipeline", "Deploy ผ่าน Git + `dotnet publish` / `npm run build` + Restart `viriyah-backend.service` และตรวจ `/health` (ควบคู่ Local Docker Compose ที่ติดตั้ง Tesseract OCR ตรงกัน)"]
    ]
    add_table_data(doc, infra_headers, infra_rows)

    add_heading_2(doc, "5.2 การติดตั้งแบบ Containerization และมาตรฐานองค์กร (Docker Compose & Enterprise SQL Server)")
    add_bullet(doc, "Local Development & UAT (`docker-compose.yml`)",
        "ประกอบด้วย 3 Containers หลัก: `dotnet-frontend` (React/Vite + Nginx), `dotnet-backend` (ASP.NET Core 8 Web API + Tesseract OCR 5.3.0 + SkiaSharp bind-mount `app.db`), และ `mssql2025` (Microsoft SQL Server 2025 สำหรับการทดสอบและซิงค์มาตรฐานองค์กร)")
    add_bullet(doc, "Enterprise On-Premise / High-Scale Option",
        "สามารถสลับ Connection String ใน `appsettings.json` ไปยัง Microsoft SQL Server 2022/2025 Enterprise Cluster (8+ Cores, 32 GB RAM, NVMe RAID 10, TDE Encryption) ได้ทันทีโดยไม่ต้องปรับแก้ Business Logic")

    # Save Document
    out_path = r"c:\Users\ednak\OneDrive\Desktop\datamangement\www\register_form\dotnet\document\2_System_Requirements_Specification_SRS.docx"
    doc.save(out_path)
    print(f"SRS generated successfully at: {out_path}")


if __name__ == "__main__":
    build_srs()
