#!/usr/bin/env python3
"""
Stallion Alert Activity Report Automated Engine
Provides complete ingestion, chart analysis (via RapidOCR), camera workbook normalization,
and publication-grade branded PDF generation with PyMuPDF page previews.
"""
import os
import sys
import json
import re
import shutil
import tempfile
import datetime as dt
from collections import OrderedDict
import openpyxl
import fitz # PyMuPDF
import cv2
import numpy as np
from rapidocr_onnxruntime import RapidOCR

# Canonical directories and scripts
HERE = os.path.dirname(os.path.abspath(__file__))
BASE_DIR = os.path.dirname(HERE)

LOCAL_ENGINE_DIR = os.path.join(HERE, "report_engine")
FALLBACK_SKILL_DIR = r"C:\Users\Stallion\.gemini\config\skills\stallion-alert-report"

if os.path.exists(os.path.join(LOCAL_ENGINE_DIR, "build_report.py")):
    SCRIPTS_DIR = LOCAL_ENGINE_DIR
    LOGO_PATH = os.path.join(LOCAL_ENGINE_DIR, "stallion_logo.png")
else:
    SCRIPTS_DIR = os.path.join(FALLBACK_SKILL_DIR, "scripts")
    LOGO_PATH = os.path.join(FALLBACK_SKILL_DIR, "assets", "stallion_logo.png")

BUILD_REPORT_SCRIPT = os.path.join(SCRIPTS_DIR, "build_report.py")

DEFAULT_REPORTS_DIR = r"C:\Users\Stallion\Downloads\reports" if os.name == "nt" else "/app/reports"
REPORTS_DIR = os.getenv("REPORTS_DIR", DEFAULT_REPORTS_DIR)
PREVIEWS_DIR = os.path.join(REPORTS_DIR, "previews")

os.makedirs(REPORTS_DIR, exist_ok=True)
os.makedirs(PREVIEWS_DIR, exist_ok=True)

# Common camera label typos to automatically clean
DEFAULT_CAMERA_FIXES = {
    "Gaurdhouse": "Guardhouse",
    "Gaurd": "Guard",
    "CG Gaurd Room": "CG Guard Room",
    "Gaurd Room": "Guard Room"
}

ocr_engine = None

def get_ocr():
    global ocr_engine
    if ocr_engine is None:
        ocr_engine = RapidOCR()
    return ocr_engine


def clean_camera_name(name, fixes=None):
    if not name:
        return ""
    n = str(name).strip()
    f = fixes or DEFAULT_CAMERA_FIXES
    for wrong, right in f.items():
        if wrong.casefold() == n.casefold():
            n = right
            break
    m = re.match(r'(?i)^cam(?:era)?\s*(.+)$', n)
    if m:
        n = f"Camera {m.group(1).strip()}"
    return n


