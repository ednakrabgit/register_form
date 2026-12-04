# -*- coding: utf-8 -*-
"""
High-Resolution Diagram Generator for Database Architecture and Entity Relationships.
Generates 6 professional architectural diagrams using Matplotlib at 300 DPI.
Updated: December 2026 (v5.0 — 47 Tables, 520 Columns, trn_attendance_checkin, 42 Branches + Contacts, GCS Docs, PBKDF2-SHA512, 15 Menus)
"""

import os
import matplotlib
matplotlib.use('Agg')
matplotlib.rcParams['font.sans-serif'] = ['Tahoma', 'Segoe UI', 'Leelawadee UI', 'DejaVu Sans']
matplotlib.rcParams['font.family'] = 'sans-serif'
matplotlib.rcParams['axes.unicode_minus'] = False
import matplotlib.pyplot as plt
import matplotlib.patches as patches
from matplotlib.patches import FancyBboxPatch

OUT_DIR = r"c:\Users\ednak\OneDrive\Desktop\datamangement\www\register_form\dotnet\document\diagrams"
os.makedirs(OUT_DIR, exist_ok=True)

# Styling Constants
COLOR_NAVY = "#0E387A"
COLOR_BLUE = "#1E40AF"
COLOR_LIGHT_BLUE = "#EFF6FF"
COLOR_EMERALD = "#059669"
COLOR_LIGHT_EMERALD = "#ECFDF5"
COLOR_AMBER = "#D97706"
COLOR_LIGHT_AMBER = "#FFFBEB"
COLOR_PURPLE = "#7C3AED"
COLOR_LIGHT_PURPLE = "#F5F3FF"
COLOR_SLATE_DARK = "#1E293B"
COLOR_SLATE_BORDER = "#94A3B8"
COLOR_TEAL = "#0F766E"


def draw_table_card(ax, x, y, w, h, title, subtitle="", cols=None, header_bg=COLOR_NAVY, body_bg="#FFFFFF", border_color=COLOR_SLATE_BORDER):
    # Main Card Box
    card = FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.04,rounding_size=0.15",
                          facecolor=body_bg, edgecolor=border_color, linewidth=1.5, zorder=2)
    ax.add_patch(card)

    # Header Box
    if cols and len(cols) > 0:
        hh = max(0.62, min(0.85, h * 0.44)) if subtitle else max(0.48, min(0.80, h * 0.36))
    else:
        hh = h
    header = FancyBboxPatch((x, y + h - hh), w, hh, boxstyle="round,pad=0.04,rounding_size=0.15",
                            facecolor=header_bg, edgecolor=header_bg, linewidth=1.5, zorder=3)
    ax.add_patch(header)
    sq_h = patches.Rectangle((x, y + h - hh), w, hh * 0.3, facecolor=header_bg, edgecolor=header_bg, zorder=3.5)
    ax.add_patch(sq_h)

    # Header Text
    title_y = y + h - (hh * 0.34) if subtitle else y + h - (hh * 0.50)
    ax.text(x + w / 2, title_y, title, color="white", weight="bold",
            ha="center", va="center", fontsize=9.8, fontfamily="sans-serif", zorder=4)
    if subtitle:
        ax.text(x + w / 2, y + h - (hh * 0.76), subtitle, color="#E2E8F0",
                ha="center", va="center", fontsize=7.4, fontfamily="sans-serif", zorder=4)

    # Columns Listing
    if cols:
        start_y = y + h - hh - 0.22
        line_spacing = (h - hh - 0.26) / max(len(cols), 1)
        for i, col in enumerate(cols):
            cy = start_y - (i * line_spacing)
            is_pk = "[PK]" in col or "[PK,FK]" in col
            is_fk = "[FK]" in col or "[PK,FK]" in col
            is_uq = "[UQ]" in col

            badge = ""
            badge_color = COLOR_SLATE_DARK
            if is_pk and is_fk:
                badge = "[PK,FK] "
                badge_color = "#B45309"
            elif is_pk:
                badge = "[PK] "
                badge_color = "#B45309"
            elif is_fk:
                badge = "[FK] "
                badge_color = "#0369A1"
            elif is_uq:
                badge = "[UQ] "
                badge_color = "#7C3AED"

            clean_col = (col.replace("[PK,FK] ", "")
                            .replace("[PK] ", "")
                            .replace("[FK] ", "")
                            .replace("[UQ] ", ""))

            ax.text(x + 0.16, cy, badge, color=badge_color, weight="bold", fontsize=7.5, fontfamily="monospace", va="center", zorder=4)
            offset = 1.15 if (is_pk and is_fk) else (0.72 if badge else 0.18)
            ax.text(x + offset, cy, clean_col, color=COLOR_SLATE_DARK, fontsize=8.0, fontfamily="sans-serif", va="center", zorder=4)


def draw_rel_line(ax, x1, y1, x2, y2, label="", rad=0.0, color="#2563EB", lw=1.5, style="solid"):
    connectionstyle = f"arc3,rad={rad}" if rad != 0 else "arc3,rad=0"
    arrow = patches.FancyArrowPatch(
        (x1, y1), (x2, y2),
        connectionstyle=connectionstyle,
        arrowstyle="-|>",
        mutation_scale=12,
        color=color,
        linewidth=lw,
        linestyle=style,
        zorder=1
    )
    ax.add_patch(arrow)
    if label:
        mx = (x1 + x2) / 2
        my = (y1 + y2) / 2
        if rad != 0:
            my += rad * 0.8
        ax.text(mx, my, f" {label} ", color=color, weight="bold", fontsize=7.3,
                ha="center", va="center", backgroundcolor="white",
                bbox=dict(boxstyle="round,pad=0.15", facecolor="white", edgecolor=color, alpha=0.92, lw=0.8),
                zorder=5)


