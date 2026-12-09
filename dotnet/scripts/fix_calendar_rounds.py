#!/usr/bin/env python3
"""
Idempotent fix script to:
1. Merge & remove the 7 ghost/typo mst_renew_other rounds into their real target rounds
   (re-pointing personcourse.RenewOtherId & trn_attendance_checkin.renew_other_id,
    deduplicating any resulting (NationId, RenewOtherId) duplicates, and deleting
    ghost mst_renew_dates rows #28 and #31 when unreferenced).
2. Restore the 9 missing Basic Course rounds (March 2569 + Sep 16, 2569) in
   mst_renew_basic so they appear in BranchRadarCalendar & RenewDates stats.

Usage:
    python fix_calendar_rounds.py <path/to/app.db> [--dry-run]
"""

import argparse
import sqlite3
import sys


GHOST_RO_MERGE_MAP: list[tuple[int, int, str]] = [
    (79, 75, "20 พ.ย. (พ.ร.บ.การทวงถามหนี้) -> 18 พ.ย."),
    (32, 42, "10 พ.ย. (การพิจารณารับประกันภัยรถยนต์) -> 25 พ.ย."),
    (60, 22, "10 พ.ย. (รู้จักประกันภัยสุขภาพ) -> 25 พ.ย."),
    (35, 50, "10 พ.ย. (ความเสี่ยงต่อความรับผิดฯ) -> 25 พ.ย."),
    (66, 47, "6 ต.ค. (เสนอขายถูกหลักฯ) -> 7 ต.ค."),
    (65, 31, "7 ต.ค. (รถยนต์ไฟฟ้า EV) -> 8 ต.ค."),
    (77, 25, "7 ต.ค. (จรรยาบรรณฯ) -> 6 ต.ค."),
]

GHOST_DATE_IDS: list[int] = [28, 31]

MISSING_BASIC_ROUNDS: list[tuple[str, int, str]] = [
    ("ขอรับใบอนุญาตเป็นนายหน้าประกันวินาศภัย", 25, "broker"),
    ("ขอรับใบอนุญาตเป็นตัวแทนประกันวินาศภัย", 24, "agent"),
    ("ขอต่อใบอนุญาตเป็นนายหน้าประกันวินาศภัย 1", 23, "broker"),
    ("ขอต่อใบอนุญาตเป็นตัวแทนประกันวินาศภัย 1", 27, "agent"),
    ("ขอต่อใบอนุญาตเป็นนายหน้าประกันวินาศภัย 2", 20, "broker"),
    ("ขอต่อใบอนุญาตเป็นตัวแทนประกันวินาศภัย 2", 26, "agent"),
    ("ขอต่อใบอนุญาตเป็นนายหน้าประกันวินาศภัย 3", 22, "broker"),
    ("ขอต่อใบอนุญาตเป็นตัวแทนประกันวินาศภัย 3", 21, "agent"),
    ("ขอรับใบอนุญาตเป็นนายหน้าประกันวินาศภัย", 19, "broker"),
]