def normalize_camera_export(input_path, output_path, custom_fixes=None):
    """
    Normalizes camera export (flat or multi-sheet) into a clean, one-sheet-per-site workbook.
    Returns summary dict with sites, camera counts, and alert totals.
    """
    fixes = dict(DEFAULT_CAMERA_FIXES)
    if custom_fixes and isinstance(custom_fixes, dict):
        fixes.update(custom_fixes)

    source = openpyxl.load_workbook(input_path, data_only=True)
    summary = {
        "sites": {},
        "duplicates_consolidated": [],
        "fixes_applied": []
    }

    # Check if workbook has multiple sheets (already multi-site) or 1 flat sheet
    sheet_names = source.sheetnames
    is_flat_single = False
    
    if len(sheet_names) == 1:
        first_sheet = source[sheet_names[0]]
        first_row = [str(cell.value or "").strip() for cell in first_sheet[1]]
        headers_lower = [h.casefold() for h in first_row]
        if "site" in headers_lower and "camera" in headers_lower:
            is_flat_single = True

    result = openpyxl.Workbook()
    result.remove(result.active)

    if is_flat_single:
        sheet = source[sheet_names[0]]
        rows = list(sheet.iter_rows(values_only=True))
        if not rows:
            raise ValueError("The camera export spreadsheet is empty.")
        headers = [str(v or "").strip() for v in rows[0]]
        
        def find_col(name):
            for idx, h in enumerate(headers):
                if h.casefold() == name.casefold():
                    return idx
            return -1

        site_col = find_col("Site")
        camera_col = find_col("Camera")
        alerts_col = find_col("Number of Alerts")
        if alerts_col == -1:
            alerts_col = find_col("Alerts")

        if site_col == -1 or camera_col == -1 or alerts_col == -1:
            raise ValueError(f"Required columns (Site, Camera, Number of Alerts) not found. Found: {headers}")

        sites = OrderedDict()
        for r_idx, row in enumerate(rows[1:], start=2):
            if not row or len(row) <= max(site_col, camera_col, alerts_col):
                continue
            site_raw = str(row[site_col] or "").strip()
            camera_raw = str(row[camera_col] or "").strip()
            alerts_val = row[alerts_col]

            if not site_raw or not camera_raw or not isinstance(alerts_val, (int, float)):
                continue

            # Standardize camera name
            camera_norm = clean_camera_name(camera_raw, fixes)
            if camera_norm != camera_raw:
                summary["fixes_applied"].append({"original": camera_raw, "normalized": camera_norm, "site": site_raw})

            site_name = site_raw[:31] # Excel 31-char sheet limit
            site_data = sites.setdefault(site_name, OrderedDict())

            if camera_norm in site_data:
                combined = site_data[camera_norm] + int(alerts_val)
                summary["duplicates_consolidated"].append({
                    "site": site_name,
                    "camera": camera_norm,
                    "combined_alerts": combined
                })
                site_data[camera_norm] = combined
            else:
                site_data[camera_norm] = int(alerts_val)

        for site_name, cams in sites.items():
            out_sheet = result.create_sheet(title=site_name)
            out_sheet.append(["Camera", "Number of Alerts"])
            for cam, alrt in cams.items():
                out_sheet.append([cam, alrt])
            summary["sites"][site_name] = {
                "camera_count": len(cams),
                "alerts": sum(cams.values())
            }
    else:
        # Multi-sheet workbook: iterate each sheet
        for sname in sheet_names:
            ws = source[sname]
            rows = list(ws.iter_rows(values_only=True))
            if not rows or len(rows) < 2:
                continue
            
            cams = OrderedDict()
            for row in rows[1:]:
                if not row or len(row) < 2:
                    continue
                cam_raw = str(row[0] or "").strip()
                alrt = row[1]
                if not cam_raw or not isinstance(alrt, (int, float)):
                    continue
                
                cam_norm = clean_camera_name(cam_raw, fixes)
                if cam_norm != cam_raw:
                    summary["fixes_applied"].append({"original": cam_raw, "normalized": cam_norm, "site": sname})

                cams[cam_norm] = cams.get(cam_norm, 0) + int(alrt)

            if cams:
                out_sheet = result.create_sheet(title=sname[:31])
                out_sheet.append(["Camera", "Number of Alerts"])
                for c_name, a_val in cams.items():
                    out_sheet.append([c_name, a_val])
                summary["sites"][sname[:31]] = {
                    "camera_count": len(cams),
                    "alerts": sum(cams.values())
                }

    result.save(output_path)
    summary["total_alerts"] = sum(s["alerts"] for s in summary["sites"].values())
    summary["output_path"] = output_path
    return summary


