# -*- coding: utf-8 -*-
"""
Generate Comprehensive Database Architecture and Data Dictionary Document for Viriyah Insurance Registration System.
Includes 6 High-Resolution Architecture Diagrams and Complete Entity Relationships Specification.
Output: 3_Database_Architecture_and_Data_Dictionary.docx
Updated: December 2026 (v5.0 — 47 Tables, 520 Columns, Live PRD Schema Sync)
"""

import os
import json
from docx.shared import Inches, Pt, RGBColor
from doc_helper import (
    create_document, add_cover_header, add_heading_1, add_heading_2, add_heading_3,
    add_paragraph, add_bullet, add_callout, add_table_data, add_diagram_picture
)

DIAGRAMS_DIR = r"c:\Users\ednak\OneDrive\Desktop\datamangement\www\register_form\dotnet\document\diagrams"

DOMAIN_MAPPING = {
    "Domain 1: Core Person & Registration (ระบบผู้สมัครและการลงทะเบียน)": [
        "person", "personregistration", "personaddress", "personaffiliation",
        "personlicense", "personcourse", "persontraining5y", "personother",
        "personothersalesarea", "personothercompanies", "personotherspecialty",
        "persondocument", "registrationhistory"
    ],
    "Domain 2: Master Data & Geographic (ข้อมูลหลักและภูมิศาสตร์)": [
        "mst_provinces", "mst_districts", "mst_sub_districts", "mst_agent_regions",
        "mst_agent_branches", "mst_titles", "mst_gender", "mst_blood",
        "mst_religion", "mst_territories", "mst_companies", "mst_expertises"
    ],
    "Domain 3: Curriculum, Training Results & Attendance (หลักสูตร ผลประทับอบรม และเช็คอินเข้าห้องอบรม)": [
        "mst_renew_pillars", "mst_renew_course", "mst_renew_basic", "mst_renew_dates",
        "mst_renew_other", "mst_course_curriculum", "mst_course_sub_detail", "trn_training_result",
        "trn_attendance_checkin"
    ],
    "Domain 4: OIC Gateway Integration (การเชื่อมโยงระบบ คปภ.)": [
        "oic_api_request_log", "oic_raw_api_store", "oic_agent_profile_store",
        "oic_field_mapping", "oic_value_mapping"
    ],
    "Domain 5: Security & Administration (ผู้ใช้งาน สิทธิ์หลายสาขา และการตั้งค่าระบบ)": [
        "admin_users", "admin_roles", "admin_menus", "admin_role_permissions", "sys_config"
    ],
    "Domain 6: Legacy & System History (ตารางเดิมและประวัติการย้ายระบบ)": [
        "register", "register_history", "__EFMigrationsHistory"
    ]
}

DOMAIN_DIAGRAM_MAP = {
    "Domain 1: Core Person & Registration (ระบบผู้สมัครและการลงทะเบียน)": (
        os.path.join(DIAGRAMS_DIR, "diagram_domain1_person.png"),
        "รูปที่ 2: แผนผังความสัมพันธ์ข้อมูลบุคคลและรายการลงทะเบียน (Domain 1: Core Person & Registration ERD)"
    ),
    "Domain 2: Master Data & Geographic (ข้อมูลหลักและภูมิศาสตร์)": (
        os.path.join(DIAGRAMS_DIR, "diagram_domain2_master.png"),
        "รูปที่ 3: แผนผังโครงสร้างข้อมูลหลัก ภูมิศาสตร์ และขอบเขตสาขา (Domain 2: Master Geographic & Corporate Hierarchy)"
    ),
    "Domain 3: Curriculum, Training Results & Attendance (หลักสูตร ผลประทับอบรม และเช็คอินเข้าห้องอบรม)": (
        os.path.join(DIAGRAMS_DIR, "diagram_domain3_course.png"),
        "รูปที่ 4: แผนผังโครงสร้างหลักสูตร 36 รายวิชา 4 Pillars ผลประทับอบรม และการเช็คอินเข้าห้องอบรม (Domain 3)"
    ),
    "Domain 4: OIC Gateway Integration (การเชื่อมโยงระบบ คปภ.)": (
        os.path.join(DIAGRAMS_DIR, "diagram_domain4_oic.png"),
        "รูปที่ 5: แผนผังกระบวนการเชื่อมโยงและแปลงข้อมูลระบบ คปภ. (Domain 4: OIC Gateway Data Pipeline & Normalization)"
    ),
    "Domain 5: Security & Administration (ผู้ใช้งาน สิทธิ์หลายสาขา และการตั้งค่าระบบ)": (
        os.path.join(DIAGRAMS_DIR, "diagram_domain5_security.png"),
        "รูปที่ 6: แผนผังโครงสร้างสิทธิ์แบบ Dynamic RBAC, Multi-Branch Scope (branch.manager) และการตั้งค่าระบบ (Domain 5)"
    )
}