# ==============================================================================
# Diagram 1: Global Unified ERD Overview
# ==============================================================================
def generate_diagram_1():
    fig, ax = plt.subplots(figsize=(16.5, 11.5), dpi=300)
    ax.set_xlim(0, 20)
    ax.set_ylim(0, 14.4)
    ax.axis("off")

    # Title Banner
    banner = FancyBboxPatch((0.5, 13.1), 19, 1.05, boxstyle="round,pad=0.05,rounding_size=0.1",
                            facecolor=COLOR_NAVY, edgecolor=COLOR_BLUE, linewidth=1.5, zorder=2)
    ax.add_patch(banner)
    ax.text(10, 13.78, "Global Unified Entity Relationship Architecture (47 Tables | 520 Columns)",
            color="white", weight="bold", ha="center", va="center", fontsize=14.5)
    ax.text(10, 13.34, "บมจ. วิริยะประกันภัย | สถาปัตยกรรมฐานข้อมูล 6 โดเมนหลัก — SQLite WAL + GCS Storage/Off-Site Backup & MS SQL Server",
            color="#93C5FD", ha="center", va="center", fontsize=9.2)

    # Domain Group Boxes
    ax.add_patch(FancyBboxPatch((0.5, 4.3), 9.2, 8.4, boxstyle="round,pad=0.1", facecolor="#F8FAFC", edgecolor="#94A3B8", linestyle="--", lw=1.2, zorder=0))
    ax.text(0.8, 12.42, "DOMAIN 1: CORE PERSON & REGISTRATION (13 Tables)", color=COLOR_NAVY, weight="bold", fontsize=8.8, zorder=1)

    ax.add_patch(FancyBboxPatch((10.3, 7.9), 9.2, 4.8, boxstyle="round,pad=0.1", facecolor=COLOR_LIGHT_EMERALD, edgecolor="#6EE7B7", linestyle="--", lw=1.2, zorder=0))
    ax.text(10.6, 12.42, "DOMAIN 2: GEOGRAPHIC & CORPORATE MASTER DATA (12 Tables)", color=COLOR_EMERALD, weight="bold", fontsize=8.8, zorder=1)

    ax.add_patch(FancyBboxPatch((10.3, 0.4), 9.2, 7.1, boxstyle="round,pad=0.1", facecolor=COLOR_LIGHT_BLUE, edgecolor="#93C5FD", linestyle="--", lw=1.2, zorder=0))
    ax.text(10.6, 7.22, "DOMAIN 3: CURRICULUM, TRAINING STAMP & ATTENDANCE CHECK-IN (9 Tables)", color=COLOR_BLUE, weight="bold", fontsize=8.6, zorder=1)

    ax.add_patch(FancyBboxPatch((0.5, 0.4), 9.2, 3.5, boxstyle="round,pad=0.1", facecolor=COLOR_LIGHT_AMBER, edgecolor="#FCD34D", linestyle="--", lw=1.2, zorder=0))
    ax.text(0.8, 3.62, "DOMAIN 4 & 5: OIC GATEWAY (5) & RBAC / MULTI-BRANCH SECURITY (5)", color=COLOR_AMBER, weight="bold", fontsize=8.6, zorder=1)

    # Core Tables
    draw_table_card(ax, 3.4, 8.3, 3.3, 3.6, "person", "ข้อมูลบุคคลหลัก (4,441 ราย)",
                    ["[PK] NationId (13 หลัก)", "TitleTh, FirstNameTh, LastNameTh", "BirthDate, GenderId, ReligionId",
                     "PhoneOtp, EmailAlt", "Remark (หมายเหตุเฉพาะบุคคล)", "CreatedAt, UpdatedAt"],
                    header_bg=COLOR_NAVY)

    draw_table_card(ax, 0.75, 9.0, 2.25, 1.9, "personaddress", "ที่อยู่บัตร/ปัจจุบัน", ["[PK] Id", "[FK] NationId", "ProvinceId, DistrictId"], header_bg=COLOR_BLUE)
    draw_table_card(ax, 0.75, 6.75, 2.25, 1.9, "personaffiliation", "สังกัดสาขา & การศึกษา", ["[PK] Id", "[FK] NationId", "[FK] RegionId, BranchId"], header_bg=COLOR_BLUE)
    draw_table_card(ax, 0.75, 4.5, 2.25, 1.9, "personlicense", "ใบอนุญาต & ยกเว้น", ["[PK] Id", "[FK] NationId", "LicenseNo, Expiry"], header_bg=COLOR_BLUE)

    draw_table_card(ax, 7.15, 9.0, 2.3, 1.9, "personregistration", "การลงทะเบียน (5,338)", ["[PK] Id", "[FK] NationId", "confirmed, PdpaConsent"], header_bg=COLOR_BLUE)
    draw_table_card(ax, 7.15, 6.75, 2.3, 1.9, "personcourse", "วิชาที่สมัคร (25,421)", ["[PK] Id", "[FK] NationId", "CourseId, TrainingDate"], header_bg=COLOR_BLUE)
    draw_table_card(ax, 7.15, 4.5, 2.3, 1.9, "persondocument", "เอกสาร GCS (3,934)", ["[PK] Id | [FK] NationId", "FilePath (GCS URL), DocType", "FileData (Legacy BLOB)"], header_bg=COLOR_BLUE)

    draw_table_card(ax, 3.4, 4.5, 3.3, 2.5, "persontraining5y & Audit", "ประวัติ 5 ปี (23,929) / Audit Diff",
                    ["persontraining5y (50 ชม. / 4 Pillars)", "personother (+3 M:N tables)", "registrationhistory (Diff JSON)"],
                    header_bg="#475569")

    # Relations in Core
    draw_rel_line(ax, 3.4, 10.0, 3.0, 10.0, "1:N")
    draw_rel_line(ax, 3.4, 9.0, 3.0, 7.7, "1:1")
    draw_rel_line(ax, 3.4, 8.4, 3.0, 5.5, "1:1")

    draw_rel_line(ax, 6.7, 10.0, 7.15, 10.0, "1:N")
    draw_rel_line(ax, 6.7, 9.0, 7.15, 7.7, "1:N")
    draw_rel_line(ax, 6.7, 8.4, 7.15, 5.5, "1:N")
    draw_rel_line(ax, 5.05, 8.3, 5.05, 7.0, "1:N")

    # Master Tables
    draw_table_card(ax, 10.6, 10.1, 2.5, 1.9, "mst_provinces", "จังหวัด 77 จว.", ["[PK] id, province_id", "province_thai", "province_english"], header_bg=COLOR_EMERALD)
    draw_table_card(ax, 13.65, 10.1, 2.5, 1.9, "mst_districts", "อำเภอ 928 แห่ง", ["[PK] id, district_id", "[FK] province_id", "district_thai"], header_bg=COLOR_EMERALD)
    draw_table_card(ax, 16.7, 10.1, 2.55, 1.9, "mst_sub_districts", "ตำบล 7,442 แห่ง", ["[PK] id, sub_district_id", "[FK] district_id", "zip_code"], header_bg=COLOR_EMERALD)

    draw_rel_line(ax, 13.1, 11.05, 13.65, 11.05, "1:N")
    draw_rel_line(ax, 16.15, 11.05, 16.7, 11.05, "1:N")

    draw_table_card(ax, 10.6, 8.15, 4.0, 1.65, "mst_agent_regions", "ภาคการตลาดวิริยะ (6 ภาค)", ["[PK] id", "name (ภาค 1 - ภาค 6)"], header_bg=COLOR_EMERALD)
    draw_table_card(ax, 15.15, 8.15, 4.1, 1.65, "mst_agent_branches", "สาขา/ศูนย์ฯ (42 สาขา + ที่อยู่/โทร/แฟกซ์)", ["[PK] id | [FK] region_id", "branch_code, phone, fax, address", "Scoped by 41 branch.manager"], header_bg=COLOR_EMERALD)
    draw_rel_line(ax, 14.6, 8.95, 15.15, 8.95, "1:N")

    # Curriculum & Stamp Tables
    draw_table_card(ax, 10.6, 5.0, 3.9, 1.95, "mst_renew_pillars", "4 หมวดวิชาหลัก (คปภ.)", ["[PK] id", "name (Pillar 1 - 4)", "code, status"], header_bg=COLOR_BLUE)
    draw_table_card(ax, 15.15, 5.0, 4.1, 1.95, "mst_renew_course", "รายวิชาอบรม (36 วิชา คปภ.)", ["[PK] id", "[FK] pillar_id", "name, hours, note"], header_bg=COLOR_BLUE)
    draw_rel_line(ax, 14.5, 5.95, 15.15, 5.95, "1:N")

    draw_table_card(ax, 10.6, 2.8, 3.9, 1.9, "mst_renew_dates", "ตารางรอบวันอบรม (38 รอบ)", ["[PK] id", "course_date, start_time", "course_date_display"], header_bg=COLOR_BLUE)
    draw_table_card(ax, 15.15, 2.8, 4.1, 1.9, "mst_renew_other", "Junction วิชา x รอบวัน (82)", ["[PK] id", "[FK] pillar_id, course_id", "[FK] date_id, status"], header_bg=COLOR_BLUE)
    draw_rel_line(ax, 14.5, 3.75, 15.15, 3.75, "1:N")
    draw_rel_line(ax, 17.2, 5.0, 17.2, 4.7, "1:N")

    draw_table_card(ax, 10.6, 0.6, 4.55, 1.9, "trn_training_result", "ผล Stamp อบรม คปภ. (19,082 แถว)",
                    ["[PK] id | [FK] nation_id [IX]",
                     "training_status, subject_names",
                     "Stamp + เคลียร์ 1/2 วิชา -> 5y"],
                    header_bg=COLOR_TEAL)
    draw_table_card(ax, 15.35, 0.6, 3.9, 1.9, "trn_attendance_checkin", "เช็คอิน QR / Admin (NEW)",
                    ["[PK] id | [UQ] nation_id+session_key",
                     "course_id, date_id, renew_other_id",
                     "branch_id, method, checked_in_at"],
                    header_bg="#0369A1")

    # OIC & Security Tables
    draw_table_card(ax, 0.75, 2.1, 4.05, 1.3, "oic_api_request_log & raw_store", "Log & Raw JSON คปภ.", ["[PK] id, Endpoint, HttpCode, raw_json"], header_bg=COLOR_AMBER)
    draw_table_card(ax, 5.2, 2.1, 4.25, 1.3, "oic_agent_profile_store", "Normalized Profile สำหรับ Auto-fill", ["[PK] id, nation_id, Field/Value Mapping"], header_bg=COLOR_AMBER)
    draw_rel_line(ax, 4.8, 2.75, 5.2, 2.75, "ETL")

    draw_table_card(ax, 0.75, 0.55, 4.3, 1.35, "admin_users", "บัญชีผู้ใช้ (4,485 | PBKDF2-SHA512)",
                    ["[PK] Id | [UQ] NationId, Email", "Role, AllowedBranchIds, LastLoginAt"], header_bg=COLOR_PURPLE)
    draw_table_card(ax, 5.35, 0.55, 4.1, 1.35, "admin_roles & menus", "7 Roles (41 branch.manager) / 15 Menus",
                    ["[PK] Id, RoleCode, MenuKey", "105 Permissions + sys_config (14)"], header_bg=COLOR_PURPLE)
    draw_rel_line(ax, 5.35, 1.22, 5.05, 1.22, "RBAC")

    out_file = os.path.join(OUT_DIR, "diagram_global_erd.png")
    plt.savefig(out_file, bbox_inches="tight", dpi=300)
    plt.close()
    print(f"Diagram 1 generated: {out_file}")