def classify_and_ocr_images(image_paths):
    """
    Takes a list of image paths, classifies each chart using fast filename heuristics,
    and runs RapidOCR where text extraction is needed.
    """
    classified = {}
    engine = None

    for path in image_paths:
        if not os.path.exists(path):
            continue
        
        fname = os.path.basename(path).lower()
        chart_type = None

        # Fast-path filename detection
        if "hourly" in fname:
            chart_type = "hourly_activity"
        elif "site alerts" in fname or ("site" in fname and "alert" in fname and "camera" not in fname):
            chart_type = "site_alerts"
        elif "site and camera" in fname or "share" in fname or "donut" in fname:
            chart_type = "site_share"
        elif "per day" in fname or "dow" in fname or "day" in fname:
            chart_type = "dow_averages"

        # Fallback to OCR if filename is ambiguous
        if not chart_type:
            if engine is None:
                engine = get_ocr()
            res, _ = engine(path)
            texts = [t[1] for t in (res or [])]
            joined = " ".join(texts).lower()

            if "hourly activity" in joined or ("average" in joined and "count" in joined and "false" in joined):
                chart_type = "hourly_activity"
            elif "site alerts" in joined or ("alerts" in joined and ("november" in joined or "october" in joined or "september" in joined or "december" in joined)):
                chart_type = "site_alerts"
            elif "alerts by site and camera" in joined or ("100%" in joined or "%" in joined and "total" in joined):
                chart_type = "site_share"
            elif "average alerts per day" in joined or ("day of week" in joined or "monday" in joined and "friday" in joined):
                chart_type = "dow_averages"

        if chart_type:
            # Run OCR on charts that require numerical extraction
            texts = []
            res = None
            if chart_type in ("site_alerts", "hourly_activity", "site_share"):
                if engine is None:
                    engine = get_ocr()
                res, _ = engine(path)
                texts = [t[1] for t in (res or [])]

            classified[chart_type] = {
                "path": path,
                "texts": texts,
                "raw_ocr": res or []
            }

    return classified


