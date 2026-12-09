#!/usr/bin/env python3
"""
Idempotent import script for the 2570 (2027) training schedule into SQLite app.db.
Follows system standards:
- Verifies all 17 Renew-4 subjects (mst_renew_course IDs 1..17) and OIC codes (mst_course_sub_detail)
- Ensures all 20 unique 2027 training dates in mst_renew_dates with Thai display & default active windows
- Inserts 24 Basic rounds (mst_renew_basic) matching 2569 course names and agent types
- Inserts 34 Renew-4 subject-date rounds (mst_renew_other) across Cycle 1 & Cycle 3 (Groups A-E)
"""

import sqlite3
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

THAI_MONTHS = [
    "",
    "มกราคม",
    "กุมภาพันธ์",
    "มีนาคม",
    "เมษายน",
    "พฤษภาคม",
    "มิถุนายน",
    "กรกฎาคม",
    "สิงหาคม",
    "กันยายน",
    "ตุลาคม",
    "พฤศจิกายน",
    "ธันวาคม",
]

DATES_2027 = [
    "2027-03-03",
    "2027-03-10",
    "2027-03-17",
    "2027-03-24",
    "2027-04-21",
    "2027-05-05",
    "2027-05-12",
    "2027-05-26",
    "2027-06-09",
    "2027-06-16",
    "2027-07-21",
    "2027-09-08",
    "2027-09-15",
    "2027-09-22",
    "2027-09-29",
    "2027-10-27",
    "2027-11-03",
    "2027-11-10",
    "2027-11-17",
    "2027-11-24",
]

BASIC_COURSE_DEFS = {
    "ตว.0": ("ขอรับใบอนุญาตเป็นตัวแทนประกันวินาศภัย", "agent"),
    "นว.0": ("ขอรับใบอนุญาตเป็นนายหน้าประกันวินาศภัย", "broker"),
    "ตว.1": ("ขอต่อใบอนุญาตเป็นตัวแทนประกันวินาศภัย 1", "agent"),
    "นว.1": ("ขอต่อใบอนุญาตเป็นนายหน้าประกันวินาศภัย 1", "broker"),
    "ตว.2": ("ขอต่อใบอนุญาตเป็นตัวแทนประกันวินาศภัย 2", "agent"),
    "นว.2": ("ขอต่อใบอนุญาตเป็นนายหน้าประกันวินาศภัย 2", "broker"),
    "ตว.3": ("ขอต่อใบอนุญาตเป็นตัวแทนประกันวินาศภัย 3", "agent"),
    "นว.3": ("ขอต่อใบอนุญาตเป็นนายหน้าประกันวินาศภัย 3", "broker"),
}

BASIC_ROUNDS_2027 = [
    ("2027-03-03", "ตว.0"),
    ("2027-03-03", "นว.0"),
    ("2027-03-10", "ตว.1"),
    ("2027-03-10", "นว.1"),
    ("2027-03-17", "ตว.2"),
    ("2027-03-17", "นว.2"),
    ("2027-03-24", "ตว.3"),
    ("2027-03-24", "นว.3"),
    ("2027-04-21", "ตว.0"),
    ("2027-04-21", "นว.0"),
    ("2027-06-16", "ตว.0"),
    ("2027-06-16", "นว.0"),
    ("2027-07-21", "ตว.0"),
    ("2027-07-21", "นว.0"),
    ("2027-09-08", "ตว.0"),
    ("2027-09-08", "นว.0"),
    ("2027-09-15", "ตว.1"),
    ("2027-09-15", "นว.1"),
    ("2027-09-22", "ตว.2"),
    ("2027-09-22", "นว.2"),
    ("2027-09-29", "ตว.3"),
    ("2027-09-29", "นว.3"),
    ("2027-10-27", "ตว.0"),
    ("2027-10-27", "นว.0"),
]

# (subject_id, pillar_id, oic_course_code)
RENEW4_GROUPS = {
    "A": [
        (1, 1, "ตนว4164203701"),
        (3, 1, "ตนว4164203710"),
        (2, 1, "ตนว4164203716"),
    ],
    "B": [
        (4, 1, "ตนว4164203708"),
        (5, 1, "ตนว4164203709"),
        (6, 1, "ตนว4164203714"),
    ],
    "C": [
        (7, 3, "ตนว4364203704"),
        (8, 3, "ตนว4364203708"),
        (9, 3, "ตนว4364203711"),
    ],
    "D": [
        (12, 1, "ตนว4164203721"),
        (10, 1, "ตนว4164203705"),
        (11, 3, "ตนว4364203705"),
        (13, 3, "ตนว4364203706"),
    ],
    "E": [
        (15, 2, "ตนว4264203702"),
        (17, 1, "ตนว4164203718"),
        (16, 1, "ตนว4164203720"),
        (14, 3, "ตนว4364203702"),
    ],
}