# ==============================================================================
# Diagram 2: Domain 1 - Core Person & Registration
# ==============================================================================
def generate_diagram_2():
    fig, ax = plt.subplots(figsize=(15.5, 10.5), dpi=300)
    ax.set_xlim(0, 18)
    ax.set_ylim(0, 12.2)
    ax.axis("off")

    banner = FancyBboxPatch((0.5, 11.0), 17, 0.9, boxstyle="round,pad=0.05,rounding_size=0.1",
                            facecolor=COLOR_NAVY, edgecolor=COLOR_BLUE, linewidth=1.5, zorder=2)
    ax.add_patch(banner)
    ax.text(9, 11.45, "Domain 1: Core Person & Registration Architecture (13 Tables)", color="white", weight="bold", ha="center", va="center", fontsize=14)

    # Root Table
    draw_table_card(ax, 6.7, 4.9, 4.6, 5.2, "person", "ศูนย์กลางข้อมูลบุคคลผู้สมัคร (4,441 ราย)",
                    ["[PK] NationId (TEXT 13 หลัก)", "TitleTh (คำนำหน้าชื่อ)", "FirstNameTh, LastNameTh",
                     "BirthDate (วันเกิด)", "[FK] GenderId, BloodGroupId, ReligionId",
                     "PhoneOtp (เบอร์มือถือ), EmailAlt [IX]",
                     "Remark (หมายเหตุเฉพาะบุคคล — NEW)", "CreatedAt, UpdatedAt"], header_bg=COLOR_NAVY)

    # Left Side Child Tables
    draw_table_card(ax, 0.6, 8.2, 5.1, 2.3, "personaddress", "ที่อยู่บัตรประชาชน & ที่อยู่ปัจจุบัน (5,363)",
                    ["[PK] Id", "[FK] NationId", "AddressType ('id_card' / 'current')",
                     "HouseNo, Moo, Soi, Road", "ProvinceId, DistrictId, SubDistrictId, Postcode"], header_bg=COLOR_BLUE)

    draw_table_card(ax, 0.6, 5.35, 5.1, 2.3, "personaffiliation", "สังกัดภาค สาขา & การศึกษา (4,431)",
                    ["[PK] Id", "[FK] NationId", "[FK] RegionId (ภาค), BranchId (สาขา)",
                     "EducationLevel, InstitutionName, Major", "ViriyahCode (รหัสตัวแทนวิริยะ 5 หลัก)"], header_bg=COLOR_BLUE)

    draw_table_card(ax, 0.6, 2.5, 5.1, 2.3, "personlicense", "ข้อมูลใบอนุญาตเดิม & ยกเว้น (4,449)",
                    ["[PK] Id", "[FK] NationId", "LicenseNo (10 หลัก), LicenseExpiry",
                     "LicenseType ('agent' / 'broker')", "RenewTimes, MasterDegreeStatus"], header_bg=COLOR_BLUE)

    # Right Side Child Tables
    draw_table_card(ax, 12.3, 8.2, 5.1, 2.3, "personregistration", "รายการลงทะเบียนแต่ละรอบ (5,338)",
                    ["[PK] Id", "[FK] NationId", "PdpaConsent, start_time, completion_time",
                     "confirmed (ยืนยันสมัคร — แยกจากผลสอบผ่าน)", "deduction_privilege (อัปเดตเมื่อ Stamp ผล)"], header_bg=COLOR_BLUE)

    draw_table_card(ax, 12.3, 5.35, 5.1, 2.3, "personcourse", "วิชาและหลักสูตรที่ลงทะเบียน (25,421)",
                    ["[PK] Id", "[FK] NationId", "[FK] CourseId, PillarId",
                     "CourseName, TrainingDate (รอบอบรม)", "จับคู่ผลผ่านจาก trn_training_result"], header_bg=COLOR_BLUE)

    draw_table_card(ax, 12.3, 2.5, 5.1, 2.3, "persondocument", "คลังเอกสาร GCS & Legacy BLOB (3,934)",
                    ["[PK] Id | [FK] NationId", "DocumentType, FilePath (GCS URL), UploadedAt",
                     "FileData (Legacy BLOB), ContentType", "บีบอัด ≤ 500 KB (SkiaSharp) + OCR Auto-Rotate"], header_bg=COLOR_BLUE)

    # Bottom Tables
    draw_table_card(ax, 0.6, 0.35, 5.1, 1.75, "registrationhistory", "Audit Trail Diff Log (JSON Snapshot)",
                    ["[PK] Id", "[FK] NationId", "ChangedFields (Diff ค่าเก่า -> ค่าใหม่)", "ChangedBy, IpAddress, CreatedAt"], header_bg="#475569")

    draw_table_card(ax, 6.2, 0.35, 5.6, 1.75, "personother (+3 M:N Junctions)", "ประสบการณ์, พื้นที่ขาย, บริษัทเดิม, ความเชี่ยวชาญ",
                    ["[PK] Id | [FK] NationId | Occupation, WorkStatus",
                     "• personothersalesarea (3,483)", "• personothercompanies (4,163) & specialty (4,015)"], header_bg=COLOR_BLUE)

    draw_table_card(ax, 12.3, 0.35, 5.1, 1.75, "persontraining5y", "ประวัติอบรม 5 ปี (23,929 แถว / 50 ชม.)",
                    ["[PK] Id | [FK] NationId", "RenewCourseId (คำนวณ 4 Pillars 50 ชม.)", "Auto-Merge จาก Stamp & เคลียร์ 1/2 วิชา"], header_bg=COLOR_TEAL)

    # Connecting Arrows
    draw_rel_line(ax, 6.7, 9.2, 5.7, 9.2, "1:N")
    draw_rel_line(ax, 6.7, 6.5, 5.7, 6.5, "1:1")
    draw_rel_line(ax, 6.7, 5.3, 5.7, 3.8, "1:1")

    draw_rel_line(ax, 11.3, 9.2, 12.3, 9.2, "1:N")
    draw_rel_line(ax, 11.3, 6.5, 12.3, 6.5, "1:N")
    draw_rel_line(ax, 11.3, 5.3, 12.3, 3.8, "1:N")

    draw_rel_line(ax, 7.2, 4.9, 5.7, 1.4, "1:N", rad=0.2)
    draw_rel_line(ax, 9.0, 4.9, 9.0, 2.1, "1:1")
    draw_rel_line(ax, 10.8, 4.9, 12.3, 1.4, "1:N", rad=-0.2)

    out_file = os.path.join(OUT_DIR, "diagram_domain1_person.png")
    plt.savefig(out_file, bbox_inches="tight", dpi=300)
    plt.close()
    print(f"Diagram 2 generated: {out_file}")


