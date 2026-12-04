#!/usr/bin/env python3
"""
Audit and optionally fix rotated or horizontally mirrored (flipped) document images
in GCS / persondocument SQLite table using anchored Tesseract OCR (--psm 3)
matching ImageOrientationService.cs.

Usage:
  python3 audit_fix_images.py --db /work/prd_app_snap.db --mode dry-run --workers 10 --report /work/audit_full_dryrun.json
  python3 audit_fix_images.py --db /opt/register_form/dotnet/backend/app.db --mode apply --apply-from-report /tmp/audit_full_dryrun.json
"""

import argparse
import concurrent.futures
import csv
import io
import json
import os
import re
import sqlite3
import subprocess
import tempfile
import time
import unicodedata
import urllib.request
import uuid
from datetime import datetime
from typing import Dict, List, Optional, Tuple

from PIL import Image, ImageEnhance, ImageOps

try:
    from google.cloud import storage as gcs_sdk
except ImportError:
    gcs_sdk = None

BUCKET_NAME = "iptc-register"
PUBLIC_PREFIX = f"https://storage.googleapis.com/{BUCKET_NAME}/"
MAX_IMAGE_BYTES = 500_000
INITIAL_MAX_DIM = 1920
MIN_DIM = 240

STRONG_DOCUMENT_KEYWORDS = [
    "บัตรประจำตัวประชาชน", "ประจำตัวประชาชน", "ประชาชน", "เลขประจำตัว",
    "ชื่อตัวและชื่อสกุล", "เกิดวันที่", "วันออกบัตร", "วันหมดอายุ", "ศาสนา", "ที่อยู่",
    "จังหวัด", "อำเภอ", "ตำบล", "กรุงเทพ", "วิริยะ", "ประกันภัย",
    "ใบอนุญาต", "ตัวแทน", "นายหน้า", "ปริญญา", "มหาบัณฑิต",
    "thai national", "national id", "id card", "identification",
    "date of birth", "date of issue", "date of expiry", "last name",
    "religion", "address", "district", "province", "viriyah", "insurance",
    "certificate", "university",
]

THAI_ID_RE = re.compile(r"\b\d[\s-]?\d{4}[\s-]?\d{5}[\s-]?\d{2}[\s-]?\d\b")
YEAR_DATE_RE = re.compile(r"\b(19\d{2}|20\d{2}|25\d{2})\b")
OSD_ROT_RE = re.compile(r"Rotate:\s*(\d+)", re.IGNORECASE)
OSD_CONF_RE = re.compile(r"Orientation confidence:\s*([0-9]+(?:\.[0-9]+)?)", re.IGNORECASE)


def normalize_thai_for_ocr(text: str) -> str:
    if not text:
        return ""
    norm = unicodedata.normalize("NFC", text)
    return norm.replace("\u0E4D\u0E32", "\u0E33")


def count_readable_chars(text: str) -> int:
    cnt = 0
    for ch in text:
        o = ord(ch)
        if (0x0E01 <= o <= 0x0E5B) or ("A" <= ch <= "Z") or ("a" <= ch <= "z") or ("0" <= ch <= "9"):
            cnt += 1
    return cnt


def prepare_grayscale(img: Image.Image, max_dim: int) -> Image.Image:
    w, h = img.size
    m = max(w, h)
    if m > max_dim:
        scale = max_dim / float(m)
        w = max(1, int(round(w * scale)))
        h = max(1, int(round(h * scale)))
        resized = img.resize((w, h), Image.Resampling.LANCZOS)
    else:
        resized = img
    gray = resized.convert("L")
    return ImageEnhance.Contrast(gray).enhance(1.25)


def rotate_cw(img: Image.Image, deg: int) -> Image.Image:
    deg = ((deg % 360) + 360) % 360
    if deg == 90:
        return img.transpose(Image.Transpose.ROTATE_270)
    if deg == 180:
        return img.transpose(Image.Transpose.ROTATE_180)
    if deg == 270:
        return img.transpose(Image.Transpose.ROTATE_90)
    return img.copy()


def flip_horizontal(img: Image.Image) -> Image.Image:
    return img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)