def extract_chart_data(classified, excel_summary=None):
    """
    Intelligently extracts:
    - site_share_pct
    - daily_totals
    - hourly_avg (24 values)
    - hourly_false (24 values)
    - period_start, period_end
    """
    data = {
        "company": "Stallion Integrated",
        "site_share_pct": {},
        "daily_totals": [],
        "hourly_avg": [0.0] * 24,
        "hourly_false": [0.0] * 24,
        "camera_period": "",
        "period_start": "",
        "period_end": "",
        "issued": dt.date.today().isoformat()
    }

    def centre(box):
        return (
            sum(point[0] for point in box) / len(box),
            sum(point[1] for point in box) / len(box)
        )

    def integer_labels(raw):
        labels = []
        for box, value, _score in raw:
            clean = str(value).replace(',', '').strip()
            if re.fullmatch(r'\d+', clean):
                x, y = centre(box)
                labels.append({'value': int(clean), 'x': x, 'y': y})
        return labels

    months = {name: index for index, name in enumerate(
        ('january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'), 1
    )}

    def hourly_from_line_pixels(path):
        """Read a dashboard hourly line when some white value labels are missed by OCR.

        The dashboard uses a stable teal line on a dark background. Its 24
        uniformly spaced marker positions and y-axis grid are sufficient to
        recover the displayed hourly series to the nearest tenth.
        """
        image = cv2.imread(path)
        if image is None:
            return None
        height, width = image.shape[:2]
        teal_bgr = np.array([119, 122, 57])
        mask = np.max(np.abs(image.astype(np.int16) - teal_bgr), axis=2) < 10
        # Chart geometry scales with the exported dashboard image.
        x0, x_last = int(width * .0525), int(width * .961)
        baseline, top_grid = height * .818, height * .202
        per_unit = (baseline - top_grid) / 60.0
        values = []
        for index in range(24):
            x = round(x0 + (x_last - x0) * index / 23)
            left, right = max(0, x - 14), min(width, x + 15)
            ys = np.where(mask[int(height * .14):int(height * .82), left:right])[0] + int(height * .14)
            if ys.size == 0:
                return None
            values.append(round(max(0.0, (baseline - float(ys.min())) / per_unit), 2))
        return values

    def dates_from_ocr(raw):
        found = []
        pattern = re.compile(r'(January|February|March|April|May|June|July|August|September|October|November|December)\s*(\d{1,2})[,]?\s*(\d{4})?', re.I)
        for box, value, _score in raw:
            match = pattern.search(str(value))
            if not match:
                continue
            year = int(match.group(3) or dt.date.today().year)
            try:
                date_value = dt.date(year, months[match.group(1).lower()], int(match.group(2)))
            except ValueError:
                continue
            # Dashboard date captions are rotated.  Their visual centre is
            # shifted left of the corresponding point, whereas the left-most
            # edge stays consistently aligned with the plotted x position.
            x = min(point[0] for point in box)
            _centre_x, y = centre(box)
            found.append({'date': date_value, 'x': x, 'y': y})
        return sorted(found, key=lambda item: item['x'])

    def plotted_daily_labels(raw, path):
        """Return the numeric labels positioned on the Site Alerts plot.

        The dashboard annotates each daily point directly.  This is more
        reliable than its rotated date labels, which OCR can fragment on wide
        (30-day) exports.  The y-axis scale is deliberately excluded using
        the chart image geometry.
        """
        image = cv2.imread(path)
        if image is None:
            return []
        height, width = image.shape[:2]
        labels = []
        for item in integer_labels(raw):
            if width * .04 < item['x'] < width * .99 and height * .12 < item['y'] < height * .80:
                labels.append(item)
        return sorted(labels, key=lambda item: item['x'])

    # 1. Site Share & Grand Total from 'site_share' chart
    if "site_share" in classified:
        info = classified["site_share"]
        texts = info["texts"]
        # Look for percentage values (e.g. "100%", "90.2%", "9.8%")
        for i, t in enumerate(texts):
            m = re.search(r'([\d\.]+)\s*%', t)
            if m:
                pct = float(m.group(1))
                # Look around for site name
                candidate_name = None
                for offset in [-1, -2, 1, 2]:
                    idx = i + offset
                    if 0 <= idx < len(texts):
                        cand = texts[idx].strip()
                        if cand and not re.search(r'^\d', cand) and cand.lower() not in ["total", "alerts by site and camera", "use"]:
                            candidate_name = cand
                            break
                if candidate_name:
                    data["site_share_pct"][candidate_name] = pct

    # The spreadsheet is the authoritative site list and total.  In the
    # common one-site report, use it directly rather than trusting OCR of a
    # truncated donut-chart label.
    if excel_summary and len(excel_summary.get("sites", {})) == 1:
        only_site = next(iter(excel_summary["sites"]))
        data["site_share_pct"] = {only_site: 100.0}
    # If site_share_pct not fully resolved, populate from excel summary
    elif not data["site_share_pct"] and excel_summary and excel_summary.get("sites"):
        sites_dict = excel_summary["sites"]
        total_alrts = excel_summary.get("total_alerts", 1) or 1
        for sname, sinfo in sites_dict.items():
            pct = round((sinfo["alerts"] / total_alrts) * 100, 1)
            data["site_share_pct"][sname] = pct
    elif len(data["site_share_pct"]) == 1 and excel_summary and excel_summary.get("sites"):
        # Match site name with clean excel name
        for sname in excel_summary["sites"].keys():
            data["site_share_pct"] = {sname: 100.0}
            break

    # 2. Extract Daily Totals from 'site_alerts'
    if "site_alerts" in classified:
        info = classified["site_alerts"]
        raw = info["raw_ocr"]
        dates = dates_from_ocr(raw)
        labels = plotted_daily_labels(raw, info["path"])
        if len(labels) >= 2:
            # Use every plotted annotation as a daily total.  On 30-day
            # dashboards all values are readable even where date captions are
            # partially obscured by their rotation.  Readable date captions
            # act as anchors for reconstructing the consecutive date range.
            totals = [item['value'] for item in labels]
            inferred_starts = []
            for marker in dates:
                nearest_index = min(range(len(labels)), key=lambda index: abs(labels[index]['x'] - marker['x']))
                inferred_starts.append(marker['date'] - dt.timedelta(days=nearest_index))
            if inferred_starts:
                start_date = max(set(inferred_starts), key=inferred_starts.count)
                data['period_start'] = start_date.isoformat()
                data['period_end'] = (start_date + dt.timedelta(days=len(totals) - 1)).isoformat()
            data['daily_totals'] = totals
        elif len(dates) >= 2:
            # Each point label sits directly above its date marker.  Pairing by
            # horizontal position avoids confusing the y-axis grid labels with
            # the daily alert values.
            spacing = min((dates[i + 1]['x'] - dates[i]['x'] for i in range(len(dates) - 1)), default=80)
            totals = []
            for marker in dates:
                candidates = [
                    item for item in labels
                    if abs(item['x'] - marker['x']) <= max(28, spacing * .42)
                    and item['y'] < marker['y'] - 8
                    and item['value'] != marker['date'].year
                ]
                if not candidates:
                    totals.append(None)
                    continue
                # Chart annotations are higher than any zero/false-alarm text.
                totals.append(min(candidates, key=lambda item: item['y'])['value'])
            # A label at the top of a chart can occasionally be clipped by OCR.
            # For a seven-day report only, a single missing daily value is safely
            # recoverable from the authoritative camera-export total. This is a
            # reconciliation, not an estimate.
            missing = [index for index, value in enumerate(totals) if value is None]
            if len(dates) == 7 and len(missing) == 1 and excel_summary:
                inferred = excel_summary.get('total_alerts', 0) - sum(value or 0 for value in totals)
                if inferred >= 0:
                    totals[missing[0]] = inferred
                    data['_daily_total_reconciled'] = True
            if totals and not any(value is None for value in totals):
                data['daily_totals'] = totals
                data['period_start'] = dates[0]['date'].isoformat()
                data['period_end'] = dates[-1]['date'].isoformat()

    # 3. Extract Hourly Averages
    if "hourly_activity" in classified:
        info = classified["hourly_activity"]
        raw = info["raw_ocr"]
        hourly_floats = []
        hour_markers = []
        time_pattern = re.compile(r'^(1[0-2]|0?\d):?00\s*(AM|PM)$', re.I)
        for box, text, score in raw:
            clean = text.replace(",", "").strip()
            tm = time_pattern.match(clean.replace(' ', ' '))
            if tm:
                hour = int(tm.group(1)) % 12
                if tm.group(2).upper() == 'PM':
                    hour += 12
                # The dashboard rotates hour labels. Their geometric centre is
                # shifted to the right of the matching plotted point, whereas
                # the left-most corner remains aligned with that hour's column.
                x = min(point[0] for point in box)
                _centre_x, y = centre(box)
                hour_markers.append({'hour': hour, 'x': x, 'y': y})
            if re.match(r'^\d+(\.\d+)?$', clean):
                val = float(clean)
                center_x, center_y = centre(box)
                # Ignore axis labels on far left
                if center_x > 80:
                    hourly_floats.append({"val": val, "x": center_x, "y": center_y})

        hour_markers = sorted({item['hour']: item for item in hour_markers}.values(), key=lambda item: item['hour'])
        if len(hour_markers) >= 12:
            ordered = sorted(hour_markers, key=lambda item: item['x'])
            step = (ordered[-1]['x'] - ordered[0]['x']) / max(1, len(ordered) - 1)
            hourly, false = [0.0] * 24, [0.0] * 24
            detected_bins = 0
            for marker in ordered:
                candidates = [item for item in hourly_floats if abs(item['x'] - marker['x']) <= max(24, step * .44) and item['y'] < marker['y'] - 8]
                if candidates:
                    detected_bins += 1
                    candidates.sort(key=lambda item: item['y'])
                    hourly[marker['hour']] = candidates[0]['val']
                    if len(candidates) > 1:
                        false[marker['hour']] = candidates[-1]['val']
            if sum(hourly) > 0:
                data['hourly_avg'], data['hourly_false'] = hourly, false
                data['_hourly_bins_detected'] = detected_bins
        # OCR is prone to missing a few white value labels against this dark
        # dashboard. Use the plotted teal line as a measured fallback.
        if data.get('_hourly_bins_detected', 0) < 22:
            measured = hourly_from_line_pixels(info['path'])
            if measured:
                data['hourly_avg'] = measured
                data['hourly_false'] = [0.0] * 24
                data['_hourly_bins_detected'] = 24
                data['_hourly_values_measured'] = True

    return data