# ==============================================================================
# Diagram 3: Domain 2 - Geographic & Corporate Master Data
# ==============================================================================
def generate_diagram_3():
    fig, ax = plt.subplots(figsize=(15.5, 9.5), dpi=300)
    ax.set_xlim(0, 18)
    ax.set_ylim(0, 11.2)
    ax.axis("off")

    banner = FancyBboxPatch((0.5, 10.0), 17, 0.9, boxstyle="round,pad=0.05,rounding_size=0.1",
                            facecolor=COLOR_EMERALD, edgecolor="#047857", linewidth=1.5, zorder=2)
    ax.add_patch(banner)
    ax.text(9, 10.45, "Domain 2: Geographic & Corporate Master Data Architecture (12 Tables)", color="white", weight="bold", ha="center", va="center", fontsize=14)

    # Geographic Hierarchy
    draw_table_card(ax, 0.7, 6.6, 4.7, 2.6, "mst_provinces", "จังหวัด (77 จังหวัด)",
                    ["[PK] id", "province_id (รหัสกรมการปกครอง)", "province_thai, province_english", "is_active_frontend, is_active_backend"], header_bg=COLOR_EMERALD)

    draw_table_card(ax, 6.65, 6.6, 4.7, 2.6, "mst_districts", "อำเภอ / เขต (928 แห่ง)",
                    ["[PK] id", "district_id (รหัสอำเภอ)", "district_thai, district_english", "[FK] province_id (เชื่อมโยงจังหวัด)"], header_bg=COLOR_EMERALD)

    draw_table_card(ax, 12.6, 6.6, 4.7, 2.6, "mst_sub_districts", "ตำบล / แขวง (7,442 แห่ง)",
                    ["[PK] id", "sub_district_id (รหัสตำบล)", "sub_district_thai", "zip_code (รหัสไปรษณีย์ 5 หลัก) | [FK] district_id"], header_bg=COLOR_EMERALD)

    draw_rel_line(ax, 5.4, 7.9, 6.65, 7.9, "1 : N")
    draw_rel_line(ax, 11.35, 7.9, 12.6, 7.9, "1 : N")

    # Corporate Sales Hierarchy
    draw_table_card(ax, 0.7, 3.3, 5.0, 2.5, "mst_agent_regions", "ภาคการตลาดวิริยะ (6 ภาค)",
                    ["[PK] id", "name (ภาค 1 - ภาค 6)", "status (active/inactive)", "display_order (ใช้จัดกลุ่มใน Branch Picker)"], header_bg=COLOR_NAVY)

    draw_table_card(ax, 6.65, 3.3, 5.0, 2.5, "mst_agent_branches", "สาขา/ศูนย์ฯ (42 สาขา | 21 คอลัมน์ — UPDATED)",
                    ["[PK] id | name | [FK] region_id (ภาค 1–6)", "branch_code, department_name, work_group", "house_no..postcode, phone, fax (14 คอลัมน์ใหม่)", "แสดงการ์ดติดต่อสาขา + Scope 41 branch.manager"], header_bg=COLOR_NAVY)

    draw_rel_line(ax, 5.7, 4.55, 6.65, 4.55, "1 : N")

    draw_table_card(ax, 12.6, 3.3, 4.7, 2.5, "personaddress / affiliation / RBAC", "การเชื่อมโยงใช้งานจริง",
                    ["[FK] ProvinceId -> DistrictId -> SubDistrictId", "[FK] RegionId -> BranchId (สังกัดผู้สมัคร)",
                     "BranchScopeHelper กรองสาขาของ branch.manager", "Fail-Closed หากไม่ได้ระบุสิทธิ์สาขา"], header_bg=COLOR_BLUE)

    draw_rel_line(ax, 14.95, 6.6, 14.95, 5.8, "Cascading", style="dashed")
    draw_rel_line(ax, 11.65, 4.55, 12.6, 4.55, "Branch Scope", style="dashed")

    # Demographic & Experience Lookups
    draw_table_card(ax, 0.7, 0.55, 3.8, 2.1, "mst_titles & mst_gender", "คำนำหน้านาม & เพศ",
                    ["mst_titles: นาย/นาง/น.ส. ฯลฯ", "mst_gender: ชาย / หญิง", "status, display_order"], header_bg="#047857")
    draw_table_card(ax, 4.95, 0.55, 3.8, 2.1, "mst_blood & mst_religion", "กรุ๊ปเลือด & ศาสนา",
                    ["mst_blood: A, B, AB, O", "mst_religion: พุทธ/คริสต์/อิสลาม", "status, display_order"], header_bg="#047857")
    draw_table_card(ax, 9.2, 0.55, 3.8, 2.1, "mst_territories & companies", "พื้นที่ขาย & บริษัทประกัน",
                    ["mst_territories (พื้นที่ขาย)", "mst_companies (บริษัทประกันเดิม)", "เชื่อมกับ personother (M:N)"], header_bg="#047857")
    draw_table_card(ax, 13.45, 0.55, 3.85, 2.1, "mst_expertises", "ความเชี่ยวชาญพิเศษ",
                    ["[PK] id, name", "รถยนต์, อัคคีภัย, สินไหม ฯลฯ", "เชื่อม personotherspecialty"], header_bg="#047857")

    out_file = os.path.join(OUT_DIR, "diagram_domain2_master.png")
    plt.savefig(out_file, bbox_inches="tight", dpi=300)
    plt.close()
    print(f"Diagram 3 generated: {out_file}")