TABLE_DESCRIPTIONS = {
    "person": "ตารางข้อมูลส่วนบุคคลหลักของผู้สมัคร (Single Source of Truth) จัดเก็บเลขบัตรประชาชน 13 หลัก ชื่อ-นามสกุล วันเกิด เพศ ศาสนา กรุ๊ปเลือด ช่องทางติดต่อ และหมายเหตุเฉพาะบุคคล (Remark)",
    "personregistration": "ตารางบันทึกการทำรายการลงทะเบียนในแต่ละรอบ เก็บสถานะยินยอม PDPA เวลาสมัคร สถานะยืนยันใบสมัคร (confirmed — แยกขาดจากสถานะผ่านอบรม) และสิทธิลดหย่อน (deduction_privilege)",
    "personaddress": "ตารางที่อยู่ของผู้สมัคร แยกตามประเภทที่อยู่ (ที่อยู่ตามบัตรประชาชน และที่อยู่ปัจจุบัน) เชื่อมโยงรหัสจังหวัด อำเภอ ตำบล",
    "personaffiliation": "ตารางข้อมูลการสังกัดภาคและสาขาของวิริยะประกันภัย (ใช้ในการกรองขอบเขตสาขาของ branch.manager), วุฒิการศึกษา และรหัสตัวแทน 5 หลัก",
    "personlicense": "ตารางข้อมูลใบอนุญาตตัวแทน/นายหน้าประกันวินาศภัย เลขที่ใบอนุญาต 10 หลัก วันหมดอายุ ประเภทใบอนุญาต และสิทธิการขอยกเว้น",
    "personcourse": "ตารางวิชาและหลักสูตรที่ผู้สมัครเลือกลงทะเบียน เชื่อมโยงกับรอบวันจัดอบรมและหมวดวิชา (Pillars) เพื่อเทียบกับผลผ่านจริงใน trn_training_result",
    "persontraining5y": "ตารางประวัติการอบรมย้อนหลัง 5 ปี (23,929 แถว) สำหรับคำนวณแถบชั่วโมงสะสม 50 ชม. (4 Pillars), รับ Auto-Merge รายวิชาที่ Stamp ผ่านต่อ 4+ และรับการ Stamp จากเครื่องมือเคลียร์ 1/2 วิชา",
    "personother": "ตารางข้อมูลประสบการณ์การทำงาน อาชีพปัจจุบัน ตำแหน่งงาน ประวัติการเป็นตัวแทน และข้อมูลการขับขี่ยานพาหนะ",
    "personothersalesarea": "ตารางความสัมพันธ์ Many-to-Many เชื่อมโยงผู้สมัครกับพื้นที่/ภูมิภาคการขายที่เลือกดำเนินการ",
    "personothercompanies": "ตารางความสัมพันธ์ Many-to-Many บันทึกรายชื่อบริษัทประกันวินาศภัยอื่นที่ผู้สมัครเคยร่วมงาน",
    "personotherspecialty": "ตารางความสัมพันธ์ Many-to-Many บันทึกสาขาความเชี่ยวชาญพิเศษของตัวแทน (เช่น ประกันภัยรถยนต์, ประกันอัคคีภัย, สินไหม)",
    "persondocument": "ตารางจัดเก็บไฟล์เอกสารและภาพถ่ายหลักฐาน (3,934 รายการ) โดยเอกสารใหม่เก็บ Public URL บน Google Cloud Storage (`gs://iptc-register/uploads/{YYYY}/{MM}/...`) ในฟิลด์ FilePath หลังบีบอัด ≤ 500 KB และหมุนภาพอัตโนมัติด้วย Tesseract OCR พร้อมรองรับ Legacy Binary BLOB ใน FileData",
    "registrationhistory": "ตาราง Audit Trail บันทึกประวัติการแก้ไขข้อมูลผู้สมัครและ Profile Merge แบบ JSON Snapshot ระบุฟิลด์ที่เปลี่ยน ผู้แก้ไข เวลา และ IP Address",
    "mst_provinces": "ตาราง Master ข้อมูลจังหวัด 77 จังหวัดทั่วประเทศไทย พร้อมชื่อภาษาไทยและภาษาอังกฤษ",
    "mst_districts": "ตาราง Master ข้อมูลอำเภอ/เขต 928 แห่ง เชื่อมโยงกับรหัสจังหวัด",
    "mst_sub_districts": "ตาราง Master ข้อมูลตำบล/แขวง 7,442 แห่ง พร้อมรหัสไปรษณีย์ 5 หลัก เชื่อมโยงกับรหัสอำเภอ",
    "mst_agent_regions": "ตาราง Master ข้อมูลภาคการตลาดของ บมจ. วิริยะประกันภัย (ภาค 1 – ภาค 6) ใช้จัดกลุ่มในฟอร์มสมัครและ Multi-Branch Picker",
    "mst_agent_branches": "ตาราง Master ข้อมูลสาขาและศูนย์ปฏิบัติการของวิริยะประกันภัย (42 สาขา, 21 คอลัมน์) เชื่อมโยงภาคการตลาด พร้อมคอลัมน์ที่อยู่เต็ม รหัสสาขา เบอร์โทร และแฟกซ์ (14 คอลัมน์ใหม่) สำหรับแสดงการ์ดติดต่อสาขาและควบคุมสิทธิ์ branch.manager (41 บัญชี)",
    "mst_titles": "ตาราง Master คำนำหน้านามภาษาไทย (นาย, นาง, นางสาว ฯลฯ)",
    "mst_gender": "ตาราง Master ข้อมูลเพศ (ชาย, หญิง)",
    "mst_blood": "ตาราง Master ข้อมูลกรุ๊ปเลือด (A, B, AB, O)",
    "mst_religion": "ตาราง Master ข้อมูลศาสนา (พุทธ, คริสต์, อิสลาม, อื่นๆ)",
    "mst_territories": "ตาราง Master ข้อมูลภูมิภาคและพื้นที่การขายในประเทศไทย",
    "mst_companies": "ตาราง Master รายชื่อบริษัทประกันวินาศภัยในประเทศไทย",
    "mst_expertises": "ตาราง Master ความเชี่ยวชาญพิเศษทางด้านการประกันวินาศภัย",
    "mst_renew_pillars": "ตาราง Master 4 หมวดวิชาหลัก (4 Pillars) ตามเกณฑ์หลักสูตรต่ออายุครั้งที่ 4 เป็นต้นไปของ คปภ.",
    "mst_renew_course": "ตาราง Master รายวิชาอบรมตามประกาศ คปภ. ล่าสุด จำนวน 36 รายวิชา พร้อมจำนวนชั่วโมงและคอลัมน์หมายเหตุ (note)",
    "mst_renew_basic": "ตาราง Master หลักสูตรมาตรฐาน (11 หลักสูตร) สำหรับขอรับใบอนุญาตใหม่ และขอต่ออายุครั้งที่ 1, 2, 3 แยกตามประเภทตัวแทน/นายหน้า",
    "mst_renew_dates": "ตาราง Master กำหนดการรอบวันและเวลาจัดอบรม (38 รอบ) ทั้งรอบเช้าและรอบบ่าย",
    "mst_renew_other": "ตาราง Junction เชื่อมโยงรายวิชาต่ออายุ 4+ (Pillar) เข้ากับรอบวันเวลาจัดอบรมและลำดับการแสดงผล (82 รายการ)",
    "mst_course_curriculum": "ตาราง Master โครงสร้างหลักสูตรตามประกาศ คปภ. (80 รายการ) รองรับการเปิด-ปิดแสดงผลตามช่วงวันเวลา (`start/end_active_datetime`)",
    "mst_course_sub_detail": "ตาราง Master หัวข้อย่อยและรายละเอียดเนื้อหาวิชาในแต่ละหลักสูตร (114 รายการ) รองรับช่วงเวลาเปิด-ปิดอัตโนมัติ",
    "trn_training_result": "ตารางผลการฝึกอบรมทางการที่นำเข้า (Stamp ผล) จากไฟล์ Excel คปภ./ITA Post (19,082 แถว) เก็บสถานะผ่าน/ไม่ผ่าน, รายวิชาย่อย (`subject_names`), สิทธิลดหย่อน, และข้อมูลตรวจเทียบ `verified_*` รองรับการยืนยันรายวิชาเคส 1/2 วิชาผ่าน `/admin/data-tools`",
    "trn_attendance_checkin": "ตารางบันทึกการเช็คอินเข้าห้องอบรมจริง (NEW — 12 คอลัมน์) รองรับทั้งการสแกน Encrypted QR Code, เครื่องยิงบาร์โค้ด และ Admin 1-Click Checkbox / Batch Check-in ผูก Unique Index `(nation_id, session_key)` ครอบคลุมครบ 103 รอบลงทะเบียนจริง",
    "oic_api_request_log": "ตารางบันทึก Transaction Log การเรียกใช้งาน Web Service กับระบบ คปภ. บันทึก Endpoint, Payload, Response และเวลาประมวลผล",
    "oic_raw_api_store": "ตารางจัดเก็บ Raw JSON Response ที่ได้รับจาก คปภ. ก่อนทำการแปลงข้อมูล",
    "oic_agent_profile_store": "ตารางโปรไฟล์ตัวแทนที่แปลงข้อมูลแล้ว (Normalized Store) สำหรับนำไปใช้ในฟังก์ชัน Smart Auto-Fill",
    "oic_field_mapping": "ตารางกำหนดกฎการแปลงชื่อฟิลด์จาก API คปภ. ให้ตรงกับคอลัมน์ในฐานข้อมูล (จัดการ CRUD ได้ผ่านหน้า Back-Office)",
    "oic_value_mapping": "ตารางกำหนดกฎการแปลงค่ารหัสข้อมูล (Code Mapping) เช่น ประเภทตัวแทน หรือรหัสสถานะ",
    "admin_users": "ตารางบัญชีผู้ใช้งานทั้งหมดในระบบ (4,485 บัญชี รวม 41 branch.manager) รองรับ Login ด้วย NationId/Email/Username (Filtered Unique), รหัสผ่าน PBKDF2-HMAC-SHA512 (Default = 5 หลักท้ายบัตร ปชช.), `LastLoginAt`, และขอบเขตหลายสาขา `AllowedBranchIds`",
    "admin_roles": "ตารางบทบาทผู้ใช้งานระบบ (7 บทบาท รวม 5 System Roles: Superadmin, Admin, Viewer, branch.manager, Applicant และ Custom Roles)",
    "admin_menus": "ตารางโครงสร้างเมนูระบบแบบ Dynamic (15 เมนู แยกหมวด Admin และ Applicant รวมถึง `attendance` ใบลงชื่อ/QR Check-in และ `data_tools` เคลียร์ผล 1/2 & ข้อมูลซ้ำ)",
    "admin_role_permissions": "ตารางสิทธิ์การเข้าถึงเมนู (`CanView`, `CanEdit`) ของแต่ละบทบาท (105 รายการ = 7 บทบาท x 15 เมนู ผูก Unique `RoleId` + `MenuKey`)",
    "sys_config": "ตารางเก็บการตั้งค่าระบบ ช่วงเวลาเปิด-ปิดรับสมัคร (Time Windows JSON Array) และสถานะออนไลน์",
    "register": "ตาราง Flat Record แบบ Backward Compatibility (รวมคอลัมน์ `master_degree_status` และ `remark`) ซิงค์คู่ขนานกับโครงสร้าง 3NF",
    "register_history": "ตารางบันทึกประวัติการแก้ไขข้อมูลผู้สมัครคู่ขนานกับ `register`",
    "__EFMigrationsHistory": "ตารางระบบของ Entity Framework Core บันทึกประวัติการรัน Database Migration"
}