def main() -> int:
    parser = argparse.ArgumentParser(description="Restore 9 Basic rounds and merge 7 ghost/typo Renew4 rounds")
    parser.add_argument("db_path", help="Path to SQLite app.db")
    parser.add_argument("--dry-run", action="store_true", help="Inspect changes without committing")
    args = parser.parse_args()

    conn = sqlite3.connect(args.db_path)
    conn.isolation_level = None
    cur = conn.cursor()

    try:
        cur.execute("PRAGMA busy_timeout = 10000")
        cur.execute("BEGIN IMMEDIATE")

        cur.execute("PRAGMA table_info(trn_attendance_checkin)")
        att_cols = {c[1] for c in cur.fetchall()}

        # --- Step 1: Merge & delete 7 ghost/typo mst_renew_other rows ---
        repointed_pc = 0
        repointed_att = 0
        deleted_ghost_ros = 0

        for src_ro, dst_ro, desc in GHOST_RO_MERGE_MAP:
            cur.execute("SELECT 1 FROM mst_renew_other WHERE id = ?", (src_ro,))
            src_exists = cur.fetchone() is not None
            cur.execute("SELECT 1 FROM mst_renew_other WHERE id = ?", (dst_ro,))
            dst_exists = cur.fetchone() is not None

            if not src_exists or not dst_exists:
                continue

            cur.execute("UPDATE personcourse SET RenewOtherId = ? WHERE RenewOtherId = ?", (dst_ro, src_ro))
            repointed_pc += cur.rowcount

            if "renew_other_id" in att_cols:
                cur.execute(
                    "UPDATE trn_attendance_checkin SET renew_other_id = ? WHERE renew_other_id = ?",
                    (dst_ro, src_ro),
                )
                repointed_att += cur.rowcount

            cur.execute("DELETE FROM mst_renew_other WHERE id = ?", (src_ro,))
            deleted_ghost_ros += cur.rowcount

        # Deduplicate any resulting (NationId, RenewOtherId) duplicates in personcourse
        cur.execute("""
            SELECT PersonCourseId, TRIM(NationId), RenewOtherId,
                   CASE WHEN LOWER(TRIM(COALESCE(SeatStatus, 'confirmed'))) != 'waitlist' THEN 0 ELSE 1 END AS prio
            FROM personcourse
            WHERE RenewOtherId IS NOT NULL AND NationId IS NOT NULL AND TRIM(NationId) != ''
            ORDER BY prio ASC, PersonCourseId ASC
        """)
        seen_ro_pairs: set[tuple[str, int]] = set()
        dup_pc_ids: list[int] = []
        for pc_id, nid, ro_id, _ in cur.fetchall():
            key = (nid, ro_id)
            if key in seen_ro_pairs:
                dup_pc_ids.append(pc_id)
            else:
                seen_ro_pairs.add(key)

        if dup_pc_ids:
            for i in range(0, len(dup_pc_ids), 500):
                batch = dup_pc_ids[i : i + 500]
                placeholders = ",".join("?" for _ in batch)
                cur.execute(f"DELETE FROM personcourse WHERE PersonCourseId IN ({placeholders})", batch)

        # Delete ghost mst_renew_dates if completely unreferenced
        deleted_ghost_dates = 0
        for did in GHOST_DATE_IDS:
            cur.execute("SELECT 1 FROM mst_renew_dates WHERE id = ?", (did,))
            if not cur.fetchone():
                continue
            cur.execute("SELECT COUNT(*) FROM mst_renew_other WHERE date_id = ?", (did,))
            c1 = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM mst_renew_basic WHERE date_id = ?", (did,))
            c2 = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM personcourse WHERE CourseDateId = ?", (did,))
            c3 = cur.fetchone()[0]
            if c1 == 0 and c2 == 0 and c3 == 0:
                cur.execute("DELETE FROM mst_renew_dates WHERE id = ?", (did,))
                deleted_ghost_dates += cur.rowcount

        # --- Step 2: Insert the 9 missing Basic Course rounds ---
        inserted_basics = 0
        for course_name, date_id, agent_type in MISSING_BASIC_ROUNDS:
            cur.execute("SELECT 1 FROM mst_renew_dates WHERE id = ?", (date_id,))
            if not cur.fetchone():
                raise RuntimeError(f"Expected mst_renew_dates id={date_id} not found!")
            cur.execute(
                "SELECT id FROM mst_renew_basic WHERE date_id = ? AND TRIM(course_name) = TRIM(?)",
                (date_id, course_name),
            )
            if cur.fetchone() is None:
                cur.execute(
                    """
                    INSERT INTO mst_renew_basic
                        (course_name, status, date_id, agent_type, is_active_backend, is_active_frontend,
                         start_active_datetime, end_active_datetime, max_seats, waitlist_enabled)
                    VALUES (?, 'active', ?, ?, 1, 1, NULL, NULL, 0, 0)
                    """,
                    (course_name, date_id, agent_type),
                )
                inserted_basics += 1

        # --- Verification queries inside transaction ---
        cur.execute("""
            SELECT COUNT(*) FROM (
                SELECT date_id, subject_id FROM mst_renew_other GROUP BY date_id, subject_id HAVING COUNT(*) > 1
            )
        """)
        rem_ro_dups = cur.fetchone()[0]

        cur.execute("""
            SELECT COUNT(*) FROM (
                SELECT TRIM(NationId), RenewOtherId FROM personcourse WHERE RenewOtherId IS NOT NULL
                GROUP BY TRIM(NationId), RenewOtherId HAVING COUNT(*) > 1
            )
        """)
        rem_pc_dups = cur.fetchone()[0]

        cur.execute("""
            SELECT COUNT(*) FROM mst_renew_basic
            WHERE date_id IS NOT NULL AND LOWER(TRIM(COALESCE(status, 'active'))) = 'active'
        """)
        active_basic_cnt = cur.fetchone()[0]

        cur.execute("""
            SELECT COUNT(*) FROM mst_renew_other
            WHERE LOWER(TRIM(COALESCE(status, 'active'))) = 'active'
        """)
        active_ro_cnt = cur.fetchone()[0]

        if args.dry_run:
            cur.execute("ROLLBACK")
            mode = "DRY-RUN (ROLLED BACK)"
        else:
            cur.execute("COMMIT")
            mode = "COMMITTED"

        print(f"=== fix_calendar_rounds [{mode}] ===")
        print(f"Merged ghost Renew4 rounds: deleted={deleted_ghost_ros}, repointed_pc={repointed_pc}, repointed_att={repointed_att}")
        print(f"Deduplicated personcourse rows after merge: {len(dup_pc_ids)}")
        print(f"Deleted ghost mst_renew_dates rows (28=10 Nov, 31=20 Nov): {deleted_ghost_dates}")
        print(f"Inserted missing Basic rounds: {inserted_basics}")
        print(f"Active counts: mst_renew_basic(with date_id)={active_basic_cnt}, mst_renew_other={active_ro_cnt}")
        print(f"Remaining duplicates: mst_renew_other(date_id,subject_id)={rem_ro_dups}, personcourse(NationId,RenewOtherId)={rem_pc_dups}")
        return 0
    except Exception:
        try:
            cur.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(main())
