#!/usr/bin/env python3
"""
Idempotent cleanup script to remove bogus legacy-migration personcourse rows on
Aug/Sep 2569 mst_renew_other ids 1..17 (5 Aug, 19 Aug, 26 Aug, 2 Sep, 9 Sep).

Why this happened:
The legacy PHP/Python migration matched register.renew_other by subject name
alone when only ro#1..17 existed, attributing ~16,081 rows from Apr/May/Jun/Oct/Nov
registrants onto ro#1..17. After properly backfilling register.renew_other onto the
exact dates, those bogus rows must be removed.

Safety invariants:
- ONLY deletes personcourse rows with RenewOtherId BETWEEN 1 AND 17 where:
  1) TRIM(NationId) IS in register with non-empty renew_other, AND
  2) (TRIM(NationId), RenewOtherId) does NOT match any entry in that person's register.renew_other.
- Preserves all 5,220 exact register.renew_other matches on ro#1..17.
- Preserves all 66 new .NET registrations (not present in legacy register.renew_other).
- Preserves all TrainingResults counts (SeatAllocationHelper still unions TrainingResults).

Usage:
    python clean_bogus_aug_sep_personcourse.py <path/to/app.db> [--dry-run]
"""

import argparse
import re
import sqlite3
import sys
from collections import defaultdict


def compact(s: str | None) -> str:
    return re.sub(r"\s+", "", (s or "").strip()).lower()


def main() -> int:
    parser = argparse.ArgumentParser(description="Remove bogus legacy-migration personcourse rows on ro#1..17")
    parser.add_argument("db_path", help="Path to SQLite app.db")
    parser.add_argument("--dry-run", action="store_true", help="Inspect changes without committing")
    args = parser.parse_args()

    conn = sqlite3.connect(args.db_path)
    conn.isolation_level = None
    cur = conn.cursor()

    try:
        cur.execute("PRAGMA busy_timeout = 10000")
        cur.execute("BEGIN IMMEDIATE")

        # 1. Load ro#1..17 metadata
        cur.execute("""
            SELECT ro.id, d.course_date, d.course_date_display, c.name
            FROM mst_renew_other ro
            JOIN mst_renew_dates d ON d.id = ro.date_id
            JOIN mst_renew_course c ON c.id = ro.subject_id
            WHERE ro.id BETWEEN 1 AND 17
            ORDER BY d.course_date, ro.id
        """)
        ro17_rows = cur.fetchall()
        ro_by_date: dict[str, list[tuple[int, str]]] = defaultdict(list)
        for ro_id, _, disp, sname in ro17_rows:
            ro_by_date[compact(disp)].append((ro_id, compact(sname)))

        # Before counts per date
        cur.execute("""
            SELECT ro.date_id, d.course_date_display, COUNT(*)
            FROM personcourse pc
            JOIN mst_renew_other ro ON ro.id = pc.RenewOtherId
            JOIN mst_renew_dates d ON d.id = ro.date_id
            WHERE ro.id BETWEEN 1 AND 17
            GROUP BY ro.date_id, d.course_date_display
            ORDER BY d.course_date
        """)
        before_by_date = {r[1]: r[2] for r in cur.fetchall()}

        # 2. Parse register.renew_other for ro#1..17
        cur.execute("SELECT TRIM(national_id), renew_other FROM register WHERE national_id IS NOT NULL")
        reg_with_ro: set[str] = set()
        valid_ro17_pairs: set[tuple[str, int]] = set()
        tok_pat = re.compile(r"\[([^\]]+)\]\s*:?\s*(.+)")

        for nid, ro_str in cur.fetchall():
            nid = (nid or "").strip()
            if not nid or not ro_str or not ro_str.strip():
                continue
            reg_with_ro.add(nid)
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
                for ro_id, c_subj in ro_by_date.get(dt_k, []):
                    if c_subj and (c_subj in subj_k or subj_k in c_subj):
                        valid_ro17_pairs.add((nid, ro_id))
                        break

        # 3. Inspect personcourse rows on ro#1..17 and identify bogus rows
        cur.execute("""
            SELECT PersonCourseId, TRIM(NationId), RenewOtherId
            FROM personcourse
            WHERE RenewOtherId BETWEEN 1 AND 17
        """)
        pc17 = cur.fetchall()

        kept_exact = 0
        kept_new_dotnet = 0
        bogus_ids: list[int] = []
        for pc_id, raw_nid, ro_id in pc17:
            nid = (raw_nid or "").strip()
            if (nid, ro_id) in valid_ro17_pairs:
                kept_exact += 1
            elif nid not in reg_with_ro:
                kept_new_dotnet += 1
            else:
                bogus_ids.append(pc_id)

        deleted = 0
        if bogus_ids:
            for i in range(0, len(bogus_ids), 500):
                batch = bogus_ids[i : i + 500]
                placeholders = ",".join("?" for _ in batch)
                cur.execute(f"DELETE FROM personcourse WHERE PersonCourseId IN ({placeholders})", batch)
                deleted += cur.rowcount

        # After counts per date
        cur.execute("""
            SELECT ro.date_id, d.course_date_display, COUNT(*)
            FROM personcourse pc
            JOIN mst_renew_other ro ON ro.id = pc.RenewOtherId
            JOIN mst_renew_dates d ON d.id = ro.date_id
            WHERE ro.id BETWEEN 1 AND 17
            GROUP BY ro.date_id, d.course_date_display
            ORDER BY d.course_date
        """)
        after_by_date = {r[1]: r[2] for r in cur.fetchall()}

        cur.execute("SELECT COUNT(*) FROM personcourse")
        total_pc_after = cur.fetchone()[0]

        if args.dry_run:
            cur.execute("ROLLBACK")
            mode = "DRY-RUN (ROLLED BACK)"
        else:
            cur.execute("COMMIT")
            mode = "COMMITTED"

        print(f"=== clean_bogus_aug_sep_personcourse [{mode}] ===")
        print(f"Inspected ro#1..17 rows: {len(pc17)} (kept exact={kept_exact}, kept new .NET={kept_new_dotnet}, deleted bogus={deleted})")
        print(f"Total personcourse remaining: {total_pc_after}")
        print("Aug/Sep date comparison (personcourse only; API adds TrainingResults union):")
        for disp in sorted(before_by_date.keys()):
            print(f"  {disp}: {before_by_date[disp]} -> {after_by_date.get(disp, 0)}")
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