# ==============================================================================
# Diagram 4: Domain 3 - Curriculum, 4 Pillars & Training Stamp Results
# ==============================================================================
def generate_diagram_4():
    fig, ax = plt.subplots(figsize=(16, 10.5), dpi=300)
    ax.set_xlim(0, 18.5)
    ax.set_ylim(0, 12.0)
    ax.axis("off")

    banner = FancyBboxPatch((0.5, 10.8), 17.5, 0.9, boxstyle="round,pad=0.05,rounding_size=0.1",
                            facecolor=COLOR_BLUE, edgecolor=COLOR_NAVY, linewidth=1.5, zorder=2)
    ax.add_patch(banner)
    ax.text(9.25, 11.25, "Domain 3: Curriculum, 4 Pillars, Training Stamp & Attendance Check-in (9 Tables)", color="white", weight="bold", ha="center", va="center", fontsize=13.5)

    # Row 1: Pillars -> Course (36) -> Other Junction (82)
    draw_table_card(ax, 0.6, 6.8, 4.9, 3.4, "mst_renew_pillars", "4 หมวดวิชาหลัก (Pillars ต่อ 4+ / 50 ชม.)",
                    ["[PK] id | code (P1-P4) | status",
                     "• Pillar 1: ผลิตภัณฑ์และการรับประกันภัย", "• Pillar 2: การตลาดและการบริหารจัดการ",
                     "• Pillar 3: กฎหมายและจรรยาบรรณ", "• Pillar 4: หัวข้อพิเศษ / วิชาเพิ่มเติม"], header_bg=COLOR_BLUE)

    draw_table_card(ax, 6.4, 6.8, 5.2, 3.4, "mst_renew_course", "รายวิชาอบรม คปภ. (36 วิชา | 3 ชม./วิชา)",
                    ["[PK] id | [FK] pillar_id", "name (ชื่อรายวิชา Canonical มาตรฐาน คปภ.)",
                     "hours (จำนวนชั่วโมงคำนวณแถบ 50 ชม.)", "note (หมายเหตุหลักสูตร)",
                     "status, display_order"], header_bg=COLOR_BLUE)

    draw_rel_line(ax, 5.5, 8.5, 6.4, 8.5, "1:N")

    draw_table_card(ax, 12.5, 6.8, 5.4, 3.4, "mst_renew_other & dates", "รอบวันอบรม (38) & Junction (82 รอบต่อ 4+)",
                    ["mst_renew_other: [FK] pillar_id, course_id, date_id",
                     "mst_renew_dates: course_date, course_date_display",
                     "start_time, end_time (ตรวจ Collision 100%)",
                     "mst_course_curriculum (80) & sub_detail (114)",
                     "+ start/end_active_datetime & active flags"], header_bg="#2563EB")

    draw_rel_line(ax, 11.6, 8.5, 12.5, 8.5, "1:N")

    # Row 2: Basic (11) | personcourse (25,421) | trn_training_result (19,082) + trn_attendance_checkin (NEW)
    draw_table_card(ax, 0.6, 1.0, 4.3, 4.7, "mst_renew_basic", "หลักสูตรมาตรฐาน (11 | 21 รอบ)",
                    ["[PK] id | agent_type", "course_name (ขอรับ/ต่อ 1–3)",
                     "[FK] date_id | status",
                     "• IsBasicCourseMatch",
                     "• ดึงครบ 21 รอบเข้าใบลงชื่อ"], header_bg="#047857")

    draw_table_card(ax, 5.4, 1.0, 4.4, 4.7, "personcourse", "วิชาที่ลงทะเบียน (25,421 แถว)",
                    ["[PK] Id | [FK] NationId", "[FK] CourseId, CourseDateId",
                     "[FK] RenewOtherId [IX]",
                     "• Composite Indexes (Export)",
                     "• รวม register.renew_other",
                     "  ครบ 103 รอบเข้าใบลงชื่อ"], header_bg=COLOR_NAVY)

    draw_table_card(ax, 10.3, 3.55, 7.6, 2.15, "trn_training_result", "ผล Stamp อบรม คปภ. / ITA Post (19,082 แถว)",
                    ["[PK] id | [FK] nation_id [IX] | person_registration_id",
                     "training_course_name, subject_names, training_status",
                     "deduction_privilege | DataTools เคลียร์ 1/2 วิชา -> persontraining5y"], header_bg=COLOR_TEAL)

    draw_table_card(ax, 10.3, 1.0, 7.6, 2.25, "trn_attendance_checkin (NEW)", "การเช็คอินเข้าห้องอบรม QR / Admin Checkbox (12 คอลัมน์)",
                    ["[PK] id | [UQ] (nation_id, session_key) | [IX] session_key",
                     "course_id, course_date_id, renew_other_id, session_label",
                     "branch_id, method ('qr'/'manual'/'batch'), checked_in_at, checked_in_by"], header_bg="#0369A1")

    draw_rel_line(ax, 7.6, 6.8, 7.6, 5.7, "Enrolls")
    draw_rel_line(ax, 12.7, 6.8, 9.8, 5.7, "Schedule", style="dashed")
    draw_rel_line(ax, 4.9, 3.35, 5.4, 3.35, "Basic")
    draw_rel_line(ax, 10.3, 4.6, 9.8, 4.6, "Stamp", color=COLOR_TEAL, lw=2.0)
    draw_rel_line(ax, 10.3, 2.1, 9.8, 2.1, "Check-in", color="#0369A1", lw=2.0)

    out_file = os.path.join(OUT_DIR, "diagram_domain3_course.png")
    plt.savefig(out_file, bbox_inches="tight", dpi=300)
    plt.close()
    print(f"Diagram 4 generated: {out_file}")