RENEW4_ROUNDS_2027 = [
    ("2027-04-21", "A"),
    ("2027-05-05", "B"),
    ("2027-05-12", "C"),
    ("2027-05-26", "D"),
    ("2027-06-09", "E"),
    ("2027-10-27", "A"),
    ("2027-11-03", "B"),
    ("2027-11-10", "C"),
    ("2027-11-17", "D"),
    ("2027-11-24", "E"),
]


def get_bangkok_today() -> datetime:
    bkk_tz = timezone(timedelta(hours=7))
    return datetime.now(bkk_tz).replace(tzinfo=None, hour=0, minute=0, second=0, microsecond=0)


def get_advance_days(cur: sqlite3.Cursor) -> int:
    row = cur.execute(
        "SELECT value FROM sys_config WHERE key_name = 'RENEW_COURSE_EXPIRY_DAYS_ADVANCE'"
    ).fetchone()
    if row and row[0] is not None:
        try:
            days = int(str(row[0]).strip())
            return max(0, min(365, days))
        except ValueError:
            pass
    return 30


def get_default_active_window(course_dt: datetime, advance_days: int, today_dt: datetime) -> tuple[str, str]:
    """Matches RegistrationCutoffHelper.GetDefaultActiveWindow."""
    year = course_dt.year
    jan15 = datetime(year, 1, 15, 0, 0, 0)
    dec31_end = datetime(year, 12, 31, 23, 59, 0)

    raw_end = (course_dt - timedelta(days=advance_days)).replace(hour=23, minute=59, second=0, microsecond=0)
    end_dt = dec31_end if raw_end > dec31_end else raw_end

    start_date = today_dt if today_dt > jan15 else jan15
    start_dt = start_date.replace(hour=0, minute=0, second=0, microsecond=0)

    if start_dt > end_dt:
        clamped_start = today_dt if today_dt <= end_dt else end_dt
        start_dt = clamped_start.replace(hour=0, minute=0, second=0, microsecond=0)

    return start_dt.strftime("%Y-%m-%dT%H:%M:%S"), end_dt.strftime("%Y-%m-%dT%H:%M:%S")


def format_thai_date(course_dt: datetime) -> str:
    return f"{course_dt.day} {THAI_MONTHS[course_dt.month]} {course_dt.year + 543}"


def verify_subjects(cur: sqlite3.Cursor) -> None:
    for group_key, items in RENEW4_GROUPS.items():
        for subject_id, expected_pillar, oic_code in items:
            row = cur.execute(
                """
                SELECT id, name, default_pillar_id, status, is_active_backend, is_active_frontend
                FROM mst_renew_course
                WHERE id = ?
                """,
                (subject_id,),
            ).fetchone()
            if not row:
                raise RuntimeError(f"Missing subject id={subject_id} (Group {group_key}, {oic_code}) in mst_renew_course")

            db_id, db_name, db_pillar, db_status, db_ab, db_af = row
            if db_pillar != expected_pillar:
                raise RuntimeError(
                    f"Pillar mismatch for subject id={subject_id} ({db_name}): DB has P{db_pillar}, expected P{expected_pillar}"
                )

            oic_match = cur.execute(
                """
                SELECT COUNT(*)
                FROM mst_course_sub_detail sd
                JOIN mst_course_curriculum c ON sd.curriculum_id = c.id
                WHERE c.course_type = 'renew' AND c.course_id = ? AND sd.oic_course_code = ?
                """,
                (subject_id, oic_code),
            ).fetchone()[0]
            if oic_match == 0:
                raise RuntimeError(
                    f"OIC code mismatch: subject id={subject_id} ({db_name}) does not map to {oic_code} in mst_course_sub_detail"
                )

            if db_status != "active" or db_ab != 1 or db_af != 1:
                cur.execute(
                    """
                    UPDATE mst_renew_course
                    SET status = 'active', is_active_backend = 1, is_active_frontend = 1
                    WHERE id = ?
                    """,
                    (subject_id,),
                )