def run_build_report(config_path, output_pdf_path, logo_path=None):
    """
    Executes the report generation using build_report.py logic and renders preview images.
    """
    if logo_path is None or not os.path.exists(logo_path):
        logo_path = LOGO_PATH

    # Load and validate config
    with open(config_path, "r", encoding="utf-8") as f:
        cfg = json.load(f)

    # Resolve camera_xlsx path relative to config directory
    base_dir = os.path.dirname(os.path.abspath(config_path))
    if cfg.get("camera_xlsx") and not os.path.isabs(cfg["camera_xlsx"]):
        cfg["camera_xlsx"] = os.path.join(base_dir, cfg["camera_xlsx"])

    # Ensure output directories exist
    os.makedirs(os.path.dirname(os.path.abspath(output_pdf_path)), exist_ok=True)

    # Import build_report dynamically
    sys.path.insert(0, SCRIPTS_DIR)
    import build_report

    with tempfile.TemporaryDirectory() as td:
        analysis = build_report.build(cfg, output_pdf_path, logo_path, td)

    # Render page preview PNGs using PyMuPDF
    doc = fitz.open(output_pdf_path)
    report_id = os.path.splitext(os.path.basename(output_pdf_path))[0]
    preview_folder = os.path.join(PREVIEWS_DIR, report_id)
    os.makedirs(preview_folder, exist_ok=True)

    preview_files = []
    for page_idx in range(len(doc)):
        page = doc[page_idx]
        pix = page.get_pixmap(dpi=130)
        p_name = f"page_{page_idx + 1}.png"
        p_path = os.path.join(preview_folder, p_name)
        pix.save(p_path)
        preview_files.append(p_path)

    doc.close()

    return {
        "status": "success",
        "pdf_path": output_pdf_path,
        "page_count": len(preview_files),
        "previews": preview_files,
        "total_alerts": analysis.get("total", 0),
        "sites": analysis.get("sites", []),
        "peak_date": str(analysis.get("peak", (None, None))[0]),
        "peak_alerts": analysis.get("peak", (None, None))[1],
        "step_change": analysis.get("step")
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Stallion Alert Activity Report Automated Engine CLI")
    parser.add_argument("--normalize-excel", nargs=2, metavar=("INPUT_XLSX", "OUTPUT_XLSX"))
    parser.add_argument("--generate", nargs=2, metavar=("CONFIG_JSON", "OUTPUT_PDF"))
    parser.add_argument("--analyze", nargs="+", help="Images and excel file to analyze")

    args = parser.parse_args()

    if args.normalize_excel:
        res = normalize_camera_export(args.normalize_excel[0], args.normalize_excel[1])
        print(json.dumps(res, indent=2))
    elif args.generate:
        res = run_build_report(args.generate[0], args.generate[1])
        print(json.dumps({
            "status": res["status"],
            "pdf_path": res["pdf_path"],
            "page_count": res["page_count"],
            "total_alerts": res["total_alerts"],
            "sites": res["sites"]
        }, indent=2))
    elif args.analyze:
        excel_file = None
        images = []
        for p in args.analyze:
            if p.lower().endswith(".xlsx"):
                excel_file = p
            elif p.lower().endswith((".png", ".jpg", ".jpeg")):
                images.append(p)
        
        excel_sum = None
        if excel_file:
            with tempfile.NamedTemporaryFile(suffix=".xlsx", delete=False) as tf:
                norm_path = tf.name
            excel_sum = normalize_camera_export(excel_file, norm_path)
            if os.path.exists(norm_path):
                os.remove(norm_path)

        classified = classify_and_ocr_images(images)
        extracted = extract_chart_data(classified, excel_sum)
        print(json.dumps({
            "classified_charts": list(classified.keys()),
            "extracted_data": extracted,
            "excel_summary": excel_sum
        }, indent=2))