# ==============================================================================
# Diagram 5: Domain 4 - OIC Gateway Integration Data Pipeline
# ==============================================================================
def generate_diagram_5():
    fig, ax = plt.subplots(figsize=(15.5, 8.8), dpi=300)
    ax.set_xlim(0, 18)
    ax.set_ylim(0, 10.2)
    ax.axis("off")

    banner = FancyBboxPatch((0.5, 9.0), 17, 0.9, boxstyle="round,pad=0.05,rounding_size=0.1",
                            facecolor=COLOR_AMBER, edgecolor="#B45309", linewidth=1.5, zorder=2)
    ax.add_patch(banner)
    ax.text(9, 9.45, "Domain 4: OIC Gateway Integration & Data Pipeline (5 Tables)", color="white", weight="bold", ha="center", va="center", fontsize=14)

    draw_table_card(ax, 0.7, 4.7, 3.4, 3.5, "External OIC API", "ระบบบริการภายนอก คปภ.",
                    ["สำนักงาน คปภ. (OIC Gateway)", "", "• Agent / Broker License API", "• Training History Check", "• POST /api/person/refresh-oic"],
                    header_bg="#78350F", body_bg=COLOR_LIGHT_AMBER)

    draw_table_card(ax, 4.75, 4.7, 3.85, 3.5, "oic_api_request_log", "ประวัติการเรียก API ทุก Transaction",
                    ["[PK] id", "endpoint (URL คปภ. ที่เรียก)", "http_method (GET / POST)",
                     "request_payload, response_payload", "http_status (200, 400, 500)", "execution_ms (เวลาประมวลผล)"], header_bg=COLOR_AMBER)

    draw_rel_line(ax, 4.1, 6.45, 4.75, 6.45, "HTTPS")

    draw_table_card(ax, 9.25, 4.7, 3.85, 3.5, "oic_raw_api_store", "คลังจัดเก็บ Raw JSON Response",
                    ["[PK] id", "[FK] request_log_id", "id_card (เลขบัตร 13 หลัก)",
                     "raw_json (ข้อมูลต้นฉบับ คปภ.)", "is_parsed (สถานะการแปลง)", "created_at"], header_bg=COLOR_AMBER)

    draw_rel_line(ax, 8.6, 6.45, 9.25, 6.45, "1:1 Archive")

    draw_table_card(ax, 13.75, 4.7, 3.65, 3.5, "oic_agent_profile_store", "โปรไฟล์พร้อมใช้ Auto-fill",
                    ["[PK] id", "[FK] raw_store_id", "id_card (เลขบัตร 13 หลัก)",
                     "agent_name, agent_surname", "license_no, license_expire", "agent_type, company_code"], header_bg="#B45309")

    draw_rel_line(ax, 13.1, 6.45, 13.75, 6.45, "Normalize")

    draw_table_card(ax, 4.75, 0.9, 6.0, 2.7, "oic_field_mapping", "ตารางจับคู่ชื่อฟิลด์ (Schema Mapping CRUD)",
                    ["[PK] id", "source_field (ฟิลด์ API คปภ. เช่น AGENT_FNAME)",
                     "target_table (เช่น person)", "target_field (เช่น FirstNameTh)",
                     "is_active (จัดการผ่าน /admin/master-data)"], header_bg="#92400E")

    draw_table_card(ax, 11.35, 0.9, 6.05, 2.7, "oic_value_mapping", "ตารางแปลงค่ารหัสข้อมูล (Value Transform CRUD)",
                    ["[PK] id", "field_name (เช่น LICENSE_TYPE)",
                     "source_value (เช่น '01')", "target_value (เช่น 'agent')",
                     "description (จัดการผ่าน /api/admin/oic/value-mappings)"], header_bg="#92400E")

    draw_rel_line(ax, 14.9, 3.6, 14.9, 4.7, "Applies Rules", style="dashed")

    out_file = os.path.join(OUT_DIR, "diagram_domain4_oic.png")
    plt.savefig(out_file, bbox_inches="tight", dpi=300)
    plt.close()
    print(f"Diagram 5 generated: {out_file}")