def run_import(db_path: Path) -> None:
    if not db_path.exists():
        raise FileNotFoundError(f"Database file not found: {db_path}")

    conn = sqlite3.connect(str(db_path))
    conn.isolation_level = None
    cur = conn.cursor()

    try:
        cur.execute("BEGIN IMMEDIATE")

        verify_subjects(cur)
        advance_days = get_advance_days(cur)
        today_dt = get_bangkok_today()

        date_id_map: dict[str, int] = {}
        window_map: dict[str, tuple[str, str]] = {}
        dates_inserted = 0
        dates_existing = 0

        max_date_order = cur.execute("SELECT COALESCE(MAX(display_order), 0) FROM mst_renew_dates").fetchone()[0]

        for date_str in DATES_2027:
            course_dt = datetime.strptime(date_str, "%Y-%m-%d")
            course_iso = f"{date_str}T00:00:00"
            thai_disp = format_thai_date(course_dt)
            start_win, end_win = get_default_active_window(course_dt, advance_days, today_dt)
            window_map[date_str] = (start_win, end_win)

            existing = cur.execute(
                """
                SELECT id FROM mst_renew_dates
                WHERE substr(course_date, 1, 10) = ? AND status = 'active'
                ORDER BY id LIMIT 1
                """,
                (date_str,),
            ).fetchone()

            if existing:
                date_id_map[date_str] = existing[0]
                dates_existing += 1
            else:
                max_date_order += 1
                cur.execute(
                    """
                    INSERT INTO mst_renew_dates (
                        course_date_display, course_date, status, display_order,
                        is_active_backend, is_active_frontend,
                        start_active_datetime, end_active_datetime,
                        max_seats, waitlist_enabled
                    ) VALUES (?, ?, 'active', ?, 1, 1, ?, ?, 0, 0)
                    """,
                    (thai_disp, course_iso, max_date_order, start_win, end_win),
                )
                date_id_map[date_str] = cur.lastrowid
                dates_inserted += 1

        basic_inserted = 0
        basic_existing = 0
        for date_str, short_code in BASIC_ROUNDS_2027:
            course_name, agent_type = BASIC_COURSE_DEFS[short_code]
            date_id = date_id_map[date_str]
            start_win, end_win = window_map[date_str]

            existing = cur.execute(
                """
                SELECT id FROM mst_renew_basic
                WHERE course_name = ? AND agent_type = ? AND date_id = ? AND status = 'active'
                LIMIT 1
                """,
                (course_name, agent_type, date_id),
            ).fetchone()

            if existing:
                basic_existing += 1
            else:
                cur.execute(
                    """
                    INSERT INTO mst_renew_basic (
                        course_name, status, date_id, agent_type,
                        is_active_backend, is_active_frontend,
                        start_active_datetime, end_active_datetime,
                        max_seats, waitlist_enabled
                    ) VALUES (?, 'active', ?, ?, 1, 1, ?, ?, 0, 0)
                    """,
                    (course_name, date_id, agent_type, start_win, end_win),
                )
                basic_inserted += 1

        other_inserted = 0
        other_existing = 0
        max_other_order = cur.execute("SELECT COALESCE(MAX(display_order), 0) FROM mst_renew_other").fetchone()[0]

        for date_str, group_key in RENEW4_ROUNDS_2027:
            date_id = date_id_map[date_str]
            start_win, end_win = window_map[date_str]
            for subject_id, pillar_id, _ in RENEW4_GROUPS[group_key]:
                existing = cur.execute(
                    """
                    SELECT id FROM mst_renew_other
                    WHERE date_id = ? AND subject_id = ? AND status = 'active'
                    LIMIT 1
                    """,
                    (date_id, subject_id),
                ).fetchone()

                if existing:
                    other_existing += 1
                else:
                    max_other_order += 1
                    cur.execute(
                        """
                        INSERT INTO mst_renew_other (
                            pillar_id, date_id, subject_id, status, display_order,
                            is_active_backend, is_active_frontend,
                            start_active_datetime, end_active_datetime,
                            max_seats, waitlist_enabled
                        ) VALUES (?, ?, ?, 'active', ?, 1, 1, ?, ?, 0, 0)
                        """,
                        (pillar_id, date_id, subject_id, max_other_order, start_win, end_win),
                    )
                    other_inserted += 1

        cur.execute("COMMIT")

        integrity = cur.execute("PRAGMA integrity_check").fetchone()[0]
        total_dates_2027 = cur.execute(
            "SELECT COUNT(*) FROM mst_renew_dates WHERE substr(course_date, 1, 4) = '2027' AND status = 'active'"
        ).fetchone()[0]
        total_basic_2027 = cur.execute(
            """
            SELECT COUNT(*) FROM mst_renew_basic b
            JOIN mst_renew_dates d ON b.date_id = d.id
            WHERE substr(d.course_date, 1, 4) = '2027' AND b.status = 'active' AND d.status = 'active'
            """
        ).fetchone()[0]
        total_other_2027 = cur.execute(
            """
            SELECT COUNT(*) FROM mst_renew_other o
            JOIN mst_renew_dates d ON o.date_id = d.id
            WHERE substr(d.course_date, 1, 4) = '2027' AND o.status = 'active' AND d.status = 'active'
            """
        ).fetchone()[0]

        print(f"DB: {db_path}")
        print(f"advance_days: {advance_days}")
        print(f"mst_renew_dates (2027): inserted={dates_inserted}, existing={dates_existing}, total_active={total_dates_2027}")
        print(f"mst_renew_basic (2027): inserted={basic_inserted}, existing={basic_existing}, total_active={total_basic_2027}")
        print(f"mst_renew_other (2027): inserted={other_inserted}, existing={other_existing}, total_active={total_other_2027}")
        print(f"PRAGMA integrity_check: {integrity}")
    except Exception:
        cur.execute("ROLLBACK")
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("dotnet/backend/app.db")
    run_import(target)
