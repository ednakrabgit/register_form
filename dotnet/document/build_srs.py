# -*- coding: utf-8 -*-
"""
Generate System Requirements Specification (SRS / SRC) for Viriyah Insurance Registration System.
Output: 2_System_Requirements_Specification_SRS.docx
Updated: December 2026 (v4.0)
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
        doc_title_en="Viriyah Insurance Agent & Broker License Registration System — Modern Decoupled Architecture, Functional Specs, RBAC Multi-Branch Control, Training Stamp Engine & REST API Contracts",
        doc_type="SYSTEM REQUIREMENTS SPECIFICATION (SRS / SRC)",
        version="4.0",
        date_str="1 ธันวาคม 2569"
    )

    # Section 1: Introduction & Technical Overview
    add_heading_1(doc, "1. บทนำและภาพรวมเชิงเทคนิค (Introduction & Technical Architecture)")
    add_paragraph(doc,
        "เอกสารกำหนดข้อกำหนดทางระบบและซอฟต์แวร์ (System Requirements Specification - SRS / SRC) ฉบับปรับปรุงเวอร์ชัน 4.0 "
        "จัดทำขึ้นเพื่อเป็นเอกสารอ้างอิงทางเทคนิคฉบับล่าสุด (Master Technical Baseline) ของระบบ Viriyah Agent Portal "
        "(ระบบลงทะเบียนขอรับและขอต่ออายุใบอนุญาตตัวแทนและนายหน้าประกันวินาศภัย บมจ. วิริยะประกันภัย) "
        "ครอบคลุมสถาปัตยกรรมระบบที่เปิดใช้งานจริงบน Production (https://agentportal.วิริยะ.com/), "
        "ข้อกำหนดเชิงหน้าที่ทั้งหมด 6 โมดูล (รวม Multi-Branch RBAC, Training Stamp Engine, Flexible Login และ Public Enquiry), "
        "ข้อกำหนดด้านคุณภาพและความมั่นคงปลอดภัย (NFR & SonarQube 0 Issues), สัญญาเชื่อมต่อ RESTful API ทั้ง 20 Controllers และโครงสร้างพื้นฐาน Production"
    )

    add_heading_2(doc, "1.1 นิยาม คำย่อ และคำศัพท์เทคนิค (Definitions & Acronyms)")
    acronyms_headers = ["คำย่อ / ศัพท์เทคนิค", "ความหมายภาษาอังกฤษ", "คำอธิบายเชิงปฏิบัติการในระบบ"]
    acronyms_rows = [
        ["SPA", "Single Page Application", "เว็บแอปพลิเคชันหน้าเดียว พัฒนาด้วย React 18 + Vite + Tailwind CSS สื่อสารแบบ Asynchronous กับ .NET 8 API"],
        ["RESTful API", "Representational State Transfer", "บริการเว็บแบบ JSON ผ่าน HTTPS ครอบคลุม 20 Controllers (~116 Endpoints) บน ASP.NET Core 8"],
        ["JWT", "JSON Web Token", "โทเคนยืนยันตัวตนแบบ Stateless ส่งผ่าน HTTP Header (Authorization: Bearer) เพื่อตรวจสอบสิทธิ์และบทบาท"],
        ["EF Core & Dapper", "Entity Framework Core 8 / Dapper", "ORM หลักสำหรับ Entity & Migration ควบคู่กับ Micro-ORM ความเร็วสูงสำหรับคำสั่ง Query/Search ข้อมูลปริมาณมาก"],
        ["WAL Mode", "Write-Ahead Logging (SQLite)", "โหมดการทำงานของ SQLite 3.40.1 บน Production VM ที่รองรับการอ่านพร้อมกันหลายคำขอโดยไม่ติด Lock ขณะเขียน"],
        ["BLOB", "Binary Large Object", "การจัดเก็บไฟล์รูปถ่ายและสำเนาเอกสารเป็นข้อมูลไบนารีในตาราง `persondocument` ป้องกัน Path Traversal"],
        ["Dynamic RBAC", "Role-Based Access Control", "ระบบควบคุมสิทธิ์ตามบทบาทลำดับชั้น (Superadmin/Admin/Viewer/branch.manager/Applicant) และสิทธิ์รายเมนูแบบ Dynamic 13 เมนู"],
        ["Branch Scope", "Multi-Branch Data Isolation", "กลไกจำกัดขอบเขตข้อมูลระดับสาขา (`BranchScopeHelper`) ที่ตรวจสอบ `admin_users.AllowedBranchIds` จากฐานข้อมูลแบบ Real-Time"],
        ["Training Stamp", "Official Training Pass Stamping", "กระบวนการนำเข้าไฟล์ผลการอบรม Excel ทางการจาก คปภ./ITA Post เพื่อประทับสถานะผ่านการอบรมจริงแยกขาดจากสถานะลงทะเบียน"],
        ["Modulo 11", "Modulus 11 Checksum Algorithm", "สูตรตรวจสอบความถูกต้องทางคณิตศาสตร์ของเลขประจำตัวประชาชน 13 หลักตามมาตรฐานกรมการปกครอง"],
        ["Diff Engine", "Differential Audit Engine", "กลไกเปรียบเทียบความแตกต่างของข้อมูลและบันทึกเฉพาะฟิลด์ที่เปลี่ยนแปลงเป็น JSON Snapshot พร้อม Visual Diff UI"]
    ]
    add_table_data(doc, acronyms_headers, acronyms_rows)

    add_heading_2(doc, "1.2 สถาปัตยกรรมระบบโดยรวม (Modern Decoupled Production Architecture)")
    add_paragraph(doc,
        "ระบบพัฒนาบนสถาปัตยกรรม Modern Decoupled Architecture แยกชั้น Presentation, Application, Data และ Integration ออกจากกันอย่างชัดเจน:"
    )
    add_bullet(doc, "Presentation Tier (Front-End SPA)",
        "พัฒนาด้วย React 18, Vite, Tailwind CSS, Lucide Icons และ SweetAlert2 รองรับ Responsive ทุกอุปกรณ์ แยกหน้าจอเป็น 3 กลุ่มหลัก: Public (`/`, `/enquiry`, `/my-registrations`), Auth (`/login`, `/register`) และ Back-Office (`/admin/*`) พร้อม Component ควบคุมขอบเขตสาขา (Multi-Branch Picker แยกตามภาค 1–6 และ Branch Scope Banner)")
    add_bullet(doc, "Application Tier (Back-End .NET 8 Web API)",
        "พัฒนาด้วย ASP.NET Core 8 Web API (C# .NET 8) ประกอบด้วย 20 Controllers และบริการแกนกลาง ได้แก่ `BranchScopeHelper` (บังคับสิทธิ์สาขา Real-Time), `RoleHierarchy` (ลำดับชั้นสิทธิ์), `TrainingImportService` (นำเข้าและตัดสินผลอบรม), `CitizenIdSecurity` (เข้ารหัส/ถอดรหัส Token สำหรับ Enquiry) และ Auto-Migration/Startup Account Sync ใน `Program.cs`")
    add_bullet(doc, "Data Tier (Hybrid Dual-Database Architecture)",
        "• Production VM: SQLite 3.40.1 (WAL Mode) จัดเก็บที่ `/opt/register_form/dotnet/backend/app.db` (46 ตาราง, 494 คอลัมน์) ให้ความเร็วในการ Query ระดับมิลลิวินาทีและสำรองข้อมูลได้แม่นยำ\n"
        "• Enterprise & Local Standard: รองรับ Microsoft SQL Server 2022/2025 Enterprise Edition ผ่าน EF Core และ Docker Compose (`mssql2025`) ตามมาตรฐานฐานข้อมูลองค์กร")
    add_bullet(doc, "Reverse Proxy & HTTPS Security Tier",
        "Nginx 1.22.1 ทำหน้าที่ Serve ไฟล์ Static ของ React SPA และ Reverse Proxy เส้นทาง `/api/*` ไปยัง Kestrel (`127.0.0.1:5000`) ภายใต้ใบรับรอง SSL/TLS จาก Let's Encrypt (Auto-Renew) ที่โดเมน https://agentportal.วิริยะ.com/")
    add_bullet(doc, "Source Code Control & CI Standard",
        "จัดเก็บซอร์สโค้ดทั้งหมดที่ https://github.com/ednakrabgit/register_form ผ่านการตรวจคุณภาพโค้ดด้วย SonarQube (0 High/Medium Issues)")

    # Section 2: Detailed Functional Requirements
    add_heading_1(doc, "2. ข้อกำหนดเชิงหน้าที่อย่างละเอียด (Detailed Functional Requirements - FR)")
    add_paragraph(doc, "ข้อกำหนดเชิงหน้าที่ของระบบแบ่งออกเป็น 6 โมดูลหลัก ครอบคลุมการทำงานตั้งแต่การตั้งค่า การลงทะเบียน การยืนยันตัวตน การประทับผล การบริหารหลังบ้าน และการเชื่อมโยง คปภ.:")

    # Module 1
    add_heading_2(doc, "2.1 โมดูลควบคุมระบบและตารางเวลา (Module 1: System Schedule & Configuration)")
    add_bullet(doc, "FR-CFG-01: การตั้งเวลาเปิด-ปิดรับสมัคร (Time Windows Engine)",
        "กำหนดช่วงเวลาเปิด-ปิดรับสมัครได้หลายช่วงเวลาผ่าน JSON Array ในตาราง `sys_config` และเรียกดูผ่าน `GET /api/config/system-info` พร้อมรองรับ `POST /api/config/reset-defaults`")
    add_bullet(doc, "FR-CFG-02: หน้านับถอยหลังและแจ้งเตือนระบบปิด (Countdown & Closed View)",
        "เมื่อเวลาปัจจุบันอยู่นอกช่วงเปิดรับสมัคร ระบบ Redirect ไปหน้า `SystemClosed.jsx` แสดงนาฬิกานับถอยหลังสู่รอบถัดไปและประกาศจากบริษัท")
    add_bullet(doc, "FR-CFG-03: ช่วงเวลาเปิด-ปิดรายหลักสูตร (Course Active Schedule Windows)",
        "ตาราง `mst_course_curriculum` และ `mst_course_sub_detail` รองรับฟิลด์ `is_active_frontend`, `is_active_backend`, `start_active_datetime` และ `end_active_datetime` สำหรับเปิด-ปิดการแสดงผลแยกแต่ละหลักสูตรอัตโนมัติ")

    # Module 2
    add_heading_2(doc, "2.2 โมดูลลงทะเบียนผู้สมัคร 6 ขั้นตอน (Module 2: Multi-Step Registration Wizard)")
    reg_fr_headers = ["รหัส FR", "ขั้นตอน / Component", "ข้อกำหนดทางเทคนิคและการทำงาน (Technical Specification)"]
    reg_fr_rows = [
        ["FR-REG-01", "Tab 1: Consent",
         "แสดงนโยบาย PDPA และรับความยินยอมอย่างชัดแจ้ง บันทึก `PdpaConsent=1` พร้อม Timestamp"],
        ["FR-REG-02", "Tab 2: Modulo 11",
         "ตรวจสอบเลขประจำตัวประชาชน 13 หลักด้วยสูตร Modulo 11 แบบ Real-Time ป้องกันเลขสุ่มหรือเลขผิด"],
        ["FR-REG-03", "Tab 2: Smart Auto-Fill",
         "เรียก `GET /api/person/{nationId}` (และ `POST /api/person/refresh-oic/{nationId}`) เพื่อดึงข้อมูลเดิมและโปรไฟล์ คปภ. มากรอกทุก Tab อัตโนมัติ"],
        ["FR-REG-04", "Tab 3: Cascading Address",
         "ที่อยู่ลดหลั่น 4 ระดับ (จังหวัด -> อำเภอ -> ตำบล -> รหัสไปรษณีย์อัตโนมัติ) พร้อมปุ่มคัดลอกที่อยู่ตามบัตรประชาชนไปยังที่อยู่ปัจจุบัน"],
        ["FR-REG-05", "Tab 4: License & Affiliation",
         "เลือกสังกัดภาค/สาขาวิริยะ (รองรับ Referral URL Injection), วุฒิการศึกษา, ประสบการณ์ (M:N), ประเภท/เลขใบอนุญาต (agent/broker) และการขอยกเว้น (`MasterDegreeStatus`)"],
        ["FR-REG-06", "Tab 5: Standard Courses",
         "หลักสูตรขอรับใหม่และต่ออายุ 1–3 (`mst_renew_basic` 11 หลักสูตร): กรองตามประเภทตัวแทน เลือก 1 หลักสูตรและ 1 รอบวัน"],
        ["FR-REG-07", "Tab 5: Renewal 4+ Matrix",
         "หลักสูตรต่ออายุ 4+ (`mst_renew_course` 36 วิชาตาม คปภ., 4 Pillars): คำนวณชั่วโมงสะสมครบ 50 ชั่วโมงแบบ Real-Time พร้อม Collision Detection ป้องกันเวลาชน 100%"],
        ["FR-REG-08", "Tab 6: BLOB Document Upload",
         "อัปโหลดเอกสารผ่าน `POST /api/upload` ตรวจชนิดไฟล์และขนาด แปลงเป็น Binary BLOB บันทึกลงตาราง `persondocument`"],
        ["FR-REG-09", "Tab 6: Atomic Submit & Account Sync",
         "ส่งข้อมูล `POST /api/registration` บันทึกลงตารางใน Domain 1 แบบ Atomic Transaction พร้อมสร้างบัญชี `Applicant` ใน `admin_users` อัตโนมัติหากยังไม่มี (รหัสผ่านเริ่มต้น = 5 หลักท้ายบัตร ปชช.)"]
    ]
    add_table_data(doc, reg_fr_headers, reg_fr_rows)

    # Module 3: Auth & Multi-Branch RBAC
    add_heading_2(doc, "2.3 โมดูลการยืนยันตัวตน สิทธิ์เมนูแบบ Dynamic และขอบเขตสาขา (Module 3: Auth & Multi-Branch RBAC)")
    add_bullet(doc, "FR-AUTH-01: Flexible Multi-Identifier Login (`POST /api/auth/login`)",
        "รองรับการเข้าสู่ระบบด้วย (1) เลขประจำตัวประชาชน 13 หลัก (ตัดขีด `-` และช่องว่างอัตโนมัติ), (2) อีเมล (Case-Insensitive), หรือ (3) Username หากเลขบัตรหรืออีเมลพบในตาราง `person` แต่ยังไม่มีบัญชีใน `admin_users` ระบบจะสร้างบัญชี `Applicant` ให้โดยอัตโนมัติแบบ On-the-Fly")
    add_bullet(doc, "FR-AUTH-02: Default Password Policy (เลข 5 หลักท้ายบัตรประชาชน)",
        "• สำหรับผู้ใช้งานบทบาท `Applicant` ที่ยังไม่เคยเข้าสู่ระบบ (`LastLoginAt == null`) ระบบตรวจสอบและยอมรับรหัสผ่านเริ่มต้นเป็น **เลข 5 หลักท้ายของรหัสบัตรประชาชน** (พร้อมอัปเดต `PasswordHash` และบันทึก `LastLoginAt` เมื่อเข้าสู่ระบบสำเร็จ)\n"
        "• สำหรับบัญชีผู้ใช้ใหม่ทุกประเภทที่สร้างโดยไม่ระบุรหัสผ่านผ่าน `POST /api/users`, `POST /api/auth/register` หรือ `POST /api/registration` (`RegisterRepository.CreateAsync`) ระบบจะกำหนดรหัสผ่านเริ่มต้นเป็นเลข 5 หลักท้ายของ `NationId` โดยอัตโนมัติ\n"
        "• ในขั้นตอน Startup ของระบบ (`Program.cs`) จะรัน Backfill เพื่อซิงค์ข้อมูลจาก `person` ที่ยังไม่มีบัญชีเข้าสู่ `admin_users` จนครบ 100% (ปัจจุบัน 4,444 บัญชี)")
    add_bullet(doc, "FR-AUTH-03: Dynamic Menu & Role Hierarchy (`RoleHierarchy` + `RolesController`)",
        "กำหนดลำดับชั้นสิทธิ์: `Superadmin (100)` > `Admin (50)` > `Custom Roles (30)` > `Viewer (20)` / `branch.manager (20)` > `Applicant (10)` "
        "ป้องกันผู้ใช้ระดับต่ำแก้ไข/สร้าง/ลบบัญชีระดับสูงกว่า และควบคุมการแสดงผลเมนูทั้ง 13 เมนู (`admin_menus`) ตามสิทธิ์ `CanView` / `CanEdit` ในตาราง `admin_role_permissions`")
    add_bullet(doc, "FR-AUTH-04: Multi-Branch Access Control สำหรับ `branch.manager` (`BranchScopeHelper`)",
        "• จัดเก็บรายการรหัสสาขาที่อนุญาตในคอลัมน์ `admin_users.AllowedBranchIds` (รูปแบบ CSV เช่น `12,18,25`)\n"
        "• หน้าจอ `UserManagement.jsx` มี Multi-Branch Picker จัดกลุ่มตามภาค 1–6 (`mst_agent_regions` -> `mst_agent_branches`) สำหรับเลือกได้หลายสาขา\n"
        "• คลาส `BranchScopeHelper` ตรวจสอบสิทธิ์จากฐานข้อมูลแบบ Real-Time ทุกคำขอ API (ไม่พึ่งพา Claim เก่าใน JWT) และทำงานแบบ **Fail-Closed** (หาก `branch.manager` ไม่มีสาขาใน `AllowedBranchIds` จะส่งคืนชุดข้อมูลว่างหรือ HTTP 403)\n"
        "• บังคับขอบเขตสาขาครอบคลุมทุกจุด ได้แก่ `AdminController` (Dashboard Stats, Trainee Training Status, Trainees List/Detail/Documents/File), `ReportsController` (Remarks, Export Excel), `TrainingStampController` (Results), และ `UploadController`")
    add_bullet(doc, "FR-AUTH-05: Profile & Password Management",
        "รองรับการดู/แก้ไขข้อมูลส่วนตัว (`GET/PUT /api/auth/profile`), เปลี่ยนรหัสผ่าน (`PUT /api/auth/change-password`), และการกู้คืนรหัสผ่าน (`POST /api/auth/forgot-password`, `POST /api/auth/reset-password`)")

    # Module 4: Training Stamp & Pass Analytics
    add_heading_2(doc, "2.4 โมดูลนำเข้าผลการอบรม (Stamp ผล) และวิเคราะห์สถานะผ่าน (Module 4: Training Stamp & Analytics)")
    add_bullet(doc, "FR-TRN-01: Excel Import, Preview & Deduplicated Upsert (`TrainingStampController`)",
        "รองรับการดาวน์โหลดไฟล์แม่แบบ (`GET /api/trainingstamp/template`), อัปโหลดพรีวิวตรวจสอบความถูกต้องและตรวจจับข้อมูลคลาดเคลื่อน `is_data_mismatch` (`POST /api/trainingstamp/preview`), "
        "และบันทึกผลจริงแบบ Deduplicated Upsert (`POST /api/trainingstamp/execute`) โดยหากพบผลอบรมซ้ำจะอัปเดตแถวเดิมแทนการสร้างซ้ำ พร้อมอัปเดต `deduction_privilege` ใน `personregistration` และรองรับการซิงค์ข้อมูลที่ยืนยันแล้ว (`POST /api/trainingstamp/sync-verified/{resultId}`)")
    add_bullet(doc, "FR-TRN-02: Decoupled Training Pass Engine (`IsTrainingPassed` & `IsBasicCourseMatch`)",
        "รวมศูนย์ตรรกะการตรวจผลผ่านไว้ที่ `TrainingImportService.IsTrainingPassed` และ `AdminController.IsBasicCourseMatch`: "
        "แยกสถานะยืนยันลงทะเบียน (`confirmed`) ออกจากสถานะผ่านอบรม (`isPassed`) โดยเด็ดขาด และบังคับจับคู่หลักสูตรมาตรฐานให้ตรงทั้งระดับ (ขอรับใหม่ vs ต่ออายุ 1/2/3) และประเภทใบอนุญาต (ตัวแทน vs นายหน้า)")
    add_bullet(doc, "FR-TRN-03: Auto-Merge วิชาที่ผ่านต่อ 4+ เข้าประวัติ 5 ปี",
        "เมื่อนำเข้าผลอบรมที่ผ่านแล้วในหลักสูตรต่ออายุครั้งที่ 4+ (เก็บรายวิชาย่อยใน `trn_training_result.subject_names`) ระบบจะผสานรายวิชาที่ผ่านเข้าสู่ตาราง `persontraining5y` โดยอัตโนมัติ (ปัจจุบัน 7,975 แถว)")
    add_bullet(doc, "FR-TRN-04: Executive Dashboard & Individual Trainee Inspector (`Dashboard.jsx`)",
        "แสดงสรุปยอดผู้สมัครและผลผ่านแบบลำดับชั้น ปี > เดือน > หลักสูตร, สลับมุมมองระหว่างหลักสูตรและรอบอบรม, Tooltip แสดงรายละเอียด, Shortcut Bar, Branch Scope Banner สำหรับ `branch.manager`, และส่วน 'รายละเอียดรายบุคคล' เปรียบเทียบวิชาที่ลงทะเบียนกับผลประทับอบรมจริงเคียงข้างกัน")

    # Module 5: Back-Office, Enquiry & Export
    add_heading_2(doc, "2.5 โมดูลบริหารจัดการหลังบ้าน Public Enquiry และรายงาน (Module 5: Back-Office, Enquiry & Reporting)")
    add_bullet(doc, "FR-ADM-01: Trainee Management & Quick Remark Editing",
        "ค้นหาและกรองผู้สมัคร (`GET /api/admin/trainees`), ดูรายละเอียดครบ 5 แท็บ (`GET /api/admin/trainees/{nationId}/full`), แก้ไขข้อมูล (`PUT /api/admin/trainees/{nationId}`), และบันทึกหมายเหตุ `person.Remark` / `register.remark` (`PUT /api/admin/trainees/{nationId}/remark`) ได้ทั้งจากโหมดดูและโหมดแก้ไข (จำกัดเฉพาะ Superadmin/Admin)")
    add_bullet(doc, "FR-ADM-02: Differential Audit Trail & System Logs",
        "บันทึก Diff ของทุกฟิลด์ที่เปลี่ยนแปลงลง `registrationhistory` / `register_history` แสดงเปรียบเทียบค่าเดิม-ค่าใหม่ในหน้า `AuditLogs.jsx` และเรียกดูไฟล์ Log ระบบผ่าน `SystemLogController`")
    add_bullet(doc, "FR-ADM-03: Public Enquiry Portal with Encrypted Shareable Token (`EnquiryController`)",
        "ให้บริการค้นหาสถานะสาธารณะผ่าน `/enquiry` ด้วยเลขบัตร 13 หลัก หรือลิงก์ Token เข้ารหัสที่สร้างจาก `GET /api/enquiry/encode/{citizenId}` (`CitizenIdSecurity`) โดยแสดงเลขบัตรแบบปกปิดบางส่วน (Masked) และรวมวิชาที่ Stamp ผ่านแล้วพร้อมป้าย `(ผ่านการอบรมแล้ว)` เข้าในรายการประวัติอบรมอย่างแม่นยำ")
    add_bullet(doc, "FR-ADM-04: Master Data CRUD ครบวงจร",
        "รองรับการจัดการข้อมูลหลักผ่านหน้า `MasterDataDashboard.jsx` ได้แก่ จังหวัด/อำเภอ/ตำบล (`LocationController`), ภาค/สาขา (`AgentMasterController`), คำนำหน้า/เพศ/กรุ๊ปเลือด/ศาสนา/บริษัท/พื้นที่ขาย/ความเชี่ยวชาญ (`MasterDataController`), หลักสูตร/หัวข้อย่อย (`CourseCurriculumController`), หลักสูตรมาตรฐาน (`RenewBasicController`), และรอบวัน/Mapping วิชา (`RenewDataController`)")
    add_bullet(doc, "FR-ADM-05: Advanced Export & Remarks Report (`ReportsController`)",
        "ส่งออก Excel (.xlsx) จัดกลุ่มลำดับชั้นตามปี พ.ศ., รูปแบบ LMS Bulk Import, รายงานหมายเหตุ (`GET /api/reports/Remarks`), CSV UTF-8 BOM และ ZIP Archive โดยทุกคำขอต้องส่ง `Authorization: Bearer` Header และถูกกรองตามขอบเขตสาขาของ `branch.manager`")

    # Module 6: OIC Gateway
    add_heading_2(doc, "2.6 โมดูลเชื่อมต่อและบูรณาการข้อมูล คปภ. (Module 6: OIC Gateway Integration)")
    add_bullet(doc, "FR-OIC-01: OIC API Request/Response Logging",
        "บันทึกประวัติการเรียก Web Service คปภ. ทุกครั้งลง `oic_api_request_log` พร้อม Endpoint, Payload, Response, HTTP Status และระยะเวลาประมวลผล")
    add_bullet(doc, "FR-OIC-02: Raw Store & Normalized Agent Profile",
        "จัดเก็บ Raw JSON ลง `oic_raw_api_store` และแปลงเป็นโปรไฟล์พร้อมใช้ใน `oic_agent_profile_store` เพื่อทำ Smart Auto-Fill")
    add_bullet(doc, "FR-OIC-03: Dynamic Field & Value Mapping CRUD (`AdminOicController`)",
        "จัดการกฎการจับคู่ชื่อฟิลด์ (`oic_field_mapping`) และแปลงค่ารหัส (`oic_value_mapping`) ผ่านหน้า Back-Office โดยไม่ต้องแก้ไขซอร์สโค้ด")

    # Section 3: Non-Functional Requirements
    add_heading_1(doc, "3. ข้อกำหนดด้านประสิทธิภาพ ความมั่นคงปลอดภัย และคุณภาพโค้ด (Non-Functional Requirements - NFR)")
    nfr_headers = ["หมวดหมู่ NFR", "รหัสข้อกำหนด", "เกณฑ์มาตรฐานทางเทคนิค (Specification & Target Metrics)"]
    nfr_rows = [
        ["Performance", "NFR-PERF-01", "เวลาตอบสนองของ RESTful API ปกติไม่เกิน 200 มิลลิวินาที และคำสั่งค้นหา/กรองรายชื่อผู้สมัครไม่เกิน 500 มิลลิวินาที"],
        ["Concurrency", "NFR-CONC-01", "SQLite ทำงานใน WAL Mode (PRAGMA journal_mode=WAL; busy_timeout) รองรับ Concurrent Reads ระดับสูงบน Production VM และรองรับการย้ายสู่ SQL Server Enterprise"],
        ["Scalability", "NFR-SCAL-01", "รองรับผู้สมัครใช้งานพร้อมกันไม่น้อยกว่า 1,000 Concurrent Users โดยมีอัตราความสำเร็จของคำขอ ≥ 99.9%"],
        ["Security", "NFR-SEC-01", "การสื่อสารทั้งหมดบังคับ HTTPS (TLS 1.2/1.3) ผ่าน Nginx + Let's Encrypt Auto-Renew และยืนยันตัวตนด้วย JWT Bearer + รหัสผ่าน BCrypt"],
        ["Security", "NFR-SEC-02", "ป้องกัน SQL Injection 100% ด้วย Parameterized Queries (EF Core/Dapper) และป้องกัน Path Traversal ด้วยการเก็บไฟล์เอกสารเป็น Database BLOB"],
        ["Security", "NFR-SEC-03", "บังคับการแยกข้อมูลระดับสาขา (Multi-Branch Isolation) แบบ Real-Time ที่ Backend (`BranchScopeHelper`) และ Fail-Closed เมื่อไม่ระบุสาขา"],
        ["Security", "NFR-SEC-04", "ป้องกันการเปิดเผยเลขบัตรประชาชนใน URL สาธารณะด้วย Encrypted Shareable Token (`CitizenIdSecurity`) และการปกปิดเลขบัตรบางส่วน (Masked ID)"],
        ["Code Quality", "NFR-QUAL-01", "ผ่านการตรวจสอบ Static Analysis ด้วย SonarQube ระดับ 0 High / 0 Medium Issues (จัดการ Promise, Regex Hardening, No Security Hotspots)"],
        ["Accessibility", "NFR-A11Y-01", "องค์ประกอบฟอร์มและปุ่มควบคุมรองรับมาตรฐาน WCAG Accessibility (การผูก `htmlFor`/`id`, Keyboard Navigation และ Responsive Design)"],
        ["Reliability", "NFR-RELI-01", "การลงทะเบียนและนำเข้าผลอบรมทำงานภายใต้ ACID Transaction พร้อม Health Check Endpoint (`/health`) และ Systemd Auto-Restart"]
    ]
    add_table_data(doc, nfr_headers, nfr_rows)

    # Section 4: API Specifications (Actual Live Endpoints)
    add_heading_1(doc, "4. รายละเอียดส่วนต่อประสานโปรแกรม (RESTful API Contracts — 20 Controllers)")
    add_paragraph(doc,
        "ระบบ Back-End ให้บริการ RESTful API บน ASP.NET Core 8 รวมทั้งสิ้น 20 Controllers (~116 Endpoints) โดยสรุป Endpoint หลักที่ใช้งานจริงในระบบปัจจุบันดังนี้:"
    )

    api_headers = ["หมวด / Controller", "HTTP & API Route", "สิทธิ์เข้าถึง", "คำอธิบายการทำงานหลัก"]
    api_rows = [
        ["System Health & Config", "GET /health\nGET /api/config/system-info\nGET, PUT /api/config", "Public / Admin",
         "ตรวจสอบสถานะระบบ, ช่วงเวลาเปิด-ปิดรับสมัคร (Time Windows) และแก้ไขค่าตั้งค่าระบบ"],
        ["Authentication", "POST /api/auth/login\nPOST /api/auth/register\nGET /api/auth/me", "Public / Auth",
         "เข้าสู่ระบบด้วยเลขบัตร ปชช./Email/Username (รองรับ Default 5 หลักท้าย), สมัครสมาชิก และดึงสิทธิ์เมนูตาม Role"],
        ["Profile & Password", "GET, PUT /api/auth/profile\nPUT /api/auth/change-password\nPOST /api/auth/forgot-password", "Authenticated",
         "จัดการข้อมูลส่วนตัว เปลี่ยนรหัสผ่าน และขอรีเซ็ตรหัสผ่าน"],
        ["Registration & Upload", "GET /api/person/{nationId}\nPOST /api/person/refresh-oic/{nationId}\nPOST /api/registration\nPOST /api/upload", "Public / Auth",
         "Smart Auto-Fill จาก DB/คปภ., บันทึกใบสมัคร 6 ขั้นตอนแบบ Transaction + สร้างบัญชี Applicant อัตโนมัติ, อัปโหลดเอกสาร BLOB"],
        ["Public Enquiry", "GET /api/enquiry/encode/{citizenId}\nGET /api/enquiry/{citizenIdOrCode}", "Public",
         "สร้างลิงก์ Token เข้ารหัส และตรวจสอบสถานะการสมัคร/ประวัติผ่านอบรมจริงแบบปกปิดเลขบัตร"],
        ["Admin Dashboard & Trainees", "GET /api/admin/dashboard-stats\nGET /api/admin/trainee-training-status\nGET /api/admin/trainees\nGET /api/admin/trainees/{nationId}/full", "Admin / Viewer /\nbranch.manager",
         "สถิติ Dashboard ลำดับชั้น, สืบค้นผลผ่านรายบุคคล, รายชื่อและรายละเอียดผู้สมัคร (บังคับ Branch Scope สำหรับ branch.manager)"],
        ["Trainee Edit, Remark & Docs", "PUT /api/admin/trainees/{nationId}\nPUT /api/admin/trainees/{nationId}/remark\nGET /api/admin/trainees/{nationId}/documents\nGET /api/admin/documents/{id}/file", "Admin (Edit) /\nScoped Viewer (Read)",
         "แก้ไขข้อมูลผู้สมัคร/หมายเหตุพร้อม Audit Diff และเปิดดูไฟล์เอกสาร BLOB ตามขอบเขตสาขา"],
        ["Training Stamp Import", "GET /api/trainingstamp/template\nPOST /api/trainingstamp/preview\nPOST /api/trainingstamp/execute\nGET /api/trainingstamp/results\nPOST /api/trainingstamp/sync-verified/{resultId}", "Admin (Import) /\nbranch.manager (View)",
         "ดาวน์โหลดแม่แบบ, พรีวิว, ประทับผลอบรม Excel คปภ./ITA Post แบบ Upsert, ดูผลประทับ (Scoped) และซิงค์ข้อมูลยืนยัน"],
        ["Reports & Export", "GET /api/reports/Remarks\nPOST /api/reports/export", "Admin / Viewer /\nbranch.manager",
         "รายงานหมายเหตุผู้สมัคร และส่งออก Excel (จัดกลุ่ม พ.ศ. / LMS Bulk), CSV UTF-8 BOM, ZIP ตามขอบเขตสาขา"],
        ["Users & RBAC Roles", "GET, POST, PUT, DELETE /api/users\nPATCH /api/users/{id}/toggle-status\nGET, POST, PUT, DELETE /api/roles\nGET, POST, PUT, DELETE /api/roles/menus", "Superadmin / Admin",
         "จัดการบัญชีผู้ใช้ (รวม `AllowedBranchIds` และ Default 5-digit password), จัดการบทบาท 7 Roles และ Dynamic Menus 13 เมนู"],
        ["Master Data & OIC", "/api/location/* | /api/agentmaster/*\n/api/masterdata/* | /api/coursecurriculum/*\n/api/renewbasic/* | /api/renewdata/*\n/api/admin/oic/*", "Public (Read) /\nAdmin (CRUD)",
         "จัดการจังหวัด/อำเภอ/ตำบล, ภาค/สาขา, 36 วิชา คปภ., รอบวันอบรม, กฎ Field/Value Mapping คปภ."],
        ["Audit & System Logs", "GET /api/auditlog\nGET /api/auditlog/register/{registerId}\nGET /api/systemlog/files", "Superadmin / Admin",
         "ตรวจสอบประวัติการแก้ไขข้อมูลแบบ Visual Diff และดาวน์โหลด/ดู Log ระบบหลังบ้าน"]
    ]
    add_table_data(doc, api_headers, api_rows)

    # Section 5: Deployment & Infrastructure
    add_heading_1(doc, "5. โครงสร้างพื้นฐานและการติดตั้งใช้งานจริง (Production Deployment & Infrastructure)")
    add_paragraph(doc,
        "ระบบถูกออกแบบให้รองรับการทำงานทั้งบน Production Cloud VM ที่เปิดให้บริการจริงอยู่ในปัจจุบัน และสภาพแวดล้อม Local Docker / Enterprise SQL Server:"
    )

    add_heading_2(doc, "5.1 สถาปัตยกรรม Production ปัจจุบัน (Live Google Compute Engine VM)")
    infra_headers = ["องค์ประกอบ (Component)", "รายละเอียดการติดตั้งจริง (Live Production Specification)"]
    infra_rows = [
        ["Domain & Public Endpoint", "https://agentportal.วิริยะ.com/ (Punycode: https://agentportal.xn--z3cbl2brb.com) | Static IP: 34.29.162.204"],
        ["Cloud Compute Node", "Google Compute Engine VM `free-tier-vm` (Zone: us-central1-a) | OS: Debian GNU/Linux 12 (Bookworm)"],
        ["Web Server & TLS", "Nginx 1.22.1 Serve React Static Build (`/opt/register_form/dotnet/frontend/dist`) + Reverse Proxy `/api/*` -> `127.0.0.1:5000` | SSL/TLS: Let's Encrypt Auto-Renew"],
        ["Application Runtime", "Native ASP.NET Core 8.0 (`viriyah-backend.service` ควบคุมด้วย systemd พร้อม Auto-Restart และ Health Check `/health`)"],
        ["Production Database", "SQLite 3.40.1 (WAL Mode) ที่ `/opt/register_form/dotnet/backend/app.db` (46 ตาราง, 494 คอลัมน์) พร้อมสคริปต์ตรวจสอบ Integrity (`PRAGMA integrity_check`) และ Backup ก่อน Deploy ทุกครั้ง"],
        ["Deployment Pipeline", "Deploy ผ่าน Git Pull + `dotnet publish` / `npm run build` + Sync/Backup Database + Restart `viriyah-backend.service` และตรวจ `/health`"]
    ]
    add_table_data(doc, infra_headers, infra_rows)

    add_heading_2(doc, "5.2 การติดตั้งแบบ Containerization และมาตรฐานองค์กร (Docker Compose & Enterprise SQL Server)")
    add_bullet(doc, "Local Development & UAT (`docker-compose.yml`)",
        "ประกอบด้วย 3 Containers หลัก: `dotnet-frontend` (React/Vite + Nginx), `dotnet-backend` (ASP.NET Core 8 Web API bind-mount `app.db`), และ `mssql2025` (Microsoft SQL Server 2025 สำหรับการทดสอบและซิงค์มาตรฐานองค์กร)")
    add_bullet(doc, "Enterprise On-Premise / High-Scale Option",
        "สามารถสลับ Connection String ใน `appsettings.json` ไปยัง Microsoft SQL Server 2022/2025 Enterprise Cluster (8+ Cores, 32 GB RAM, NVMe RAID 10, TDE Encryption) ได้ทันทีโดยไม่ต้องปรับแก้ Business Logic")

    # Save Document
    out_path = r"c:\Users\ednak\OneDrive\Desktop\datamangement\www\register_form\dotnet\document\2_System_Requirements_Specification_SRS.docx"
    doc.save(out_path)
    print(f"SRS generated successfully at: {out_path}")


if __name__ == "__main__":
    build_srs()
