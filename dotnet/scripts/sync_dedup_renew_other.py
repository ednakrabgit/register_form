#!/usr/bin/env python3
"""
Idempotent deduplication & backfill script for:
1. mst_renew_other: removes duplicate (date_id, subject_id) rows and re-points
   personcourse.RenewOtherId / trn_attendance_checkin.renew_other_id to the canonical row.
2. personcourse: deduplicates (NationId, RenewOtherId) and (NationId, CourseId, CourseDateId)
   keeping at most 1 transaction per person per course/round (preferring SeatStatus='confirmed').
3. register.renew_other -> personcourse backfill: ensures every valid "[Date] : Subject"
   registration in register.renew_other (including 25 Nov 2569, etc.) has a corresponding
   canonical personcourse transaction.

Usage:
    python sync_dedup_renew_other.py <path/to/app.db> [--dry-run]
"""

import argparse
import re
import sqlite3
import sys
from collections import defaultdict


def compact(s: str | None) -> str:
    return re.sub(r"\s+", "", (s or "").strip()).lower()


def main() -> int:
    parser = argparse.ArgumentParser(description="Deduplicate mst_renew_other & personcourse and backfill register.renew_other")
    parser.add_argument("db_path", help="Path to SQLite app.db")
    parser.add_argument("--dry-run", action="store_true", help="Inspect and print changes without committing")
    args = parser.parse_args()

    conn = sqlite3.connect(args.db_path)
    conn.isolation_level = None  # manual transaction control
    cur = conn.cursor()

    try:
        cur.execute("PRAGMA busy_timeout = 10000")
        cur.execute("BEGIN IMMEDIATE")

        # --- Step 1: Deduplicate mst_renew_other by (date_id, subject_id) ---
        cur.execute("""
            SELECT ro.id, ro.date_id, ro.subject_id, LOWER(TRIM(COALESCE(ro.status, 'active'))),
                   (SELECT COUNT(*) FROM personcourse pc WHERE pc.RenewOtherId = ro.id) AS pc_cnt
            FROM mst_renew_other ro
            ORDER BY ro.date_id, ro.subject_id,
                     CASE WHEN LOWER(TRIM(COALESCE(ro.status, 'active'))) = 'active' THEN 0 ELSE 1 END,
                     pc_cnt DESC, ro.id ASC
        """)
        ro_rows = cur.fetchall()
        ro_before = len(ro_rows)

        groups = defaultdict(list)
        for ro_id, date_id, subj_id, status_norm, pc_cnt in ro_rows:
            groups[(date_id, subj_id)].append((ro_id, status_norm, pc_cnt))

        remap_ro: dict[int, int] = {}
        dup_ro_ids: list[int] = []
        for (date_id, subj_id), items in groups.items():
            keep_id = items[0][0]
            for ro_id, _, _ in items[1:]:
                remap_ro[ro_id] = keep_id
                dup_ro_ids.append(ro_id)

        # Check if trn_attendance_checkin exists and has renew_other_id
        cur.execute("PRAGMA table_info(trn_attendance_checkin)")
        att_cols = {c[1] for c in cur.fetchall()}

        repointed_pc = 0
        repointed_att = 0
        for old_id, keep_id in remap_ro.items():
            cur.execute("UPDATE personcourse SET RenewOtherId = ? WHERE RenewOtherId = ?", (keep_id, old_id))
            repointed_pc += cur.rowcount
            if "renew_other_id" in att_cols:
                cur.execute("UPDATE trn_attendance_checkin SET renew_other_id = ? WHERE renew_other_id = ?", (keep_id, old_id))
                repointed_att += cur.rowcount

        if dup_ro_ids:
            placeholders = ",".join("?" for _ in dup_ro_ids)
            cur.execute(f"DELETE FROM mst_renew_other WHERE id IN ({placeholders})", dup_ro_ids)

        cur.execute("SELECT COUNT(*) FROM mst_renew_other")
        ro_after = cur.fetchone()[0]

        # --- Step 2: Deduplicate personcourse ---
        # 2a. (NationId, RenewOtherId) where RenewOtherId IS NOT NULL
        cur.execute("""
            SELECT PersonCourseId, TRIM(NationId), RenewOtherId,
                   CASE WHEN LOWER(TRIM(COALESCE(SeatStatus, 'confirmed'))) != 'waitlist' THEN 0 ELSE 1 END AS prio
            FROM personcourse
            WHERE RenewOtherId IS NOT NULL AND NationId IS NOT NULL AND TRIM(NationId) != ''
            ORDER BY prio ASC, PersonCourseId ASC
        """)
        seen_ro_pairs: set[tuple[str, int]] = set()
        dup_pc_ro_ids: list[int] = []
        for pc_id, nid, ro_id, _ in cur.fetchall():
            key = (nid, ro_id)
            if key in seen_ro_pairs:
                dup_pc_ro_ids.append(pc_id)
            else:
                seen_ro_pairs.add(key)

        # 2b. (NationId, CourseId, CourseDateId) where RenewOtherId IS NULL
        cur.execute("""
            SELECT PersonCourseId, TRIM(NationId), CourseId, CourseDateId,
                   CASE WHEN LOWER(TRIM(COALESCE(SeatStatus, 'confirmed'))) != 'waitlist' THEN 0 ELSE 1 END AS prio
            FROM personcourse
            WHERE RenewOtherId IS NULL AND NationId IS NOT NULL AND TRIM(NationId) != ''
            ORDER BY prio ASC, PersonCourseId ASC
        """)
        seen_basic_pairs: set[tuple[str, int | None, int | None]] = set()
        dup_pc_basic_ids: list[int] = []
        for pc_id, nid, cid, cdid, _ in cur.fetchall():
            key = (nid, cid, cdid)
            if key in seen_basic_pairs:
                dup_pc_basic_ids.append(pc_id)
            else:
                seen_basic_pairs.add(key)

        all_dup_pc = dup_pc_ro_ids + dup_pc_basic_ids
        if all_dup_pc:
            for idx in range(0, len(all_dup_pc), 500):
                batch = all_dup_pc[idx : idx + 500]
                placeholders = ",".join("?" for _ in batch)
                cur.execute(f"DELETE FROM personcourse WHERE PersonCourseId IN ({placeholders})", batch)

        # --- Step 3: Backfill missing (NationId, RenewOtherId) from register.renew_other ---
        cur.execute("""
            SELECT ro.id, d.course_date_display, c.name
            FROM mst_renew_other ro
            JOIN mst_renew_dates d ON d.id = ro.date_id
            JOIN mst_renew_course c ON c.id = ro.subject_id
            WHERE LOWER(TRIM(COALESCE(ro.status, 'active'))) = 'active'
            ORDER BY ro.id ASC
        """)
        ro_by_date: dict[str, list[tuple[int, str]]] = defaultdict(list)
        for ro_id, date_disp, subj_name in cur.fetchall():
            ro_by_date[compact(date_disp)].append((ro_id, compact(subj_name)))

        cur.execute("SELECT TRIM(NationId) FROM person WHERE NationId IS NOT NULL AND TRIM(NationId) != ''")
        valid_persons = {r[0] for r in cur.fetchall()}

        cur.execute("""
            SELECT r.national_id, r.course_type, r.renew_other
            FROM register r
            WHERE r.renew_other IS NOT NULL AND TRIM(r.renew_other) != ''
              AND r.national_id IS NOT NULL AND TRIM(r.national_id) != ''
        """)
        tok_pat = re.compile(r"\[([^\]]+)\]\s*:?\s*(.+)")
        inserts: list[tuple[str, int, int]] = []

        for raw_nid, ctype, ro_str in cur.fetchall():
            nid = raw_nid.strip()
            if nid not in valid_persons:
                continue
            course_id = 9 if (ctype or "").strip() == "ตัวแทน" else 10
            norm_str = re.sub(r",\s*(?=\[?Pillar)", ";", ro_str)
            for raw_part in re.split(r"[;\r\n]+", norm_str):
                part = raw_part.strip().rstrip(",")
                if not part:
                    continue
                part2 = re.sub(r"^\[?Pillar\s*\d+\]\s*", "", part, flags=re.IGNORECASE).strip()
                m = tok_pat.match(part2)
                if not m:
                    continue
                dt_k = compact(m.group(1))
                subj_k = compact(m.group(2))
                candidates = ro_by_date.get(dt_k)
                if not candidates or not subj_k:
                    continue
                for ro_id, c_subj in candidates:
                    if c_subj and (c_subj in subj_k or subj_k in c_subj):
                        pair = (nid, ro_id)
                        if pair not in seen_ro_pairs:
                            seen_ro_pairs.add(pair)
                            inserts.append((nid, course_id, ro_id))
                        break

        if inserts:
            cur.executemany(
                "INSERT INTO personcourse (NationId, CourseId, CourseDateId, RenewOtherId, SeatStatus, WaitlistPosition) "
                "VALUES (?, ?, NULL, ?, 'confirmed', NULL)",
                inserts,
            )

        # Summary verification queries inside transaction
        cur.execute("""
            SELECT COUNT(*) FROM (
                SELECT date_id, subject_id FROM mst_renew_other GROUP BY date_id, subject_id HAVING COUNT(*) > 1
            )
        """)
        remaining_ro_dups = cur.fetchone()[0]

        cur.execute("""
            SELECT COUNT(*) FROM (
                SELECT NationId, RenewOtherId FROM personcourse WHERE RenewOtherId IS NOT NULL
                GROUP BY TRIM(NationId), RenewOtherId HAVING COUNT(*) > 1
            )
        """)
        remaining_pc_dups = cur.fetchone()[0]

        cur.execute("""
            SELECT ro.id, d.course_date_display, c.name,
                   (SELECT COUNT(DISTINCT TRIM(pc.NationId)) FROM personcourse pc WHERE pc.RenewOtherId = ro.id) AS cnt
            FROM mst_renew_other ro
            JOIN mst_renew_dates d ON d.id = ro.date_id
            JOIN mst_renew_course c ON c.id = ro.subject_id
            WHERE d.course_date >= '2026-11-25' AND d.course_date < '2026-11-26'
            ORDER BY ro.pillar_id, c.name
        """)
        nov25_rows = cur.fetchall()

        if args.dry_run:
            cur.execute("ROLLBACK")
            mode = "DRY-RUN (ROLLED BACK)"
        else:
            cur.execute("COMMIT")
            mode = "COMMITTED"

        print(f"=== sync_dedup_renew_other [{mode}] ===")
        print(f"mst_renew_other rows: {ro_before} -> {ro_after} (removed {len(dup_ro_ids)} duplicates, remaining dup groups={remaining_ro_dups})")
        print(f"Repointed refs: personcourse={repointed_pc}, trn_attendance_checkin={repointed_att}")
        print(f"Removed duplicate personcourse rows: ro_dups={len(dup_pc_ro_ids)}, basic_dups={len(dup_pc_basic_ids)}, remaining ro_dups={remaining_pc_dups}")
        print(f"Backfilled personcourse rows from register.renew_other: {len(inserts)}")
        print("Nov 25, 2569 subjects:")
        for ro_id, dt_disp, name, cnt in nov25_rows:
            print(f"  ro#{ro_id} | {dt_disp} | {name}: {cnt}")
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