COLUMN_DESCRIPTIONS = {
    "Id": "รหัส Primary Key ประจำตาราง (Auto Identity)",
    "id": "รหัส Primary Key ประจำตาราง (Auto Identity)",
    "NationId": "เลขประจำตัวประชาชน 13 หลัก (Primary Key / Filtered Unique / Foreign Key)",
    "nation_id": "เลขประจำตัวประชาชน 13 หลัก (Foreign Key / Indexed)",
    "TitleTh": "คำนำหน้านามภาษาไทย",
    "FirstNameTh": "ชื่อจริงภาษาไทย",
    "LastNameTh": "นามสกุลภาษาไทย",
    "BirthDate": "วันเดือนปีเกิด",
    "GenderId": "รหัสเพศ (เชื่อมโยง mst_gender)",
    "BloodGroupId": "รหัสกรุ๊ปเลือด (เชื่อมโยง mst_blood)",
    "ReligionId": "รหัสศาสนา (เชื่อมโยง mst_religion)",
    "PhoneOtp": "หมายเลขโทรศัพท์มือถือสำหรับติดต่อ",
    "EmailAlt": "ที่อยู่อีเมลสำหรับแจ้งเตือนและเชื่อมโยงบัญชีผู้ใช้",
    "Remark": "หมายเหตุเพิ่มเติมเฉพาะบุคคล (แก้ไขได้โดย Superadmin/Admin พร้อมบันทึก Audit Log)",
    "remark": "หมายเหตุเพิ่มเติมของรายการสมัคร",
    "CreatedAt": "วันและเวลาที่บันทึกข้อมูล",
    "UpdatedAt": "วันและเวลาที่แก้ไขข้อมูลล่าสุด",
    "AddressType": "ประเภทที่อยู่ (id_card = ตามบัตรประชาชน, current = ปัจจุบัน)",
    "HouseNo": "บ้านเลขที่",
    "Moo": "หมู่ที่",
    "Soi": "ตรอก/ซอย",
    "Road": "ถนน",
    "ProvinceId": "รหัสจังหวัด (เชื่อมโยง mst_provinces)",
    "DistrictId": "รหัสอำเภอ (เชื่อมโยง mst_districts)",
    "SubDistrictId": "รหัสตำบล (เชื่อมโยง mst_sub_districts)",
    "Postcode": "รหัสไปรษณีย์ 5 หลัก",
    "BranchId": "รหัสสาขาของวิริยะประกันภัย (เชื่อมโยง mst_agent_branches และใช้กรองสิทธิ์ branch.manager)",
    "RegionId": "รหัสภาคการตลาดของวิริยะประกันภัย (เชื่อมโยง mst_agent_regions)",
    "EducationLevel": "ระดับการศึกษาสูงสุด",
    "InstitutionName": "ชื่อสถาบันการศึกษา",
    "Major": "สาขาวิชาที่สำเร็จการศึกษา",
    "ViriyahCode": "รหัสตัวแทนหรือรหัสพนักงานวิริยะประกันภัย (5 หลัก)",
    "LicenseNo": "เลขที่ใบอนุญาตตัวแทน/นายหน้าประกันวินาศภัย (10 หลัก)",
    "LicenseExpiry": "วันหมดอายุของใบอนุญาต",
    "LicenseType": "ประเภทใบอนุญาต (agent = ตัวแทน, broker = นายหน้า)",
    "CourseId": "รหัสหลักสูตรการอบรม (เชื่อมโยง mst_renew_course หรือ mst_renew_basic)",
    "CourseName": "ชื่อหลักสูตรการอบรม",
    "TrainingDate": "วันและเวลาที่จัดอบรม",
    "FileData": "ข้อมูลไฟล์เอกสารไบนารี (Legacy Binary BLOB Fallback)",
    "FilePath": "Public URL บน Google Cloud Storage (`gs://iptc-register/uploads/{YYYY}/{MM}/...`) หรือ Path ไฟล์เอกสาร",
    "DocumentType": "ประเภทเอกสาร (photo, id_card, house_reg, education, license, exempt)",
    "UploadedAt": "วันและเวลาที่อัปโหลดไฟล์เอกสาร",
    "FileName": "ชื่อไฟล์เอกสารพร้อมนามสกุล",
    "ContentType": "ประเภทเนื้อหาไฟล์ (MIME Type เช่น image/jpeg, image/png, application/pdf)",
    "FileSize": "ขนาดของไฟล์ (Bytes — บีบอัด ≤ 500 KB สำหรับภาพถ่าย)",
    "DocType": "ประเภทของเอกสาร (photo, id_card, house_reg, education, license, exempt)",
    "ConfigKey": "คีย์ชื่อการตั้งค่าระบบ",
    "ConfigValue": "ค่าของการตั้งค่าระบบ (เช่น JSON Time Windows)",
    "Action": "การกระทำที่ดำเนินการ (Create, Update, Delete, Merge)",
    "ChangedFields": "ข้อมูลฟิลด์ที่มีการเปลี่ยนแปลงในรูปแบบ JSON",
    "ChangedBy": "ชื่อหรือรหัสผู้ใช้งานที่ทำการแก้ไขข้อมูล",
    "IpAddress": "หมายเลข IP Address ของผู้แก้ไขข้อมูล",
    "Username": "ชื่อบัญชีผู้ใช้งาน (ใช้ Login คู่กับ NationId และ Email)",
    "PasswordHash": "รหัสผ่านที่เข้ารหัส PBKDF2-HMAC-SHA512 ผ่าน `PasswordSecurityHelper` (รหัสเริ่มต้น = เลข 5 หลักท้ายบัตร ปชช.)",
    "Role": "รหัสบทบาทผู้ใช้งาน (เชื่อมโยง admin_roles.RoleCode เช่น Superadmin, Admin, Viewer, branch.manager, Applicant)",
    "RoleCode": "รหัสบทบาทมาตรฐานแบบไม่ซ้ำ (Unique RoleCode)",
    "RoleName": "ชื่อบทบาทภาษาไทยสำหรับแสดงผลในหน้าจอ",
    "IsSystem": "ระบุว่าเป็นบทบาทระบบที่ห้ามลบ (1=System Role, 0=Custom Role)",
    "IsActive": "สถานะการเปิดใช้งานบัญชี (1=ใช้งานได้, 0=ระงับการใช้งาน)",
    "Email": "อีเมลผู้ใช้งาน (Filtered Unique Index — ใช้ Login แบบ Case-Insensitive)",
    "FullName": "ชื่อ-นามสกุลผู้ใช้งาน",
    "Phone": "เบอร์โทรศัพท์ติดต่อผู้ใช้งาน",
    "LastLoginAt": "วันและเวลาที่เข้าสู่ระบบครั้งล่าสุด (NULL = ยังไม่เคยล็อกอิน ใช้ตรวจสอบสิทธิ์รหัสเริ่มต้น 5 หลักท้ายสำหรับ Applicant)",
    "AllowedBranchIds": "รายการรหัสสาขาที่อนุญาตให้เข้าดูข้อมูล (CSV เช่น '12,18' สำหรับบทบาท branch.manager — บังคับผ่าน BranchScopeHelper)",
    "MenuKey": "คีย์อ้างอิงเมนูแบบไม่ซ้ำ (Unique เช่น dashboard, trainees, training_import, reports)",
    "MenuName": "ชื่อเมนูภาษาไทย/อังกฤษที่แสดงบนแถบนำทาง",
    "Category": "กลุ่มเมนู (Admin หรือ Applicant)",
    "Path": "เส้นทาง URL ปลายทางของเมนู (รองรับ External URL เช่นหน้า /enquiry/)",
    "SortOrder": "ลำดับการเรียงแสดงผลเมนู",
    "CanView": "สิทธิ์เข้าดูเมนูและข้อมูล (1=อนุญาต, 0=ไม่อนุญาต)",
    "CanEdit": "สิทธิ์แก้ไขและจัดการข้อมูลในเมนู (1=อนุญาต, 0=ไม่อนุญาต)",
    "confirmed": "สถานะยืนยันการส่งใบสมัคร (1=ยืนยันสมัครแล้ว — แยกขาดจากสถานะผ่านการอบรม)",
    "deduction_privilege": "สิทธิลดหย่อนชั่วโมงอบรม (อัปเดตอัตโนมัติเมื่อ Stamp ผลการอบรม)",
    "master_degree_status": "สถานะการยื่นขอยกเว้นการอบรมด้วยวุฒิปริญญาโท",
    "note": "คำอธิบายหรือหมายเหตุเพิ่มเติมประจำรายวิชาอบรมตามประกาศ คปภ.",
    "is_active_frontend": "เปิด/ปิดการแสดงผลหลักสูตรในหน้าลงทะเบียนสาธารณะ (1=เปิด, 0=ปิด)",
    "is_active_backend": "เปิด/ปิดการแสดงผลหลักสูตรในระบบหลังบ้าน (1=เปิด, 0=ปิด)",
    "start_active_datetime": "วันเวลาเริ่มต้นการเปิดใช้งานหลักสูตรอัตโนมัติ",
    "end_active_datetime": "วันเวลาสิ้นสุดการเปิดใช้งานหลักสูตรอัตโนมัติ",
    "training_course_code": "รหัสหลักสูตรจากไฟล์ผลอบรม คปภ./ITA Post",
    "training_course_name": "ชื่อหลักสูตรที่ประทับผลอบรม",
    "training_date_display": "วันที่อบรมที่แสดงผลตามรายงานทางการ",
    "training_status": "ผลการอบรมจริงจากไฟล์ Stamp (เช่น 'ผ่านการอบรม' / 'ไม่ผ่าน' — แหล่งข้อมูลหลักตัดสินสถานะผ่าน)",
    "subject_names": "รายชื่อรายวิชาย่อยที่ผ่านการอบรมในหลักสูตรต่ออายุ 4+ (ใช้ Auto-Merge เข้า persontraining5y)",
    "stamp_date": "วันเวลาที่เจ้าหน้าที่นำเข้าและประทับผลการอบรม",
    "import_file_name": "ชื่อไฟล์ Excel ต้นทางที่ใช้นำเข้าผลการอบรม",
    "is_data_mismatch": "สถานะตรวจพบข้อมูลชื่อหรือเลขใบอนุญาตในไฟล์ผลอบรมไม่ตรงกับข้อมูลในระบบ",
    "score_percent": "คะแนนสอบคิดเป็นร้อยละ (%)",
    "progress_percent": "ความคืบหน้าการเข้าเรียนคิดเป็นร้อยละ (%)",
    # 14 New Contact & Address Columns on mst_agent_branches
    "branch_code": "รหัสสาขาทางการของ บมจ. วิริยะประกันภัย (ใช้ระบุสาขา 42 แห่ง)",
    "department_name": "ชื่อฝ่าย/แผนกที่สังกัดของสาขา",
    "work_group": "ชื่อกลุ่มงาน/ภาคปฏิบัติการ",
    "house_no": "เลขที่ตั้งสำนักงานสาขา",
    "building_name": "ชื่ออาคาร/สถานที่ตั้งสำนักงานสาขา",
    "soi": "ซอยที่ตั้งสำนักงานสาขา",
    "road": "ถนนที่ตั้งสำนักงานสาขา",
    "village": "หมู่บ้าน/แขวงย่อยที่ตั้งสำนักงานสาขา",
    "sub_district": "ตำบล/แขวงที่ตั้งสำนักงานสาขา",
    "district": "อำเภอ/เขตที่ตั้งสำนักงานสาขา",
    "province": "จังหวัดที่ตั้งสำนักงานสาขา",
    "postcode": "รหัสไปรษณีย์ 5 หลักของสำนักงานสาขา",
    "phone": "หมายเลขโทรศัพท์ติดต่อสำนักงานสาขา",
    "fax": "หมายเลขโทรสาร (Fax) ของสำนักงานสาขา",
    # 12 Columns on trn_attendance_checkin
    "course_id": "รหัสหลักสูตรมาตรฐาน (`mst_renew_basic.id`) สำหรับรอบขอรับ/ต่อ 1–3",
    "course_date_id": "รหัสรอบวันจัดอบรม (`mst_renew_dates.id`)",
    "renew_other_id": "รหัสรอบรายวิชาต่ออายุ 4+ (`mst_renew_other.id` ครบ 82 รอบ)",
    "session_key": "คีย์เฉพาะของรอบการอบรม (เช่น `basic:{courseId}:{dateId}` หรือ `renew4:{renewOtherId}` — Unique คู่กับ `nation_id`)",
    "session_label": "ชื่อรอบและวันที่จัดอบรมสำหรับแสดงบนใบเซ็นชื่อและประวัติเช็คอิน",
    "branch_id": "รหัสสาขาต้นสังกัดของผู้เข้าอบรมขณะเช็คอิน (`mst_agent_branches.id`)",
    "checked_in_at": "วันและเวลาที่ผู้เข้าอบรมเช็คอินเข้าห้องอบรมจริง (Asia/Bangkok)",
    "checked_in_by": "ชื่อบัญชีเจ้าหน้าที่/ผู้จัดการสาขาที่ทำรายการเช็คอิน",
    "method": "วิธีการเช็คอิน (`qr` = สแกน QR Code, `manual` = เช็คอินรายบุคคล/Checkbox, `batch` = เช็คอินแบบกลุ่ม)"
}