def run_tesseract(img: Image.Image, args: List[str], timeout_sec: float = 12.0) -> Tuple[int, str]:
    tmp = os.path.join(tempfile.gettempdir(), f"audit_ocr_{uuid.uuid4().hex}.png")
    try:
        img.save(tmp, format="PNG")
        env = os.environ.copy()
        env["OMP_THREAD_LIMIT"] = "1"
        proc = subprocess.run(
            ["tesseract", tmp, "stdout"] + args,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=timeout_sec,
            env=env,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        return proc.returncode, proc.stdout
    except Exception:
        return -1, ""
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def detect_osd(img: Image.Image) -> Optional[Tuple[int, float]]:
    gray = prepare_grayscale(img, 1400)
    rc, out = run_tesseract(gray, ["--psm", "0", "-l", "osd"])
    if rc != 0 or not out.strip():
        return None
    m_rot = OSD_ROT_RE.search(out)
    m_conf = OSD_CONF_RE.search(out)
    if not m_rot:
        return None
    deg = int(m_rot.group(1)) % 360
    if deg not in (0, 90, 180, 270):
        deg = 0
    conf = float(m_conf.group(1)) if m_conf else 0.0
    return deg, conf


def score_ocr(gray_img: Image.Image, psm: int) -> Dict:
    rc, out = run_tesseract(gray_img, ["-l", "tha+eng", "--psm", str(psm), "tsv"])
    if rc != 0 or not out.strip():
        return {"score": 0.0, "kw": 0, "has_id": False, "sample": ""}
    score = 0.0
    words: List[str] = []
    lines = out.splitlines()
    for line in lines[1:]:
        cols = line.rstrip("\r").split("\t")
        if len(cols) < 12:
            continue
        text = normalize_thai_for_ocr(cols[11].strip())
        if not text:
            continue
        try:
            conf = float(cols[10])
        except ValueError:
            continue
        if conf < 45.0:
            continue
        valid = count_readable_chars(text)
        if valid < 2:
            continue
        if (valid / float(len(text))) < 0.6:
            continue
        score += (conf / 100.0) * min(valid, 12) * 1.6
        words.append(text)

    kw_hits = 0
    has_id = False
    if words:
        joined = normalize_thai_for_ocr(" ".join(words)).lower()
        compact = joined.replace(" ", "")
        for kw in STRONG_DOCUMENT_KEYWORDS:
            kw_l = normalize_thai_for_ocr(kw).lower()
            if kw_l in joined or kw_l.replace(" ", "") in compact:
                kw_hits += 1
                score += 35.0
        if THAI_ID_RE.search(joined):
            has_id = True
            score += 45.0
        if YEAR_DATE_RE.search(joined):
            score += 12.0

    return {
        "score": score,
        "kw": kw_hits,
        "has_id": has_id,
        "sample": " ".join(words[:14]),
    }


def has_anchor(res: Dict) -> bool:
    return res["kw"] >= 1 or res["has_id"]


def should_flip_horizontal(normal: Dict, flipped: Dict) -> bool:
    if not has_anchor(flipped):
        return False
    anchor_dom = (not has_anchor(normal)) or (flipped["kw"] >= normal["kw"] + 2 and flipped["score"] >= normal["score"] * 2.0)
    if not anchor_dom:
        return False
    return flipped["score"] >= 35.0 and flipped["score"] >= normal["score"] * 1.55 and (flipped["score"] - normal["score"]) >= 25.0


def analyze_image(img: Image.Image, doc_type: str) -> Dict:
    is_profile = doc_type.lower() == "profile"
    is_face = doc_type.lower() == "idcardface"
    stage_dim = 2400 if is_face else 1400

    # Stage 0: Fast-path upright 0° (--psm 3)
    normal_gray = prepare_grayscale(img, stage_dim)
    normal0 = score_ocr(normal_gray, 3)

    if has_anchor(normal0) and normal0["score"] >= 55.0:
        return {
            "rotate_deg": 0,
            "flip_horizontal": False,
            "method": "none",
            "normal_score": round(normal0["score"], 2),
            "flipped_score": 0.0,
            "confidence": round(normal0["score"], 2),
            "kw_hits": normal0["kw"],
            "has_id": normal0["has_id"],
            "sample": normal0["sample"][:120],
        }

    # Stage 1: Fast-path 0° mirror check (skip Profile)
    flipped0 = {"score": 0.0, "kw": 0, "has_id": False, "sample": ""}
    if not is_profile:
        flipped_gray = flip_horizontal(normal_gray)
        flipped0 = score_ocr(flipped_gray, 3)

        if is_face and max(normal0["score"], flipped0["score"]) < 15.0:
            n11 = score_ocr(normal_gray, 11)
            f11 = score_ocr(flipped_gray, 11)
            if max(n11["score"], f11["score"]) > max(normal0["score"], flipped0["score"]):
                normal0 = n11
                flipped0 = f11

        if should_flip_horizontal(normal0, flipped0):
            return {
                "rotate_deg": 0,
                "flip_horizontal": True,
                "method": "ocr-flip",
                "normal_score": round(normal0["score"], 2),
                "flipped_score": round(flipped0["score"], 2),
                "confidence": round(flipped0["score"], 2),
                "kw_hits": flipped0["kw"],
                "has_id": flipped0["has_id"],
                "sample": flipped0["sample"][:120],
            }

    # Stage 2: Rotation check (OSD first, then 4-angle --psm 6 strictly enforcing horizontal lines)
    osd = detect_osd(img)
    rot_deg = 0
    method = "none"
    rot_conf = 0.0

    if osd and osd[1] >= 4.5:
        rot_deg, rot_conf = osd
        method = "ocr-osd" if rot_deg != 0 else "none"
    else:
        base_small = prepare_grayscale(img, 960)
        best_deg = 0
        best_res = {"score": 0.0, "kw": 0, "has_id": False, "sample": ""}
        best_score = -1.0
        alt_scores = {}

        for deg in (0, 90, 180, 270):
            cand = base_small if deg == 0 else rotate_cw(base_small, deg)
            r = score_ocr(cand, 6)
            sc = r["score"] + (min(osd[1] * 4.0, 20.0) if osd and osd[0] == deg and osd[1] >= 1.5 else 0.0)
            alt_scores[deg] = sc
            if sc > best_score:
                best_score = sc
                best_deg = deg
                best_res = r

        s0 = alt_scores[0]
        if best_deg != 0 and best_score >= 35.0 and best_score >= s0 * 1.55 and (best_score - s0) >= 22.0 and has_anchor(best_res):
            rot_deg = best_deg
            rot_conf = best_score
            method = "ocr-text"
        elif osd and osd[0] != 0 and osd[1] >= 2.5 and s0 < 25.0 and alt_scores.get(osd[0], 0.0) >= s0:
            rot_deg = osd[0]
            rot_conf = osd[1]
            method = "ocr-osd"

    if rot_deg != 0:
        if not is_profile:
            rot_img = rotate_cw(img, rot_deg)
            rn_gray = prepare_grayscale(rot_img, stage_dim)
            rf_gray = flip_horizontal(rn_gray)
            rn_res = score_ocr(rn_gray, 3)
            rf_res = score_ocr(rf_gray, 3)
            if should_flip_horizontal(rn_res, rf_res):
                return {
                    "rotate_deg": rot_deg,
                    "flip_horizontal": True,
                    "method": f"{method}+flip" if method != "none" else "ocr-flip",
                    "normal_score": round(rn_res["score"], 2),
                    "flipped_score": round(rf_res["score"], 2),
                    "confidence": round(rf_res["score"], 2),
                    "kw_hits": rf_res["kw"],
                    "has_id": rf_res["has_id"],
                    "sample": rf_res["sample"][:120],
                }
        return {
            "rotate_deg": rot_deg,
            "flip_horizontal": False,
            "method": method,
            "normal_score": round(normal0["score"], 2),
            "flipped_score": round(flipped0["score"], 2),
            "confidence": round(rot_conf, 2),
            "kw_hits": 0,
            "has_id": False,
            "sample": normal0["sample"][:120],
        }

    # Stage 3: Rotated + flipped (strict semantic guard)
    if not is_profile and max(normal0["score"], flipped0["score"]) < 18.0:
        base_small = prepare_grayscale(img, 960)
        best_alt_deg = 0
        best_alt_res = None
        for deg in (90, 180, 270):
            cand = flip_horizontal(rotate_cw(base_small, deg))
            r = score_ocr(cand, 6)
            if best_alt_res is None or r["score"] > best_alt_res["score"]:
                best_alt_res = r
                best_alt_deg = deg
        if best_alt_deg != 0 and best_alt_res is not None and (best_alt_res["kw"] >= 2 or (best_alt_res["kw"] >= 1 and best_alt_res["has_id"])) and best_alt_res["score"] >= 70.0:
            return {
                "rotate_deg": best_alt_deg,
                "flip_horizontal": True,
                "method": "ocr-text+flip",
                "normal_score": round(normal0["score"], 2),
                "flipped_score": round(best_alt_res["score"], 2),
                "confidence": round(best_alt_res["score"], 2),
                "kw_hits": best_alt_res["kw"],
                "has_id": best_alt_res["has_id"],
                "sample": best_alt_res["sample"][:120],
            }

    return {
        "rotate_deg": 0,
        "flip_horizontal": False,
        "method": "none",
        "normal_score": round(normal0["score"], 2),
        "flipped_score": round(flipped0["score"], 2),
        "confidence": round(normal0["score"], 2),
        "kw_hits": normal0["kw"],
        "has_id": normal0["has_id"],
        "sample": normal0["sample"][:120],
    }


def encode_jpeg_under_limit(img: Image.Image, max_bytes: int = MAX_IMAGE_BYTES) -> bytes:
    if img.mode != "RGB":
        bg = Image.new("RGB", img.size, (255, 255, 255))
        if img.mode in ("RGBA", "LA") or ("transparency" in img.info):
            rgba = img.convert("RGBA")
            bg.paste(rgba, mask=rgba.split()[-1])
        else:
            bg = img.convert("RGB")
        img = bg

    w, h = img.size
    m = max(w, h)
    if m > INITIAL_MAX_DIM:
        scale = INITIAL_MAX_DIM / float(m)
        w = max(1, int(round(w * scale)))
        h = max(1, int(round(h * scale)))

    for _ in range(8):
        resized = img.resize((w, h), Image.Resampling.LANCZOS) if (w, h) != img.size else img
        for q in (90, 84, 76, 66, 56, 46, 36, 28):
            buf = io.BytesIO()
            resized.save(buf, format="JPEG", quality=q, optimize=True)
            data = buf.getvalue()
            if len(data) <= max_bytes:
                return data
        if max(w, h) <= MIN_DIM:
            break
        w = max(MIN_DIM, int(round(w * 0.8)))
        h = max(MIN_DIM, int(round(h * 0.8)))
    raise RuntimeError("Could not compress image under 500 KB")


def download_bytes(url: str) -> bytes:
    if url.startswith("gs://"):
        return subprocess.check_output(["gsutil", "-q", "cat", url], timeout=25)
    req = urllib.request.Request(url, headers={"User-Agent": "ViriyahImageAudit/1.0"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return resp.read()


def extract_gcs_object_name(url: str) -> Optional[str]:
    if url.startswith(PUBLIC_PREFIX):
        return url[len(PUBLIC_PREFIX):].split("?")[0].lstrip("/")
    if url.startswith(f"gs://{BUCKET_NAME}/"):
        return url[len(f"gs://{BUCKET_NAME}/"):].lstrip("/")
    return None


def process_row(row: Tuple[int, str, str, str]) -> Dict:
    doc_id, nation_id, doc_type, file_path = row
    t0 = time.time()
    try:
        raw_bytes = download_bytes(file_path)
        raw_img = Image.open(io.BytesIO(raw_bytes))
        exif = raw_img.getexif()
        exif_orient = exif.get(274, 1) if exif else 1
        exif_rotated = exif_orient not in (1, 0, None)
        img = ImageOps.exif_transpose(raw_img)
        img.load()
    except Exception as exc:
        return {
            "id": doc_id,
            "nation_id": nation_id,
            "doc_type": doc_type,
            "file_path": file_path,
            "status": "error",
            "error": str(exc),
            "needs_fix": False,
            "elapsed_s": round(time.time() - t0, 2),
        }

    res = analyze_image(img, doc_type)
    needs_fix = bool(exif_rotated or res["rotate_deg"] != 0 or res["flip_horizontal"])
    res.update({
        "id": doc_id,
        "nation_id": nation_id,
        "doc_type": doc_type,
        "file_path": file_path,
        "exif_orient": exif_orient,
        "exif_rotated": exif_rotated,
        "needs_fix": needs_fix,
        "status": "flagged" if needs_fix else "ok",
        "width": img.width,
        "height": img.height,
        "elapsed_s": round(time.time() - t0, 2),
    })
    return res


_gcs_client = None


def get_gcs_client():
    global _gcs_client
    if _gcs_client is None and gcs_sdk is not None:
        _gcs_client = gcs_sdk.Client()
    return _gcs_client


def process_apply_gcs(item: Dict) -> Dict:
    """Download original, orient/flip, backup to GCS, and upload new JPEG (no SQLite lock held)."""
    raw_bytes = download_bytes(item["file_path"])
    raw_img = Image.open(io.BytesIO(raw_bytes))
    img = ImageOps.exif_transpose(raw_img)
    img.load()
    fixed = rotate_cw(img, item["rotate_deg"]) if item.get("rotate_deg", 0) != 0 else img.copy()
    if item.get("flip_horizontal"):
        fixed = flip_horizontal(fixed)
    fixed_bytes = encode_jpeg_under_limit(fixed)

    old_url = item["file_path"]
    old_obj = extract_gcs_object_name(old_url)
    date_tag = datetime.now().strftime("%Y%m%d")
    now = datetime.now()
    new_obj = f"uploads/{now:%Y}/{now:%m}/{item['nation_id']}_{item['doc_type']}_{uuid.uuid4().hex}.jpg"
    new_public = f"{PUBLIC_PREFIX}{new_obj}"

    client = get_gcs_client()
    if client is not None:
        bucket = client.bucket(BUCKET_NAME)
        if old_obj:
            backup_obj = f"backups/orientation_fix_{date_tag}/{old_obj}"
            src_blob = bucket.blob(old_obj)
            bucket.copy_blob(src_blob, bucket, backup_obj)
            item["backup_uri"] = f"gs://{BUCKET_NAME}/{backup_obj}"
        dst_blob = bucket.blob(new_obj)
        dst_blob.cache_control = "public, max-age=31536000"
        dst_blob.upload_from_string(fixed_bytes, content_type="image/jpeg")
    else:
        if old_obj:
            backup_uri = f"gs://{BUCKET_NAME}/backups/orientation_fix_{date_tag}/{old_obj}"
            subprocess.check_call(["gsutil", "-q", "cp", f"gs://{BUCKET_NAME}/{old_obj}", backup_uri], timeout=45)
            item["backup_uri"] = backup_uri

        new_gs = f"gs://{BUCKET_NAME}/{new_obj}"
        tmp_jpg = os.path.join(tempfile.gettempdir(), f"fixed_{uuid.uuid4().hex}.jpg")
        try:
            with open(tmp_jpg, "wb") as fp:
                fp.write(fixed_bytes)
            subprocess.check_call(
                [
                    "gsutil", "-q",
                    "-h", "Content-Type:image/jpeg",
                    "-h", "Cache-Control:public, max-age=31536000",
                    "cp", tmp_jpg, new_gs,
                ],
                timeout=45,
            )
        finally:
            if os.path.exists(tmp_jpg):
                os.remove(tmp_jpg)

    item["new_file_path"] = new_public
    item["applied_at"] = now.strftime("%Y-%m-%d %H:%M:%S")
    item["applied"] = True
    return item


def apply_fix(db_path: str, item: Dict) -> None:
    process_apply_gcs(item)
    conn = sqlite3.connect(db_path, timeout=30)
    try:
        conn.execute(
            "UPDATE persondocument SET FilePath = ?, FileData = NULL, ContentType = 'image/jpeg', UploadedAt = ? WHERE Id = ?",
            (item["new_file_path"], item["applied_at"], item["id"]),
        )
        conn.commit()
    finally:
        conn.close()


def main():
    parser = argparse.ArgumentParser(description="Audit and fix rotated/mirrored images in persondocument.")
    parser.add_argument("--db", default="/opt/register_form/dotnet/backend/app.db")
    parser.add_argument("--doc-types", default="IDCard,IDCardFace,MasterDegreeDoc,LicenseDoc")
    parser.add_argument("--mode", choices=["dry-run", "apply"], default="dry-run")
    parser.add_argument("--report", default="/tmp/image_audit_report.json")
    parser.add_argument("--apply-from-report", default="")
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--nation-id", default="")
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()

    if args.mode == "apply" and args.apply_from_report:
        with open(args.apply_from_report, "r", encoding="utf-8") as fp:
            report_data = json.load(fp)
        to_fix = report_data.get("flagged", [])
        print(f"[APPLY] Applying {len(to_fix)} pre-audited fixes from {args.apply_from_report} (workers={args.workers})", flush=True)
        get_gcs_client()

        def _worker(it: Dict) -> Dict:
            try:
                return process_apply_gcs(it)
            except Exception as exc:
                it["applied"] = False
                it["apply_error"] = str(exc)
                return it

        completed_items: List[Dict] = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
            for idx, res_item in enumerate(pool.map(_worker, to_fix), start=1):
                completed_items.append(res_item)
                if res_item.get("applied"):
                    print(f"  [FIXED {idx}/{len(to_fix)}] Id={res_item['id']} NationID={res_item['nation_id']} ({res_item['doc_type']}) -> {res_item['new_file_path']}", flush=True)
                else:
                    print(f"  [ERROR {idx}/{len(to_fix)}] Id={res_item['id']} NationID={res_item['nation_id']}: {res_item.get('apply_error')}", flush=True)

        conn = sqlite3.connect(args.db, timeout=30)
        try:
            for res_item in completed_items:
                if res_item.get("applied") and res_item.get("new_file_path"):
                    conn.execute(
                        "UPDATE persondocument SET FilePath = ?, FileData = NULL, ContentType = 'image/jpeg', UploadedAt = ? WHERE Id = ?",
                        (res_item["new_file_path"], res_item["applied_at"], res_item["id"]),
                    )
            conn.commit()
        finally:
            conn.close()

        report_data["flagged"] = completed_items
        with open(args.report, "w", encoding="utf-8") as fp:
            json.dump(report_data, fp, ensure_ascii=False, indent=2)
        return

    doc_types = [d.strip() for d in args.doc_types.split(",") if d.strip()]
    placeholders = ",".join("?" for _ in doc_types)

    conn = sqlite3.connect(args.db, timeout=30)
    sql = f"""
        SELECT Id, NationID, DocumentType, FilePath
        FROM persondocument
        WHERE DocumentType IN ({placeholders})
          AND FilePath IS NOT NULL AND length(FilePath) > 0
    """
    params: List = list(doc_types)
    if args.nation_id:
        sql += " AND NationID = ?"
        params.append(args.nation_id.strip())
    sql += " ORDER BY Id"
    if args.limit > 0:
        sql += f" LIMIT {int(args.limit)}"

    rows = conn.execute(sql, params).fetchall()
    conn.close()

    total = len(rows)
    print(f"[AUDIT] Scanning {total} documents (types={doc_types}, mode={args.mode}, workers={args.workers})", flush=True)

    results: List[Dict] = []
    flagged: List[Dict] = []
    errors = 0
    t_start = time.time()

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        for idx, item in enumerate(pool.map(process_row, rows), start=1):
            if item["status"] == "error":
                errors += 1
            elif item["needs_fix"]:
                if args.mode == "apply":
                    try:
                        apply_fix(args.db, item)
                    except Exception as exc:
                        item["applied"] = False
                        item["apply_error"] = str(exc)
                flagged.append(item)
            results.append(item)

            if item["needs_fix"]:
                print(
                    f"  [FLAG] Id={item['id']} NationID={item['nation_id']} Type={item['doc_type']} "
                    f"rot={item['rotate_deg']} flip={item['flip_horizontal']} exif={item['exif_orient']} "
                    f"norm={item['normal_score']} flipS={item['flipped_score']} kw={item.get('kw_hits',0)} "
                    f"id={item.get('has_id',False)} method={item['method']} | {item.get('sample','')[:60]}",
                    flush=True,
                )
            if idx % 50 == 0 or idx == total:
                elapsed = time.time() - t_start
                print(f"[PROGRESS] {idx}/{total} scanned | flagged={len(flagged)} | errors={errors} | {elapsed:.1f}s", flush=True)

    summary = {
        "mode": args.mode,
        "db": args.db,
        "total_scanned": total,
        "flagged_count": len(flagged),
        "error_count": errors,
        "generated_at": datetime.now().isoformat(),
        "flagged": flagged,
        "errors": [r for r in results if r["status"] == "error"],
    }
    with open(args.report, "w", encoding="utf-8") as fp:
        json.dump(summary, fp, ensure_ascii=False, indent=2)

    csv_path = os.path.splitext(args.report)[0] + "_flagged.csv"
    with open(csv_path, "w", encoding="utf-8", newline="") as fp:
        fields = ["id", "nation_id", "doc_type", "rotate_deg", "flip_horizontal", "exif_orient",
                  "normal_score", "flipped_score", "kw_hits", "has_id", "method", "file_path", "sample", "applied"]
        w = csv.DictWriter(fp, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        for f_item in flagged:
            w.writerow(f_item)

    print(f"[DONE] Scanned={total}, Flagged={len(flagged)}, Errors={errors}, Report={args.report}, CSV={csv_path}", flush=True)


if __name__ == "__main__":
    main()