# ==============================================================================
# Diagram 6: Domain 5 - Security, Dynamic RBAC, Multi-Branch Scope & Config
# ==============================================================================
def generate_diagram_6():
    fig, ax = plt.subplots(figsize=(16, 9.8), dpi=300)
    ax.set_xlim(0, 18.5)
    ax.set_ylim(0, 11.2)
    ax.axis("off")

    banner = FancyBboxPatch((0.5, 10.0), 17.5, 0.9, boxstyle="round,pad=0.05,rounding_size=0.1",
                            facecolor=COLOR_PURPLE, edgecolor="#5B21B6", linewidth=1.5, zorder=2)
    ax.add_patch(banner)
    ax.text(9.25, 10.45, "Domain 5: Security, Dynamic RBAC, Multi-Branch Scope & System Config (5 Tables)", color="white", weight="bold", ha="center", va="center", fontsize=13.5)

    # Roles
    draw_table_card(ax, 0.6, 5.4, 5.2, 4.0, "admin_roles", "บทบาทผู้ใช้งาน (7 Roles — 5 System Roles)",
                    ["[PK] Id | [UQ] RoleCode | IsSystem",
                     "• Superadmin (Level 100 — สิทธิ์สูงสุดทุกเมนู)",
                     "• Admin (Level 50 — เจ้าหน้าที่ฝ่ายฝึกอบรม)",
                     "• Viewer (Level 20 — ดูข้อมูลทั่วประเทศ Read-Only)",
                     "• branch.manager (Level 20 — ดูเฉพาะสาขาที่กำหนด — NEW)",
                     "• Applicant (Level 10 — ผู้เข้าอบรม / โปรไฟล์ตนเอง)",
                     "• + Custom Roles (Level 30 — สร้างเพิ่มได้)"], header_bg=COLOR_PURPLE)

    # Permissions
    draw_table_card(ax, 6.65, 5.4, 4.9, 4.0, "admin_role_permissions", "สิทธิ์เข้าถึงเมนูตามบทบาท (105 แถว)",
                    ["[PK] Id", "[FK] RoleId -> admin_roles.Id",
                     "[FK] MenuKey -> admin_menus.MenuKey",
                     "[UQ] (RoleId, MenuKey)",
                     "CanView (สิทธิ์ดูเมนูและข้อมูล)",
                     "CanEdit (สิทธิ์แก้ไข/เช็คอิน/จัดการ)"], header_bg=COLOR_PURPLE)

    draw_rel_line(ax, 5.8, 7.4, 6.65, 7.4, "1:N")

    # Menus
    draw_table_card(ax, 12.4, 5.4, 5.5, 4.0, "admin_menus", "เมนูระบบแบบ Dynamic (15 เมนู — UPDATED)",
                    ["[PK] Id | [UQ] MenuKey | MenuName",
                     "Category ('Admin' / 'Applicant') | Path | SortOrder",
                     "• Admin: dashboard, profile, x1, trainees,",
                     "  training_import, attendance (NEW), data_tools (NEW),",
                     "  reports, users, config, master_data, audit/system_logs",
                     "• Applicant: registration_form, my_registrations"], header_bg=COLOR_PURPLE)

    draw_rel_line(ax, 12.4, 7.4, 11.55, 7.4, "1:N")

    # Users (with NationId/Email login, Default 5-digit pass, PBKDF2-SHA512, AllowedBranchIds)
    draw_table_card(ax, 0.6, 0.6, 6.7, 4.1, "admin_users", "บัญชีผู้ใช้งานทั้งหมด (4,485 บัญชี | 41 branch.manager)",
                    ["[PK] Id | Username | FullName | Phone",
                     "[UQ] NationId (Login ด้วยบัตร ปชช. 13 หลัก ได้)",
                     "[UQ] Email (Login ด้วย Email ได้ Case-Insensitive)",
                     "PasswordHash (PBKDF2-HMAC-SHA512 | Default = 5 หลักท้าย)",
                     "[FK] Role (RoleCode) | IsActive | LastLoginAt",
                     "AllowedBranchIds (CSV รหัสสาขาที่ดูได้ — 42 สาขา)",
                     "• Auto-Sync จาก person ตอนสมัคร & Startup"], header_bg="#5B21B6")

    draw_rel_line(ax, 3.2, 5.4, 3.2, 4.7, "RoleCode (1:N)")

    # Branch Scope Link Card
    draw_table_card(ax, 9.0, 2.7, 8.9, 2.0, "mst_agent_branches (42 สาขา — Multi-Branch Enforcement)", "บังคับสิทธิ์ระดับสาขา Real-Time ผ่าน BranchScopeHelper (41 บัญชี)",
                    ["• Admin กำหนดสาขาได้หลายสาขา (ภาค 1–6) บันทึกลง AllowedBranchIds",
                     "• ครอบคลุม Dashboard, License Expiry Alert, Trainees, Reports, Stamp & Attendance",
                     "• Fail-Closed Security: หากไม่ได้กำหนดสาขา จะไม่แสดงข้อมูลใดๆ"], header_bg=COLOR_EMERALD)

    draw_rel_line(ax, 7.3, 3.7, 9.0, 3.7, "Branch Scope", color=COLOR_EMERALD, lw=2.0, style="dashed")

    # System Config
    draw_table_card(ax, 9.0, 0.6, 8.9, 1.8, "sys_config", "การตั้งค่าระบบและช่วงเวลาเปิด-ปิดรับสมัคร (Time Windows Engine)",
                    ["[PK] Id | ConfigKey ('SYSTEM_OPEN_PERIODS', 'SYSTEM_IS_ONLINE', 'APP_ENV')",
                     "ConfigValue (JSON Array ช่วงเวลาเปิด-ปิด + Countdown Timer & ประกาศบริษัท)"], header_bg="#334155")

    out_file = os.path.join(OUT_DIR, "diagram_domain5_security.png")
    plt.savefig(out_file, bbox_inches="tight", dpi=300)
    plt.close()
    print(f"Diagram 6 generated: {out_file}")


if __name__ == "__main__":
    generate_diagram_1()
    generate_diagram_2()
    generate_diagram_3()
    generate_diagram_4()
    generate_diagram_5()
    generate_diagram_6()
    print("All 6 diagrams generated successfully!")