# Exhaustive Relationships Specifications (41 Relations)
MASTER_RELATIONS = [
    # Core Person Relations
    ["REL-01", "person (NationId)", "personregistration (NationId)", "1 : N", "CASCADE / NO ACTION",
     "ผู้สมัคร 1 คน สามารถมีประวัติการลงทะเบียนได้หลายรอบการอบรม (confirmed แยกจากผลผ่าน)",
     "SELECT * FROM person p JOIN personregistration pr ON p.NationId = pr.NationId"],
    ["REL-02", "person (NationId)", "personaddress (NationId)", "1 : N", "CASCADE / CASCADE",
     "ผู้สมัคร 1 คน มีที่อยู่ 2 ประเภท ('id_card' และ 'current')",
     "SELECT * FROM person p JOIN personaddress pa ON p.NationId = pa.NationId WHERE pa.AddressType = 'id_card'"],
    ["REL-03", "person (NationId)", "personaffiliation (NationId)", "1 : 1", "CASCADE / CASCADE",
     "ผู้สมัคร 1 คน มีข้อมูลสังกัดภาค/สาขาและวุฒิการศึกษา 1 ชุด (ใช้กรองสิทธิ์ branch.manager)",
     "SELECT * FROM person p JOIN personaffiliation paf ON p.NationId = paf.NationId"],
    ["REL-04", "person (NationId)", "personlicense (NationId)", "1 : 1", "CASCADE / CASCADE",
     "ผู้สมัคร 1 คน มีข้อมูลใบอนุญาตเดิมและการขอยกเว้น 1 ชุด",
     "SELECT * FROM person p JOIN personlicense pl ON p.NationId = pl.NationId"],
    ["REL-05", "person (NationId)", "personcourse (NationId)", "1 : N", "CASCADE / CASCADE",
     "ผู้สมัคร 1 คน เลือกลงทะเบียนได้หลายวิชา (หลักสูตรมาตรฐาน หรือ 4 Pillars 50 ชม.)",
     "SELECT * FROM person p JOIN personcourse pc ON p.NationId = pc.NationId"],
    ["REL-06", "person (NationId)", "persontraining5y (NationId)", "1 : N", "CASCADE / CASCADE",
     "ผู้สมัคร 1 คน บันทึกประวัติอบรม 5 ปี และรับ Auto-Merge วิชาที่ Stamp ผ่านต่อ 4+",
     "SELECT * FROM person p JOIN persontraining5y pt ON p.NationId = pt.NationId"],
    ["REL-07", "person (NationId)", "personother (NationId)", "1 : 1", "CASCADE / CASCADE",
     "ผู้สมัคร 1 คน มีข้อมูลประสบการณ์และการทำงานอื่น 1 ชุด",
     "SELECT * FROM person p JOIN personother po ON p.NationId = po.NationId"],
    ["REL-08", "person (NationId)", "persondocument (NationId)", "1 : N", "CASCADE / CASCADE",
     "ผู้สมัคร 1 คน อัปโหลดไฟล์เอกสารหลักฐานลงฐานข้อมูล BLOB ได้หลายไฟล์",
     "SELECT * FROM person p JOIN persondocument pd ON p.NationId = pd.NationId WHERE pd.DocType = 'photo'"],
    ["REL-09", "person (NationId)", "registrationhistory (NationId)", "1 : N", "NO ACTION / CASCADE",
     "บันทึกประวัติการแก้ไขข้อมูล (Audit Trail Diff) ของผู้สมัครแต่ละคน",
     "SELECT * FROM registrationhistory rh WHERE rh.NationId = @NationId ORDER BY rh.CreatedAt DESC"],
    ["REL-10", "person (NationId)", "trn_training_result (nation_id)", "1 : N", "NO ACTION / CASCADE",
     "ผู้สมัคร 1 คน มีผลการประทับอบรมจากไฟล์ Excel คปภ./ITA Post ได้หลายหลักสูตร",
     "SELECT * FROM person p JOIN trn_training_result tr ON p.NationId = tr.nation_id"],

    # Experience Junction Relations
    ["REL-11", "personother (Id)", "personothersalesarea (PersonOtherId)", "1 : N", "CASCADE / CASCADE",
     "ประสบการณ์ผู้สมัคร 1 คน สามารถเลือกพื้นที่การขายได้หลายแห่ง",
     "SELECT * FROM personothersalesarea pos JOIN mst_territories t ON pos.TerritoryId = t.id"],
    ["REL-12", "personother (Id)", "personothercompanies (PersonOtherId)", "1 : N", "CASCADE / CASCADE",
     "ประสบการณ์ผู้สมัคร 1 คน สามารถระบุบริษัทประกันอื่นที่เคยร่วมงานได้หลายบริษัท",
     "SELECT * FROM personothercompanies poc JOIN mst_companies c ON poc.CompanyId = c.id"],
    ["REL-13", "personother (Id)", "personotherspecialty (PersonOtherId)", "1 : N", "CASCADE / CASCADE",
     "ประสบการณ์ผู้สมัคร 1 คน สามารถระบุความเชี่ยวชาญพิเศษได้หลายด้าน",
     "SELECT * FROM personotherspecialty pos JOIN mst_expertises e ON pos.ExpertiseId = e.id"],

    # Master Geographic & Corporate Relations
    ["REL-14", "mst_provinces (province_id)", "mst_districts (province_id)", "1 : N", "RESTRICT / CASCADE",
     "จังหวัด 1 จังหวัด ประกอบด้วยอำเภอหลายอำเภอ (Cascading 1 -> 2)",
     "SELECT * FROM mst_provinces p JOIN mst_districts d ON p.province_id = d.province_id"],
    ["REL-15", "mst_districts (district_id)", "mst_sub_districts (district_id)", "1 : N", "RESTRICT / CASCADE",
     "อำเภอ 1 อำเภอ ประกอบด้วยตำบลหลายตำบล พร้อมรหัสไปรษณีย์ (Cascading 2 -> 3)",
     "SELECT * FROM mst_districts d JOIN mst_sub_districts sd ON d.district_id = sd.district_id"],
    ["REL-16", "mst_provinces (province_id)", "personaddress (ProvinceId)", "1 : N", "NO ACTION / CASCADE",
     "เชื่อมโยงรหัสจังหวัดในที่อยู่ผู้สมัคร เข้ากับชื่อจังหวัดทางการในตาราง Master",
     "SELECT pa.*, p.province_thai FROM personaddress pa JOIN mst_provinces p ON pa.ProvinceId = p.province_id"],
    ["REL-17", "mst_districts (district_id)", "personaddress (DistrictId)", "1 : N", "NO ACTION / CASCADE",
     "เชื่อมโยงรหัสอำเภอในที่อยู่ผู้สมัคร เข้ากับชื่ออำเภอทางการในตาราง Master",
     "SELECT pa.*, d.district_thai FROM personaddress pa JOIN mst_districts d ON pa.DistrictId = d.district_id"],
    ["REL-18", "mst_sub_districts (sub_district_id)", "personaddress (SubDistrictId)", "1 : N", "NO ACTION / CASCADE",
     "เชื่อมโยงรหัสตำบลในที่อยู่ผู้สมัคร เข้ากับชื่อตำบลและรหัสไปรษณีย์",
     "SELECT pa.*, sd.sub_district_thai, sd.zip_code FROM personaddress pa JOIN mst_sub_districts sd ON pa.SubDistrictId = sd.sub_district_id"],
    ["REL-19", "mst_agent_regions (id)", "mst_agent_branches (region_id)", "1 : N", "RESTRICT / CASCADE",
     "ภาคการตลาด 1 ภาค (ภาค 1–6) ประกอบด้วยสาขาและศูนย์ปฏิบัติการหลายแห่ง (รวม 42 สาขาพร้อมที่อยู่/เบอร์โทร/แฟกซ์)",
     "SELECT * FROM mst_agent_regions r JOIN mst_agent_branches b ON r.id = b.region_id"],
    ["REL-20", "mst_agent_branches (id)", "personaffiliation (BranchId)", "1 : N", "NO ACTION / CASCADE",
     "เชื่อมโยงสังกัดสาขาของผู้สมัคร เข้ากับรายชื่อสาขาทางการของ บมจ. วิริยะประกันภัย",
     "SELECT paf.*, b.name AS BranchName FROM personaffiliation paf JOIN mst_agent_branches b ON paf.BranchId = b.id"],

    # Demographic Master Lookups
    ["REL-21", "mst_titles (id)", "person (TitleId / TitleTh)", "1 : N", "NO ACTION / CASCADE",
     "คำนำหน้านามมาตรฐาน (นาย, นาง, นางสาว ฯลฯ) กำหนดให้แก่ผู้สมัคร",
     "SELECT p.*, t.title_th FROM person p JOIN mst_titles t ON p.TitleId = t.id"],
    ["REL-22", "mst_gender (id)", "person (GenderId)", "1 : N", "NO ACTION / CASCADE",
     "รหัสเพศมาตรฐาน (ชาย, หญิง) กำหนดให้แก่ผู้สมัคร",
     "SELECT p.*, g.name AS GenderName FROM person p JOIN mst_gender g ON p.GenderId = g.id"],
    ["REL-23", "mst_blood (id)", "person (BloodGroupId)", "1 : N", "NO ACTION / CASCADE",
     "รหัสกรุ๊ปเลือดมาตรฐาน (A, B, AB, O) กำหนดให้แก่ผู้สมัคร",
     "SELECT p.*, b.name AS BloodName FROM person p JOIN mst_blood b ON p.BloodGroupId = b.id"],
    ["REL-24", "mst_religion (id)", "person (ReligionId)", "1 : N", "NO ACTION / CASCADE",
     "รหัสศาสนามาตรฐาน กำหนดให้แก่ผู้สมัคร",
     "SELECT p.*, r.name AS ReligionName FROM person p JOIN mst_religion r ON p.ReligionId = r.id"],

    # Curriculum & 4 Pillars Matrix Relations
    ["REL-25", "mst_renew_pillars (id)", "mst_renew_course (pillar_id)", "1 : N", "RESTRICT / CASCADE",
     "หมวดวิชาหลัก 4 Pillars เชื่อมโยงรายวิชาอบรม คปภ. ทั้งหมด 36 รายวิชา",
     "SELECT * FROM mst_renew_pillars p JOIN mst_renew_course c ON p.id = c.pillar_id"],
    ["REL-26", "mst_renew_pillars (id)", "mst_renew_basic (pillar_id)", "1 : N", "NO ACTION / CASCADE",
     "หมวดวิชาเชื่อมโยงกับหลักสูตรมาตรฐาน (ขอรับใหม่ / ต่อ 1–3)",
     "SELECT * FROM mst_renew_pillars p JOIN mst_renew_basic b ON p.id = b.pillar_id"],
    ["REL-27", "mst_renew_course (id)", "mst_renew_other (course_id)", "1 : N", "CASCADE / CASCADE",
     "รายวิชาอบรม 1 วิชา สามารถเปิดจัดอบรมได้หลายรอบวันเวลา (Junction Table)",
     "SELECT * FROM mst_renew_course c JOIN mst_renew_other ro ON c.id = ro.course_id"],
    ["REL-28", "mst_renew_dates (id)", "mst_renew_other (date_id)", "1 : N", "CASCADE / CASCADE",
     "รอบวันเวลาจัดอบรม 1 รอบ สามารถจัดการเรียนการสอนได้หลายวิชาพร้อมกัน",
     "SELECT * FROM mst_renew_dates d JOIN mst_renew_other ro ON d.id = ro.date_id"],
    ["REL-29", "mst_renew_course (id)", "personcourse (CourseId)", "1 : N", "NO ACTION / CASCADE",
     "เชื่อมโยงวิชาที่ผู้สมัครเลือกลงทะเบียน เข้ากับข้อมูลวิชาและจำนวนชั่วโมงใน Master",
     "SELECT pc.*, c.name, c.hours FROM personcourse pc JOIN mst_renew_course c ON pc.CourseId = c.id"],
    ["REL-30", "mst_renew_dates (id)", "personcourse (TrainingDate)", "1 : N", "NO ACTION / CASCADE",
     "เชื่อมโยงรอบวันเวลาจัดอบรม เข้ากับวิชาที่ผู้สมัครเลือกลงทะเบียน",
     "SELECT pc.*, d.course_date, d.start_time, d.end_time FROM personcourse pc JOIN mst_renew_dates d ON pc.TrainingDate = d.course_date"],
    ["REL-31", "mst_course_curriculum (id)", "mst_course_sub_detail (curriculum_id)", "1 : N", "CASCADE / CASCADE",
     "รหัสหลักสูตรประกาศ คปภ. 1 หลักสูตร ประกอบด้วยหัวข้อย่อยหลายหัวข้อ (รองรับ active datetime)",
     "SELECT * FROM mst_course_curriculum cc JOIN mst_course_sub_detail csd ON cc.id = csd.curriculum_id"],
    ["REL-32", "personregistration (Id)", "trn_training_result (person_registration_id)", "1 : N", "NO ACTION / CASCADE",
     "รายการลงทะเบียนแต่ละรอบ เชื่อมโยงกับผลประทับอบรมทางการ (ใช้ IsTrainingPassed & IsBasicCourseMatch)",
     "SELECT pr.*, tr.training_status, tr.subject_names FROM personregistration pr JOIN trn_training_result tr ON pr.Id = tr.person_registration_id"],

    # OIC Gateway Integration Relations
    ["REL-33", "oic_api_request_log (id)", "oic_raw_api_store (request_log_id)", "1 : 1", "CASCADE / CASCADE",
     "Log การยิง Web Service คปภ. เชื่อมโยงกับ Raw JSON Payload ที่บันทึก",
     "SELECT * FROM oic_api_request_log l JOIN oic_raw_api_store r ON l.id = r.request_log_id"],
    ["REL-34", "oic_raw_api_store (id)", "oic_agent_profile_store (raw_store_id)", "1 : 1", "CASCADE / CASCADE",
     "ข้อมูล Raw JSON 1 ชุด ทำการแปลง (Parse) สู่ตาราง Agent Profile 1 ระเบียน",
     "SELECT * FROM oic_raw_api_store r JOIN oic_agent_profile_store p ON r.id = p.raw_store_id"],

    # Security & Multi-Branch RBAC Relations
    ["REL-35", "admin_roles (Id)", "admin_role_permissions (RoleId)", "1 : N", "CASCADE / CASCADE",
     "บทบาทผู้ใช้งาน 1 บทบาท ประกอบด้วยสิทธิ์การเข้าถึงเมนูหลายเมนู (CanView, CanEdit)",
     "SELECT * FROM admin_roles r JOIN admin_role_permissions rp ON r.Id = rp.RoleId"],
    ["REL-36", "admin_menus (MenuKey)", "admin_role_permissions (MenuKey)", "1 : N", "CASCADE / CASCADE",
     "เมนูระบบแบบ Dynamic 1 เมนู (15 เมนู รวม attendance และ data_tools) สามารถกำหนดสิทธิ์ให้หลายบทบาทเข้าถึงได้",
     "SELECT * FROM admin_menus m JOIN admin_role_permissions rp ON m.MenuKey = rp.MenuKey"],
    ["REL-37", "admin_roles (RoleCode)", "admin_users (Role)", "1 : N", "NO ACTION / CASCADE",
     "บทบาท 1 บทบาท (Superadmin/Admin/Viewer/branch.manager/Applicant) กำหนดให้ผู้ใช้งานได้หลายคน",
     "SELECT u.*, r.RoleName FROM admin_users u JOIN admin_roles r ON u.Role = r.RoleCode"],
    ["REL-38", "mst_agent_branches (id)", "admin_users (AllowedBranchIds)", "N : M (CSV)", "APP ENFORCED",
     "ความสัมพันธ์ขอบเขตหลายสาขาสำหรับบทบาท branch.manager 41 บัญชี (บังคับ Real-Time ผ่าน BranchScopeHelper แบบ Fail-Closed)",
     "SELECT paf.* FROM personaffiliation paf WHERE paf.BranchId IN (@AllowedBranchIds)"],
    ["REL-39", "person (NationId)", "admin_users (NationId)", "1 : 1 (Logical)", "AUTO-SYNC",
     "เชื่อมโยงตัวตนผู้สมัครเข้ากับบัญชีเข้าสู่ระบบ Applicant (PBKDF2-SHA512 + Default Password 5 หลักท้ายบัตร ปชช.)",
     "SELECT p.FirstNameTh, u.Username, u.LastLoginAt FROM person p LEFT JOIN admin_users u ON p.NationId = u.NationId"],
    ["REL-40", "person (NationId)", "trn_attendance_checkin (nation_id)", "1 : N", "NO ACTION / UNIQUE",
     "ผู้สมัคร 1 คน เช็คอินเข้าห้องอบรมได้หลายรอบ (Unique ต่อคู่ nation_id + session_key ครบ 103 รอบ)",
     "SELECT p.FirstNameTh, c.session_label, c.method, c.checked_in_at FROM person p JOIN trn_attendance_checkin c ON p.NationId = c.nation_id"],
    ["REL-41", "mst_agent_branches (id)", "trn_attendance_checkin (branch_id)", "1 : N", "NO ACTION / SCOPED",
     "บันทึกสาขาต้นสังกัดของรายการเช็คอินแต่ละรายการ เพื่อกรองใบเซ็นชื่อและรายงานตามสิทธิ์ 42 สาขา",
     "SELECT c.*, b.name AS BranchName, b.phone FROM trn_attendance_checkin c LEFT JOIN mst_agent_branches b ON c.branch_id = b.id"]
]


def build_database_doc():
    doc = create_document()

    # Load Live Refreshed Schema Dump
    schema_dump_path = r"c:\Users\ednak\OneDrive\Desktop\datamangement\www\register_form\dotnet\document\schema_dump.json"
    with open(schema_dump_path, encoding='utf-8') as f:
        schema_data = json.load(f)

    total_tables = len(schema_data)
    total_cols = sum(len(v["columns"]) for v in schema_data.values())
    person_cnt = schema_data.get("person", {}).get("row_count", 0)
    users_cnt = schema_data.get("admin_users", {}).get("row_count", 0)
    reg_cnt = schema_data.get("personregistration", {}).get("row_count", 0)
    stamp_cnt = schema_data.get("trn_training_result", {}).get("row_count", 0)
    course_cnt = schema_data.get("mst_renew_course", {}).get("row_count", 0)
    branch_cnt = schema_data.get("mst_agent_branches", {}).get("row_count", 0)
    roles_cnt = schema_data.get("admin_roles", {}).get("row_count", 0)
    menus_cnt = schema_data.get("admin_menus", {}).get("row_count", 0)

    # 1. Header & Metadata
    add_cover_header(
        doc,
        doc_title_th="สรุปโครงสร้างฐานข้อมูล แผนผังความสัมพันธ์ และพจนานุกรมข้อมูลฉบับสมบูรณ์\n(Database Architecture, Detailed ER Diagrams & Data Dictionary)",
        doc_title_en=f"Viriyah Insurance Agent & Broker License Registration System — 3NF Normalized Schema, 6 Functional Domains, 6 High-Resolution ER Diagrams, {len(MASTER_RELATIONS)} Entity Relations & {total_tables} Tables ({total_cols} Columns) Data Dictionary",
        doc_type="DATABASE ARCHITECTURE & RELATIONSHIP SPECIFICATION",
        version="5.0",
        date_str="4 ธันวาคม 2569"
    )

    # Section 1: Overview
    add_heading_1(doc, "1. ภาพรวมสถาปัตยกรรมฐานข้อมูล (Database Architecture Overview)")
    add_paragraph(doc,
        f"เอกสารฉบับปรับปรุงเวอร์ชัน 5.0 นี้สรุปโครงสร้างสถาปัตยกรรมฐานข้อมูลเชิงสัมพันธ์ระดับองค์รวม (Comprehensive Entity Relationship Architecture) "
        f"ของระบบ Viriyah Agent Portal (ระบบลงทะเบียนขอรับและขอต่ออายุใบอนุญาตตัวแทนและนายหน้าประกันวินาศภัย บมจ. วิริยะประกันภัย) "
        f"โดยซิงค์ข้อมูลตรงตามฐานข้อมูล Production จริงล่าสุด ณ วันที่ 4 ธันวาคม 2569 ครอบคลุมโครงสร้าง 3NF ทั้ง {total_tables} ตาราง {total_cols} คอลัมน์, "
        f"แผนผัง ER ความละเอียดสูง 6 แผนผัง, ความสัมพันธ์ระหว่างตาราง {len(MASTER_RELATIONS)} รายการ, ตารางและคอลัมน์ใหม่ล่าสุด "
        f"(`trn_attendance_checkin` 12 คอลัมน์, คอลัมน์ที่อยู่/เบอร์โทร/แฟกซ์ 14 คอลัมน์ใน `mst_agent_branches`, URL เอกสาร GCS ใน `persondocument.FilePath`, "
        f"รหัสผ่าน PBKDF2-HMAC-SHA512 ใน `admin_users`, และดัชนีประสิทธิภาพ 7 ตัวใหม่สำหรับ Export & Attendance) พร้อมพจนานุกรมข้อมูลฉบับสมบูรณ์ทุกคอลัมน์"
    )

    add_callout(doc, "สถาปัตยกรรมฐานข้อมูลจริง คลังไฟล์ GCS และการสำรองข้อมูลนอกเครื่อง (Production & Cloud DR)",
        f"1. ฐานข้อมูล Production ปัจจุบัน: SQLite 3.40.1 (WAL Mode) บน Google Compute Engine VM (`https://agentportal.วิริยะ.com/`) ที่ `/opt/register_form/dotnet/backend/app.db` (ผู้สมัคร {person_cnt:,} ราย, บัญชีผู้ใช้ {users_cnt:,} บัญชี, รายการลงทะเบียน {reg_cnt:,} แถว, ผลประทับอบรม {stamp_cnt:,} แถว, ประวัติ 5 ปี {schema_data.get('persontraining5y', {}).get('row_count', 0):,} แถว, เอกสาร GCS {schema_data.get('persondocument', {}).get('row_count', 0):,} รายการ)\n"
        "2. คลังภาพเอกสารบนคลาวด์: Google Cloud Storage (`gs://iptc-register/uploads/{YYYY}/{MM}/...`) บีบอัด ≤ 500 KB ด้วย SkiaSharp + หมุนภาพอัตโนมัติด้วย Tesseract OCR 5.3.0\n"
        "3. Off-Site Automated Backup: สำรองฐานข้อมูล SQLite รายวันแบบ WAL-safe (`sqlite3 .backup` + `integrity_check` + `gzip -9`) ขึ้น Private GCS Bucket (`gs://viriyah-register-backups-86010b3e`, Retention 30 วัน) พร้อมลบไฟล์ Backup เก่าบน VM อัตโนมัติ\n"
        "4. มาตรฐานองค์กร Enterprise & Git Repository: รองรับ Microsoft SQL Server 2022/2025 Enterprise Edition และควบคุมเวอร์ชันที่ https://github.com/ednakrabgit/register_form",
        "info")

    add_heading_2(doc, "1.1 การเปรียบเทียบสถาปัตยกรรม (Legacy Flat vs Modern Normalized Schema)")
    arch_comp_headers = ["เกณฑ์การเปรียบเทียบ", "สถาปัตยกรรมเดิม (Legacy Flat Schema)", "สถาปัตยกรรมปัจจุบัน (Modern 3NF Schema v5.0)"]
    arch_comp_rows = [
        ["โครงสร้างตาราง (Table Structure)",
         "ใช้ตารางเดี่ยว `register` รวมทุกฟิลด์เข้าด้วยกันกว่า 109 คอลัมน์ ทั้งข้อมูลส่วนตัว ที่อยู่ 2 ชุด ใบอนุญาต และวิชา",
         f"แยกตามโดเมนธุรกิจ {total_tables} ตาราง ({total_cols} คอลัมน์) เช่น person, personaddress, personlicense, personcourse, trn_training_result, trn_attendance_checkin อย่างชัดเจน"],
        ["ความซ้ำซ้อนและการทำความสะอาดข้อมูล",
         "มีข้อมูลชื่อ/อีเมล/เลขใบอนุญาตซ้ำซ้อนและ Placeholder License จากไฟล์เดิม",
         "ผูก `NationId` ใน `person` + Filtered Unique ใน `admin_users` (PBKDF2-SHA512) พร้อมเครื่องมือ Data Deduplication & Transactional Profile Merge รวมครบ 12 ตารางลูก"],
        ["การตัดสินผลอบรมและชั่วโมง 5 ปี",
         "เคยผูกสถานะผ่านกับฟิลด์ `confirmed` และไม่ทราบชั่วโมงสะสม 5 ปีแยก 4 Pillars",
         f"แยกขาดชัดเจน: สถานะผ่านตัดสินจาก `trn_training_result` ({stamp_cnt:,} แถว) + เคลียร์ 1/2 วิชา + `persontraining5y` ({schema_data.get('persontraining5y', {}).get('row_count', 0):,} แถว) คำนวณแถบ 50 ชม."],
        ["การควบคุมสิทธิ์ระดับสาขาและเช็คอิน",
         "ไม่มีระบบแบ่งขอบเขตสาขา ข้อมูลติดต่อสาขา หรือตารางบันทึกการเช็คอินเข้าห้องอบรม",
         f"Dynamic RBAC ({menus_cnt} เมนู) + `AllowedBranchIds` สำหรับ 41 บัญชี `branch.manager` ครอบคลุม {branch_cnt} สาขา (+14 คอลัมน์ที่อยู่/โทร/แฟกซ์) + ตาราง `trn_attendance_checkin`"],
        ["การจัดเก็บไฟล์เอกสารและการสำรองข้อมูล",
         "เก็บไฟล์บน Disk เดียวกับ Server เสี่ยงไฟล์ใหญ่/กลับหัว และไม่มี Off-Site Backup",
         "เก็บบน GCS (`gs://iptc-register`) บีบอัด ≤ 500 KB + OCR Auto-Rotate (รองรับ Legacy BLOB) และสำรอง SQLite รายวันขึ้น Private GCS เก็บ 30 วัน"]
    ]
    add_table_data(doc, arch_comp_headers, arch_comp_rows)

    add_heading_2(doc, "1.2 สถิติภาพรวมฐานข้อมูลปัจจุบัน (Live Production Database Metrics)")
    add_bullet(doc, "จำนวนตารางและคอลัมน์ทั้งหมด", f"{total_tables} ตาราง / {total_cols} คอลัมน์ (เพิ่มขึ้น +1 ตาราง `trn_attendance_checkin` และ +26 คอลัมน์จากเวอร์ชัน 4.0)")
    add_bullet(doc, "ข้อมูลผู้สมัครและบัญชีผู้ใช้งาน", f"ผู้สมัคร {person_cnt:,} ราย (`person`), บัญชีเข้าสู่ระบบ {users_cnt:,} บัญชี (`admin_users` — PBKDF2-HMAC-SHA512 ครบ 100%, รวม 41 บัญชี `branch.manager`), รายการลงทะเบียน {reg_cnt:,} รายการ (`personregistration`)")
    add_bullet(doc, "ข้อมูลผลการอบรม ประวัติ 5 ปี และเอกสาร GCS", f"ผลการประทับอบรม {stamp_cnt:,} แถว (`trn_training_result`), ประวัติอบรมย้อนหลัง 5 ปี {schema_data.get('persontraining5y', {}).get('row_count', 0):,} แถว (`persontraining5y`), เอกสาร/ภาพถ่าย GCS {schema_data.get('persondocument', {}).get('row_count', 0):,} รายการ (`persondocument`)")
    add_bullet(doc, "ข้อมูลหลักสูตรและสาขาวิริยะ", f"รายวิชาต่ออายุ คปภ. {course_cnt} วิชา (`mst_renew_course`), หลักสูตรมาตรฐาน {schema_data.get('mst_renew_basic', {}).get('row_count', 0)} หลักสูตร, รอบวันอบรม {schema_data.get('mst_renew_dates', {}).get('row_count', 0)} รอบ, Junction ต่อ 4+ {schema_data.get('mst_renew_other', {}).get('row_count', 0)} รอบ (รวม 103 รอบลงทะเบียนจริง), ภาค 6 ภาค / สาขา {branch_cnt} สาขา (21 คอลัมน์)")
    add_bullet(doc, "ข้อมูลสิทธิ์และเมนูระบบ", f"บทบาท {roles_cnt} บทบาท (รวม 5 System Roles และ `branch.manager`), เมนู Dynamic {menus_cnt} เมนู (เพิ่ม `attendance` และ `data_tools`), สิทธิ์รายเมนู {schema_data.get('admin_role_permissions', {}).get('row_count', 0)} รายการ")
    add_bullet(doc, "ฐานข้อมูลที่อยู่ประเทศไทย", "77 จังหวัด, 928 อำเภอ, และ 7,442 ตำบล/แขวง พร้อมรหัสไปรษณีย์ครบถ้วนทั่วประเทศ")

    # Section 2: 6 Functional Domains
    add_heading_1(doc, "2. การแบ่งกลุ่มตารางตาม 6 โดเมนหน้าที่ (6 Functional Domains Architecture)")
    add_paragraph(doc, "โครงสร้างฐานข้อมูลของระบบแบ่งออกเป็น 6 กลุ่มโดเมนหลักตามภาระหน้าที่และความรับผิดชอบทางธุรกิจ:")

    domain_summary_headers = ["โดเมนหน้าที่ (Domain)", "จำนวนตาราง", "หน้าที่หลักทางธุรกิจ", "ตารางสำคัญและการอัปเดตล่าสุด"]
    domain_summary_rows = [
        ["Domain 1: Core Person & Registration", "13 ตาราง", "ข้อมูลผู้สมัคร, ที่อยู่, สังกัดสาขา, ใบอนุญาต, วิชา, เอกสาร GCS/BLOB, ประวัติ 5 ปี และ Audit Diff", f"person (+Remark), personregistration, persontraining5y ({schema_data.get('persontraining5y', {}).get('row_count', 0):,}), persondocument ({schema_data.get('persondocument', {}).get('row_count', 0):,} GCS)"],
        ["Domain 2: Master Data & Geographic", "12 ตาราง", f"คลังข้อมูลภูมิศาสตร์ 4 ระดับ และ Master องค์กร (6 ภาค {branch_cnt} สาขา พร้อมที่อยู่/โทร/แฟกซ์)", f"mst_provinces, mst_districts, mst_sub_districts, mst_agent_branches ({branch_cnt}, +14 contact cols)"],
        ["Domain 3: Curriculum, Stamp & Attendance", "9 ตาราง", "โครงสร้าง 4 Pillars, 36 รายวิชา คปภ., รอบวันอบรม, ผลประทับอบรม และเช็คอินเข้าห้องอบรม", f"mst_renew_course (36), trn_training_result ({stamp_cnt:,}), trn_attendance_checkin (NEW — QR/Admin Check-in)"],
        ["Domain 4: OIC Gateway Integration", "5 ตาราง", "บันทึก Log การเรียก API, จัดเก็บ Raw JSON, แมปฟิลด์/ค่า และ Profile Cache สำหรับ Auto-Fill", "oic_api_request_log, oic_raw_api_store, oic_agent_profile_store, oic_field_mapping"],
        ["Domain 5: Security & Administration", "5 ตาราง", f"บัญชีผู้ใช้ ({users_cnt:,} PBKDF2-SHA512), Dynamic RBAC ({roles_cnt} Roles / {menus_cnt} Menus), ขอบเขตหลายสาขา และตั้งค่าระบบ", f"admin_users (+AllowedBranchIds), admin_roles (+branch.manager), admin_menus ({menus_cnt}), admin_role_permissions ({schema_data.get('admin_role_permissions', {}).get('row_count', 0)})"],
        ["Domain 6: Legacy & System History", "3 ตาราง", "ตาราง Flat Record แบบ Backward Compatibility และประวัติ Database Migration", "register (+master_degree_status, renew_other, past_training_5y), register_history, __EFMigrationsHistory"]
    ]
    add_table_data(doc, domain_summary_headers, domain_summary_rows)

    # Section 3: ER Diagrams & Unified Relational Architecture
    add_heading_1(doc, "3. แผนผังความสัมพันธ์เอนทิตีระดับองค์รวม (Comprehensive Entity Relationship Architecture)")
    add_paragraph(doc,
        "แผนผังความสัมพันธ์แสดงจุดเชื่อมโยงระหว่างตารางข้อมูลผู้สมัครหลัก (`person`) กับตารางสนับสนุนทั้ง 6 โดเมน "
        "รวมถึงการเชื่อมโยงผลการประทับอบรม (`trn_training_result`) และการจำกัดสิทธิ์หลายสาขา (`admin_users.AllowedBranchIds` -> `mst_agent_branches`) ดังแสดงในรูปที่ 1:"
    )

    global_img = os.path.join(DIAGRAMS_DIR, "diagram_global_erd.png")
    add_diagram_picture(doc, global_img, f"รูปที่ 1: แผนผังความสัมพันธ์ฐานข้อมูลระดับองค์รวม (Global Unified ERD — {total_tables} Tables, {total_cols} Columns)", width_inch=6.2)

    add_heading_2(doc, "3.1 สรุปจุดเชื่อมโยงสำคัญระดับองค์รวม (Key Structural Junctions)")
    add_bullet(doc, "แกนกลางข้อมูลบุคคลและบัญชีเข้าสู่ระบบ (Person & Identity Hub)",
        "ตาราง `person` ใช้ `NationId` เป็น Primary Key และซิงค์คู่ขนาน 1:1 กับ `admin_users.NationId` (Filtered Unique) เพื่อให้ผู้สมัครทุกคนสามารถล็อกอินด้วยเลขบัตร ปชช. หรืออีเมล พร้อมรหัสผ่านเริ่มต้น 5 หลักท้ายได้ทันที")
    add_bullet(doc, "การแยกขาดสถานะลงทะเบียนกับผลการอบรม (Decoupled Stamp Architecture)",
        "`personregistration.confirmed` เก็บเฉพาะสถานะการยืนยันใบสมัคร ขณะที่สถานะผ่านการอบรมจริงอ้างอิงจาก `trn_training_result` ผ่าน `nation_id` + กฎ `IsTrainingPassed` / `IsBasicCourseMatch` และ Auto-Merge วิชาที่ผ่านต่อ 4+ เข้า `persontraining5y`")
    add_bullet(doc, "การควบคุมสิทธิ์หลายสาขาข้ามโดเมน (Cross-Domain Multi-Branch Scoping)",
        "บัญชีบทบาท `branch.manager` เก็บรหัสสาขาที่อนุญาตใน `admin_users.AllowedBranchIds` ซึ่งเชื่อมโยงเชิงตรรกะกับ `mst_agent_branches.id` และถูกนำมากรอง `personaffiliation.BranchId` แบบ Real-Time ผ่าน `BranchScopeHelper`")
    add_bullet(doc, "ตารางเชื่อมโยงแบบกลุ่มต่อกลุ่ม (Junction Tables for Many-to-Many)",
        "ใช้ Junction Tables จัดการความสัมพันธ์ M:N ได้แก่ `mst_renew_other` (วิชา x รอบวัน), `admin_role_permissions` (บทบาท x เมนู), และตารางประสบการณ์ `personothersalesarea`, `personothercompanies`, `personotherspecialty`")

    # Section 3.2: Detailed Relations Specification Table
    add_heading_2(doc, f"3.2 ตารางแจกแจงความสัมพันธ์ระหว่างเอนทิตีอย่างละเอียด ({len(MASTER_RELATIONS)} Relations)")
    add_paragraph(doc,
        "ตารางต่อไปนี้แสดงรายการความสัมพันธ์ระหว่างตารางทั้งหมดในฐานข้อมูลอย่างละเอียด "
        "ระบุคีย์ต้นทาง (PK), คีย์ปลายทาง (FK), อัตราส่วน (Cardinality), กฎ Integrity, ตรรกะทางธุรกิจ และตัวอย่างคำสั่ง SQL JOIN:"
    )

    rel_headers = ["รหัส", "ตารางต้นทาง (PK)", "ตารางปลายทาง (FK)", "อัตราส่วน", "Integrity", "คำอธิบายทางธุรกิจ & Business Rules", "ตัวอย่าง SQL JOIN"]
    rel_rows = [[r[0], r[1], r[2], r[3], r[4], r[5], r[6]] for r in MASTER_RELATIONS]
    rel_widths = [Inches(0.6), Inches(1.1), Inches(1.2), Inches(0.6), Inches(0.8), Inches(1.8), Inches(1.4)]
    add_table_data(doc, rel_headers, rel_rows, col_widths=rel_widths)

    # Section 4: Complete Data Dictionary with Domain Diagrams
    add_heading_1(doc, f"4. พจนานุกรมข้อมูลรายตารางฉบับสมบูรณ์ (Complete {total_tables} Tables / {total_cols} Columns Data Dictionary)")
    add_paragraph(doc, "รายละเอียดโครงสร้างตารางทุกตารางตรงตามฐานข้อมูล Production ล่าสุด แบ่งตาม 6 โดเมนหน้าที่ พร้อมแผนผังความสัมพันธ์ประจำแต่ละโดเมน:")

    for domain_title, table_list in DOMAIN_MAPPING.items():
        add_heading_2(doc, domain_title)

        if domain_title in DOMAIN_DIAGRAM_MAP:
            img_path, caption = DOMAIN_DIAGRAM_MAP[domain_title]
            add_diagram_picture(doc, img_path, caption, width_inch=6.2)

        for tbl_name in table_list:
            if tbl_name not in schema_data:
                continue

            tbl_info = schema_data[tbl_name]
            cols = tbl_info["columns"]
            row_cnt = tbl_info["row_count"]
            tbl_desc = TABLE_DESCRIPTIONS.get(tbl_name, "ตารางจัดเก็บข้อมูลในระบบ")

            add_heading_3(doc, f"ตาราง: {tbl_name} (จำนวน {len(cols)} คอลัมน์, ข้อมูลปัจจุบัน {row_cnt:,} แถว)")
            add_paragraph(doc, f"คำอธิบายหน้าที่: {tbl_desc}")

            dict_headers = ["ชื่อคอลัมน์ (Column Name)", "ชนิดข้อมูล (Data Type)", "คุณสมบัติ (Key / Null)", "คำอธิบายทางธุรกิจ (Description)"]
            dict_rows = []

            for col in cols:
                c_name = col["name"]
                c_type = col["type"] if col["type"] else "TEXT"
                is_pk = col["pk"] > 0
                not_null = col["notnull"] == 1

                key_desc = []
                if is_pk:
                    key_desc.append("PK")
                key_desc.append("NOT NULL" if not_null else "NULL")

                for fk in tbl_info.get("fks", []):
                    if fk["from"] == c_name:
                        key_desc.append(f"FK -> {fk['table']}.{fk['to']}")

                desc = COLUMN_DESCRIPTIONS.get(c_name, "")
                if not desc:
                    low = c_name.lower()
                    if low.startswith("verified_"):
                        desc = f"ข้อมูลยืนยันจากไฟล์ผลอบรมทางการ ({c_name})"
                    elif "id" in low and low != "id":
                        desc = f"รหัสอ้างอิง ({c_name})"
                    elif "name" in low:
                        desc = f"ชื่อระบุ ({c_name})"
                    elif "status" in low:
                        desc = "สถานะการเปิดใช้งานหรือสถานะรายการ"
                    elif "order" in low:
                        desc = "ลำดับการแสดงผล"
                    elif "date" in low or "time" in low:
                        desc = "วันและเวลาที่บันทึกหรือเกิดเหตุการณ์"
                    elif "is_" in low:
                        desc = "สถานะการเปิด/ปิด (Flag 1=ใช่, 0=ไม่ใช่)"
                    else:
                        desc = f"ฟิลด์ข้อมูล {c_name}"

                dict_rows.append([c_name, c_type, " | ".join(key_desc), desc])

            add_table_data(doc, dict_headers, dict_rows)

    # Section 5: Indexing & Performance Tuning
    add_heading_1(doc, "5. แผนการจัดทำดัชนีและการปรับแต่งประสิทธิภาพ (Live 26 Indexes & Optimization Strategy)")
    add_paragraph(doc,
        "ดัชนี (Indexes) ที่สร้างและใช้งานจริงทั้งหมด 26 รายการในฐานข้อมูล Production ปัจจุบัน (รวมดัชนีประสิทธิภาพ 5 ตัวสำหรับ High-Speed Export และ 2 ตัวสำหรับ Attendance Check-in) เพื่อรับประกันความเป็นเอกลักษณ์และความเร็วระดับ Sub-second:"
    )

    idx_headers = ["ตารางฐานข้อมูล", "ชื่อดัชนี (Index Name)", "คอลัมน์ที่ทำดัชนี (Indexed Columns)", "ประเภทดัชนี", "วัตถุประสงค์ในการเพิ่มประสิทธิภาพ"]
    idx_rows = [
        ["admin_users", "UQ_admin_users_NationId", "NationId (WHERE NOT NULL AND <> '')", "Filtered Unique Index", "บังคับความเป็นเอกลักษณ์ของเลขบัตร ปชช. 13 หลัก และเร่งความเร็ว Login"],
        ["admin_users", "UQ_admin_users_Email", "Email (WHERE NOT NULL AND <> '')", "Filtered Unique Index", "บังคับความเป็นเอกลักษณ์ของอีเมล และเร่งความเร็ว Login ด้วย Email"],
        ["admin_roles", "UQ_admin_roles_RoleCode", "RoleCode", "Unique Index", "ป้องกันรหัสบทบาทซ้ำ (Superadmin, Admin, Viewer, branch.manager, Applicant)"],
        ["admin_menus", "UQ_admin_menus_MenuKey", "MenuKey", "Unique Index", "อ้างอิงเมนูแบบ Dynamic ไม่ซ้ำกันทั้ง 15 เมนู"],
        ["admin_role_permissions", "UQ_Role_Menu", "RoleId, MenuKey", "Composite Unique Index", "ป้องกันการกำหนดสิทธิ์ซ้ำต่อคู่บทบาท-เมนู และโหลดสิทธิ์ตอน Login ทันที"],
        ["person", "IX_person_EmailAlt", "EmailAlt", "Non-Clustered Index", "ค้นหาและตรวจสอบความซ้ำซ้อนของอีเมลผู้สมัครได้อย่างรวดเร็ว"],
        ["personregistration / personaddress /\npersonaffiliation / personcourse /\npersonlicense / persondocument /\npersonother / persontraining5y", "IX_*_NationId (8 Indexes)", "NationId", "Non-Clustered Index", "JOIN ข้อมูลโปรไฟล์ผู้สมัครทุกแท็บ, Smart Auto-Fill และกรองขอบเขตสาขาในระดับมิลลิวินาที"],
        ["personcourse (NEW)", "IX_personcourse_CourseId_DateId\nIX_personcourse_CourseId_RenewOtherId", "(CourseId, CourseDateId)\n(CourseId, RenewOtherId)", "Composite Index (2)", "เร่งความเร็ว 2-Phase Zero-Join Export และดึงรายชื่อผู้ลงทะเบียน 103 รอบเข้าหน้า Attendance (~80x เร็วขึ้น)"],
        ["personothersalesarea /\npersonothercompanies /\npersonotherspecialty (NEW)", "IX_personothersalesarea_OtherId\nIX_personothercompanies_OtherId\nIX_personotherspecialty_OtherId", "PersonOtherId", "Non-Clustered Index (3)", "เร่งความเร็วการ Batch-Load ตารางประสบการณ์ M:N ใน Export 55 คอลัมน์โดยไม่เกิด Full Table Scan"],
        ["trn_attendance_checkin (NEW)", "UX_trn_attendance_nation_session\nIX_trn_attendance_session", "(nation_id, session_key)\n(session_key)", "Unique + Lookup Index (2)", "ป้องกันการเช็คอินซ้ำต่อรอบอบรม และโหลดสถานะเช็คอินของรอบอบรมได้ทันที"],
        ["trn_training_result", "IX_trn_training_result_nation_id", "nation_id", "Non-Clustered Index", "ตรวจสอบผลประทับอบรมรายบุคคล (19,082 แถว) ใน Dashboard, DataTools และ Public Enquiry"],
        ["register", "UQ_register_national_id\nIX_register_national_id\nIX_register_email_alt", "national_id / email_alt", "Filtered Unique / Index (3)", "รองรับ Backward Compatibility, การ Parse รอบต่อ 4+ และการค้นหาในตาราง Flat Legacy"],
        ["register_history", "IX_register_history_register_id", "register_id", "Non-Clustered Index", "ดึงประวัติการแก้ไขข้อมูล (Audit Trail) ของใบสมัครแต่ละรายการ"]
    ]
    add_table_data(doc, idx_headers, idx_rows)

    add_heading_2(doc, "5.1 กลยุทธ์การจัดเก็บเอกสาร GCS, High-Speed Export และการปรับแต่ง SQLite WAL")
    add_paragraph(doc,
        "1. GCS Image Storage Optimization: ไฟล์เอกสารและภาพถ่ายใหม่ถูกบีบอัด ≤ 500 KB (SkiaSharp) และหมุนตั้งตรงอัตโนมัติ (Tesseract OCR 5.3.0) ก่อนจัดเก็บบน Google Cloud Storage (`gs://iptc-register/uploads/{YYYY}/{MM}/...`) และบันทึก URL ใน `persondocument.FilePath` ลดภาระขนาดฐานข้อมูล SQLite พร้อมยังคงรองรับการอ่าน Legacy BLOB (`FileData`) ย้อนหลัง\n"
        "2. 2-Phase Zero-Join Export & Compression: การส่งออกข้อมูลใช้ Flat-Batch `AsNoTracking` ร่วมกับ 5 Composite Indexes และ ASP.NET Core Response Compression (Gzip/Brotli ลดขนาด JSON 21.4 MB → 2.9 MB)\n"
        "3. SQLite WAL Tuning (Production VM): เปิดใช้งาน `PRAGMA journal_mode=WAL` และ `busy_timeout=5000` ทำให้การอ่านข้อมูลจาก Dashboard/Enquiry/Attendance ทำงานควบคู่กับการเขียน/นำเข้าผลอบรมได้พร้อมกันอย่างราบรื่น"
    )

    # Section 6: Security, Backup & Disaster Recovery
    add_heading_1(doc, "6. ความมั่นคงปลอดภัย การสำรองข้อมูลนอกเครื่อง และการกู้คืนระบบ (Security & Cloud DR)")
    add_bullet(doc, "การป้องกันระดับฐานข้อมูลและแอปพลิเคชัน",
        "บังคับใช้ Parameterized Queries 100%, เข้ารหัสรหัสผ่านทั้ง 4,485 บัญชีด้วย **PBKDF2-HMAC-SHA512** (`PasswordSecurityHelper`), ปิด Swagger UI บน UAT/Production, บังคับ Filtered Unique Index บน `NationId` และ `Email`, และควบคุมสิทธิ์สาขาแบบ Fail-Closed Real-Time ผ่าน `BranchScopeHelper`")
    add_bullet(doc, "การสำรองข้อมูลอัตโนมัติออกนอกเครื่อง (Off-Site Backup -> Private Google Cloud Storage)",
        "รันอัตโนมัติทุกวันเวลา 02:00 น. ICT (`19:00 UTC`) ผ่านสคริปต์ `/home/ednak/backup_sqlite.sh` (`dotnet/scripts/backup_sqlite_gcs.sh`):\n"
        "• ทำ WAL-safe Snapshot ด้วย `sudo -u www-data sqlite3 .backup` และตรวจสอบความสมบูรณ์ `PRAGMA integrity_check == ok`\n"
        "• บีบอัดด้วย `gzip -9` (~41 MB → ~5.5 MB) อัปโหลดขึ้น Private GCS Bucket `gs://viriyah-register-backups-86010b3e` (`us-central1`, Uniform Bucket-Level Access, Public Access Prevention Enforced) ทั้งโฟลเดอร์ `daily/` (Lifecycle ลบอัตโนมัติเมื่อครบ 30 วัน) และ `latest/`\n"
        "• ทำความสะอาดไฟล์สำรองเก่า (`app.db.bak*`, `out_linux_prev*` อายุ > 2 วัน) บนดิสก์ VM อัตโนมัติเฉพาะหลังจากอัปโหลดขึ้นคลาวด์สำเร็จแล้วเท่านั้น")
    add_bullet(doc, "มาตรฐานความปลอดภัยและกู้คืนระดับองค์กร (Microsoft SQL Server Enterprise)",
        "รองรับการเปิดใช้งาน Transparent Data Encryption (TDE), บังคับ SSL/TLS ระหว่าง API กับ DB, แผนสำรองข้อมูล Full (รายสัปดาห์) / Differential (รายวัน) / Transaction Log (ทุก 15 นาที) เพื่อเป้าหมาย RPO ≤ 15 นาที และ RTO ≤ 60 นาที")

    # Save Document
    out_path = r"c:\Users\ednak\OneDrive\Desktop\datamangement\www\register_form\dotnet\document\3_Database_Architecture_and_Data_Dictionary.docx"
    doc.save(out_path)
    print(f"Database specification generated successfully at: {out_path}")


if __name__ == "__main__":
    build_database_doc()
