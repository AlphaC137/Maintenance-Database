#!/usr/bin/env python3
"""
sop_engine.py — High-Performance Camera Review SOP Engine
Extracts camera snapshots and names from Lytehouse portal PDFs or direct image batches,
and generates client-facing Camera Review SOP Excel workbooks strictly matching
Antonio's approved standard (as seen in 'The Willow Estate.xlsx').
"""

import os
import sys
import re
import glob
import datetime as dt
from typing import List, Dict, Any, Optional, Tuple
from PIL import Image as PILImage
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.drawing.image import Image as XLImage
import fitz  # PyMuPDF

# Output Directories
REPORTS_DIR = os.environ.get("REPORTS_DIR", r"C:\Users\Stallion\Downloads\reports")
UPLOADS_DIR = os.path.join(REPORTS_DIR, "sop_uploads")
os.makedirs(REPORTS_DIR, exist_ok=True)
os.makedirs(UPLOADS_DIR, exist_ok=True)

# ---------------------------------------------------------------------------
# Style constants — measured directly from 'The Willow Estate.xlsx'
# ---------------------------------------------------------------------------
RED = "CC0000"
GREY = "808080"
LGRAY = "F5F5F5"
LGRAY2 = "F8F8F8"
DGRAY = "E8E8E8"
PLACEHOLDER_GREY = "AAAAAA"
TEXT_GREY = "555555"
PRIORITY_TEXT = "333333"
WHITE = "FFFFFF"
BLACK = "000000"
THIN_BORDER_COLOR = "CCCCCC"
ARIAL = "Arial"

def argb(hex_color: str) -> str:
    """Ensure fully-opaque 8-char ARGB string."""
    h = hex_color.upper().replace("#", "")
    return h if len(h) == 8 else f"FF{h}"

THIN = Side(style="thin", color=argb(THIN_BORDER_COLOR))
THICK = Side(style="thick", color=argb(BLACK))

def style_cell(cell, bg=None, color=BLACK, bold=False, italic=False, size=10,
               align="left", valign="center", wrap=True, border=None, rotation=0):
    cell.font = Font(name=ARIAL, size=size, bold=bold, italic=italic, color=argb(color))
    if bg:
        cell.fill = PatternFill(fill_type="solid", fgColor=argb(bg))
    cell.alignment = Alignment(horizontal=align, vertical=valign, wrap_text=wrap, text_rotation=rotation)
    if border:
        cell.border = border

def fit_image_to_box(path: str, max_w_px: int = 480, max_h_px: int = 270) -> Tuple[int, int]:
    """Scale an image preserving aspect ratio to fit inside the cell box."""
    try:
        with PILImage.open(path) as im:
            w, h = im.size
        if w <= 0 or h <= 0:
            return max_w_px, max_h_px
        ratio = w / h
        target_w = max_w_px
        target_h = max_w_px / ratio
        if target_h > max_h_px:
            target_h = max_h_px
            target_w = max_h_px * ratio
        return int(target_w), int(target_h)
    except Exception:
        return max_w_px, max_h_px

# ---------------------------------------------------------------------------
# Smart Heuristics for Suggested Adjustments and Monitoring Instructions
# ---------------------------------------------------------------------------
def generate_smart_presets(camera_name: str) -> Tuple[str, str, str]:
    """
    Generates intelligent default adjustments, monitoring instructions, and priority
    based on the camera name, function, and coverage zone.
    """
    name_lower = camera_name.lower()
    
    # Gate / Access / Entrance
    if any(k in name_lower for k in ["gate", "entrance", "exit", "boom", "access", "main gate", "turnstile"]):
        adj = "Ensure camera angle captures clear vehicle license plates and facial identification."
        inst = (
            "1. 1x Rule on the camera\n"
            "          * Rule 1: Human Detection (24/7)\n"
            "          * Rule 2: Vehicle Tailgating / Loitering Detection\n"
            "2. Instructions:\n"
            "          * Contact Armed response for any unauthorized entry or loitering near the gate.\n"
            "          * Contact the on-site Guard for any suspicious activity.\n"
            "          * Post regular situation awareness on the Whatsapp Group."
        )
        pri = "High"
        return adj, inst, pri

    # Perimeter / Fence / Boundary / Wall / Corner
    if any(k in name_lower for k in ["fence", "wall", "perimeter", "corner", "boundary", "barrier"]):
        adj = "No Suggestion — Perimeter line clear."
        inst = (
            "1. 1x Rule on the camera\n"
            "          * Rule 1: Human Detection (24/7)\n"
            "2. Instructions:\n"
            "          * Contact Armed response for any suspicious activity near the wall or perimeter.\n"
            "          * Contact the on-site Guard for any suspicious activity.\n"
            "          * Contact Armed response for any human movement after 19:00.\n"
            "          * Post regular situation awareness on the Whatsapp Group."
        )
        pri = "High"
        return adj, inst, pri

    # Street / Road / Driveway / Parking
    if any(k in name_lower for k in ["street", "road", "driveway", "parking", "avenue", "lane"]):
        adj = "Trim tree branches or foliage causing potential blind spots or lighting glare."
        inst = (
            "1. 1x Rule on the camera\n"
            "          * Rule 1: Human Detection (24/7)\n"
            "          * Rule 2: Vehicle Presence / Loitering Detection\n"
            "2. Instructions:\n"
            "          * Contact Armed response for loitering at street boundary or suspicious vehicles.\n"
            "          * Contact the on-site Guard for any suspicious activity.\n"
            "          * Post regular situation awareness on the Whatsapp Group."
        )
        pri = "Medium"
        return adj, inst, pri

    # Braai / Pool / Clubhouse / Garden / Park
    if any(k in name_lower for k in ["braai", "pool", "clubhouse", "garden", "park", "patio", "deck", "lawn"]):
        adj = "Better lighting in the area for better detection during night hours."
        inst = (
            "1. 1x Rule on the camera\n"
            "          * Rule 1: Human Detection (24/7)\n"
            "2. Instructions:\n"
            "          * Contact the on-site Guard for unauthorized gathering after curfew (22:00).\n"
            "          * Contact Armed response for suspicious movement or trespassers after hours.\n"
            "          * Post regular situation awareness on the Whatsapp Group."
        )
        pri = "Medium"
        return adj, inst, pri

    # Guardhouse / Guard Room / Office / Reception
    if any(k in name_lower for k in ["guard", "guardroom", "guardhouse", "office", "reception"]):
        adj = "No Suggestion."
        inst = (
            "1. 1x Rule on the camera\n"
            "          * Rule 1: Guard Tour / Presence Monitoring\n"
            "2. Instructions:\n"
            "          * Verify on-duty guard presence during night shifts.\n"
            "          * Post regular situation awareness on the Whatsapp Group."
        )
        pri = "Low"
        return adj, inst, pri

    # Walkway / Passage / Pathway / Flatlet / Main
    if any(k in name_lower for k in ["flat", "walkway", "path", "passage", "aisle", "corridor"]):
        adj = "No Suggestion."
        inst = (
            "1. 1x Rule on the camera\n"
            "          * Rule 1: Human Detection (24/7)\n"
            "2. Instructions:\n"
            "          * Contact Armed response for breach on walkway or passage.\n"
            "          * Contact the on-site Guard for any suspicious activity.\n"
            "          * Post regular situation awareness on the Whatsapp Group."
        )
        pri = "Low"
        return adj, inst, pri

    # Generic Default (matching The Willow Estate)
    adj = "No Suggestion"
    inst = (
        "1. 1x Rule on the camera\n"
        "          * Rule 1: Human Detection (24/7)\n"
        "2. Instructions:\n"
        "          * Contact Armed response & the on-site Guard for any suspicious activity.\n"
        "          * Post regular situation awareness on the Whatsapp Group."
    )
    pri = "Low"
    return adj, inst, pri


# ---------------------------------------------------------------------------
# PDF Parsing Logic (Lytehouse Site Overview PDFs)
# ---------------------------------------------------------------------------
def parse_lytehouse_pdf(pdf_path: str, session_folder: str, prefix: str = "day") -> Tuple[str, List[Dict[str, Any]]]:
    """
    Parses a Lytehouse browser-exported PDF.
    Extracts site name, camera labels, alert stats, and snapshot images.
    """
    doc = fitz.open(pdf_path)
    site_name = ""
    
    # 1. Detect Site Name from Page 0
    first_page = doc[0]
    blocks = first_page.get_text("blocks")
    blocks.sort(key=lambda b: (b[1], b[0]))
    for b in blocks:
        txt = b[4].strip()
        if 20 < b[1] < 65 and len(txt) > 2 and "11/" not in txt and "http" not in txt and "about:" not in txt:
            site_name = txt
            break
            
    if not site_name:
        base = os.path.splitext(os.path.basename(pdf_path))[0]
        site_name = re.sub(r"-\d{4}-\d{2}-\d{2}.*", "", base).replace("_", " ").title()

    cameras = []
    cam_index = 1
    
    for pno in range(len(doc)):
        page = doc[pno]
        p_blocks = page.get_text("blocks")
        img_list = page.get_images()
        
        # Collect valid snapshot images on this page
        img_rects = []
        for img_info in img_list:
            xref = img_info[0]
            rects = page.get_image_rects(xref)
            if rects:
                r = rects[0]
                if r.width > 50 and r.height > 50:
                    img_rects.append({"xref": xref, "rect": r, "page": pno})
                    
        # Sort image rects in reading order: top-to-bottom, left-to-right (3x3 grid)
        img_rects.sort(key=lambda item: (round(item["rect"].y0 / 60) * 60, item["rect"].x0))
        
        used_blocks = set()
        for ir in img_rects:
            r = ir["rect"]
            best_block = None
            min_dist = 9999
            for idx, b in enumerate(p_blocks):
                bx0, by0, bx1, by1, btext = b[0], b[1], b[2], b[3], b[4].strip()
                if idx in used_blocks or not btext:
                    continue
                # Block is below the snapshot image
                if (r.y1 - 15) <= by0 <= (r.y1 + 45):
                    # Horizontal overlap
                    if not (bx1 < r.x0 - 20 or bx0 > r.x1 + 20):
                        dist = abs(bx0 - r.x0) + abs(by0 - r.y1)
                        if dist < min_dist:
                            min_dist = dist
                            best_block = (idx, btext)
            
            cam_name = f"Camera {cam_index}"
            if best_block:
                used_blocks.add(best_block[0])
                lines = [l.strip() for l in best_block[1].split("\n") if l.strip()]
                if lines:
                    cam_name = lines[0]
                    if cam_name.isdigit():
                        cam_name = f"Camera {cam_name}"
            
            # Extract and save snapshot image
            img_data = doc.extract_image(ir["xref"])
            ext = img_data.get("ext", "jpg")
            filename = f"{prefix}_cam_{cam_index:02d}.{ext}"
            img_dest = os.path.join(session_folder, filename)
            with open(img_dest, "wb") as f:
                f.write(img_data["image"])
                
            adj, inst, pri = generate_smart_presets(cam_name)
            
            cameras.append({
                "n": cam_index,
                "camera_name": cam_name,
                "status": "Processing",
                "image_path": img_dest,
                "filename": filename,
                "suggested_adjustments": adj,
                "instructions": inst,
                "priority": pri,
                "alerts_today": 0,
                "alerts_week": 0
            })
            cam_index += 1

    return site_name, cameras


# ---------------------------------------------------------------------------
# Direct Image Batch Parsing Logic
# ---------------------------------------------------------------------------
def natural_sort_key(s: str):
    return [int(text) if text.isdigit() else text.lower() for text in re.split(r'(\d+)', s)]

def clean_camera_name_from_file(filename: str) -> str:
    base = os.path.splitext(filename)[0]
    # Remove common prefixes/suffixes like day_, night_, cam_, img_
    cleaned = re.sub(r'^(day|night|cam|camera|img)[\s_\-]*', '', base, flags=re.IGNORECASE)
    cleaned = re.sub(r'[\s_\-]*(day|night|snapshot|view)$', '', cleaned, flags=re.IGNORECASE)
    cleaned = cleaned.replace("_", " ").replace("-", " ").strip()
    return cleaned.title() if cleaned else base

def parse_image_batch(file_paths: List[str], session_folder: str, prefix: str = "day") -> List[Dict[str, Any]]:
    """
    Parses a batch of direct image uploads, naturally sorting them and generating smart metadata.
    """
    file_paths.sort(key=lambda p: natural_sort_key(os.path.basename(p)))
    cameras = []
    
    for idx, path in enumerate(file_paths, start=1):
        fname = os.path.basename(path)
        cam_name = clean_camera_name_from_file(fname)
        adj, inst, pri = generate_smart_presets(cam_name)
        
        cameras.append({
            "n": idx,
            "camera_name": cam_name,
            "status": "Processing",
            "image_path": path,
            "filename": fname,
            "suggested_adjustments": adj,
            "instructions": inst,
            "priority": pri,
            "alerts_today": 0,
            "alerts_week": 0
        })
        
    return cameras


# ---------------------------------------------------------------------------
# Match Night Views with Day Cameras
# ---------------------------------------------------------------------------
def match_night_cameras(day_cameras: List[Dict[str, Any]], night_cameras: List[Dict[str, Any]]):
    """
    Matches night camera snapshots to day cameras either by name or by index.
    """
    # Create lookup map by normalized name
    night_by_name = {}
    for nc in night_cameras:
        norm = re.sub(r'[^a-z0-9]', '', nc["camera_name"].lower())
        if norm:
            night_by_name[norm] = nc

    for idx, dc in enumerate(day_cameras):
        norm = re.sub(r'[^a-z0-9]', '', dc["camera_name"].lower())
        matched = night_by_name.get(norm)
        if not matched and idx < len(night_cameras):
            # Fallback to index match
            matched = night_cameras[idx]
            
        if matched:
            dc["night_image"] = matched.get("image_path")
            dc["night_filename"] = matched.get("filename")
        else:
            dc["night_image"] = None
            dc["night_filename"] = None


# ---------------------------------------------------------------------------
# Workbook Builder strictly adhering to 'The Willow Estate.xlsx'
# ---------------------------------------------------------------------------
def build_sop_workbook(
    site_name: str,
    sheet_name: str,
    cameras: List[Dict[str, Any]],
    output_path: str,
    title: Optional[str] = None,
    footer_note: Optional[str] = None
) -> str:
    """
    Builds the exact client-ready Camera Review SOP workbook.
    """
    total = len(cameras)
    processing_count = sum(1 for c in cameras if c.get("status") == "Processing")
    offline_count = total - processing_count
    title = title or f"{site_name} \u2014 Camera Review Sheet"
    footer_note = footer_note or ""

    wb = Workbook()
    ws = wb.active
    clean_sheet_name = sheet_name[:31].replace(":", "").replace("/", "").replace("\\", "").replace("?", "").replace("*", "")
    ws.title = clean_sheet_name or "Camera_Review_Sheet"

    # Sheet layout properties
    ws.sheet_view.showGridLines = False
    ws.sheet_view.zoomScale = 57
    ws.freeze_panes = "A4"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True

    # Column widths matching The Willow Estate spec (7 columns: A to G):
    # A=6 (CAM #), B=50 (DAY IMAGE), C=50 (NIGHT IMAGE), D=4 (SIDE LABEL), E=30 (ADJUSTMENTS), F=4 (SIDE LABEL), G=70 (INSTRUCTIONS)
    widths = {"A": 6, "B": 50, "C": 50, "D": 4, "E": 30, "F": 4, "G": 70}
    for col, w in widths.items():
        ws.column_dimensions[col].width = w

    row = 1

    # --- Row 1: Title bar ---
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=7)
    c = ws.cell(row=row, column=1, value=title)
    style_cell(c, bg=RED, color=WHITE, bold=True, size=16, align="center")
    ws.row_dimensions[row].height = 30
    row += 1

    # --- Row 2: Info bar ---
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=7)
    today_str = dt.date.today().strftime("%d %B %Y")
    info_parts = [
        f"Site: {site_name}",
        f"Total Cameras: {total}",
        f"Processing: {processing_count}",
        f"Offline: {offline_count}",
        f"Date: {today_str}",
    ]
    c = ws.cell(row=row, column=1, value="   |   ".join(info_parts))
    style_cell(c, bg=WHITE, color=TEXT_GREY, italic=True, size=10, align="left")
    ws.row_dimensions[row].height = 19.5
    row += 1

    # --- Row 3: Column headers ---
    headers = {
        1: "CAM #",
        2: "CAMERA DAY VIEW IMAGE",
        3: "CAMERA NIGHT VIEW IMAGE",
        5: "SUGGESTED ADJUSTMENTS",
        7: "INSTRUCTIONS",
    }
    header_border = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
    for col in range(1, 8):
        c = ws.cell(row=row, column=col, value=headers.get(col))
        style_cell(c, bg=GREY, color=WHITE, bold=True, size=9, align="center", border=header_border)
    ws.row_dimensions[row].height = 24
    row += 1

    # --- Camera rows ---
    IMG_ROW_HEIGHT = 229.5
    max_img_h_px = int(IMG_ROW_HEIGHT * 1.333) - 24
    max_img_w_px = int(widths["B"] * 7 + 5) - 20

    for idx, cam in enumerate(cameras, start=1):
        status = cam.get("status", "Processing")
        day_image = cam.get("day_image") or cam.get("dayImage") or cam.get("image_path")
        night_image = cam.get("night_image") or cam.get("nightImage")
        adjustments = cam.get("adjustments") or cam.get("suggestedAdjustments") or cam.get("suggested_adjustments") or "No Suggestion"
        instructions = cam.get("instructions") or ""
        cam_num = cam.get("n", idx)
        cam_name = cam.get("camera_name") or cam.get("cameraName") or f"Camera {cam_num:02d}"

        # Camera Header Banner (Red bar)
        label = f"CAMERA {cam_num:02d} — {cam_name.upper()}"
        if status == "Offline":
            label += " (OFFLINE)"

        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=7)
        c = ws.cell(row=row, column=1, value=label)
        style_cell(c, bg=RED, color=WHITE, bold=True, size=10, align="left")
        ws.row_dimensions[row].height = 18
        row += 1

        # Data Row
        data_row = row
        ws.row_dimensions[data_row].height = IMG_ROW_HEIGHT

        # Col A: Number
        c = ws.cell(row=data_row, column=1, value=cam_num)
        style_cell(c, bg=LGRAY, color=RED, bold=True, size=16, align="center", border=Border(top=THIN, right=THICK))

        box_border = Border(left=THICK, right=THICK, top=THICK, bottom=THICK)

        # Col B: Day Image
        c = ws.cell(row=data_row, column=2)
        if day_image and os.path.exists(day_image):
            style_cell(c, bg=LGRAY2, border=box_border)
            w, h = fit_image_to_box(day_image, max_img_w_px, max_img_h_px)
            xl_img = XLImage(day_image)
            xl_img.width, xl_img.height = w, h
            ws.add_image(xl_img, f"B{data_row}")
        else:
            style_cell(c, bg=LGRAY2, color=PLACEHOLDER_GREY, italic=True, size=9, align="center", border=box_border)
            c.value = "OFFLINE \u2014 No snapshot available" if status == "Offline" else "Day view not provided"

        # Col C: Night Image
        c = ws.cell(row=data_row, column=3)
        if night_image and os.path.exists(night_image):
            style_cell(c, bg=DGRAY, border=box_border)
            w, h = fit_image_to_box(night_image, max_img_w_px, max_img_h_px)
            xl_img = XLImage(night_image)
            xl_img.width, xl_img.height = w, h
            ws.add_image(xl_img, f"C{data_row}")
        else:
            style_cell(c, bg=DGRAY, color=PLACEHOLDER_GREY, italic=True, size=9, align="center", border=box_border)
            c.value = "OFFLINE \u2014 No snapshot available" if status == "Offline" else "Night view not provided"

        # Col D: Rotated Side Label — SUGGESTED ADJUSTMENTS
        c = ws.cell(row=data_row, column=4, value="SUGGESTED ADJUSTMENTS")
        style_cell(c, bg=GREY, color=WHITE, bold=True, size=8, align="center", border=Border(left=THICK, top=THIN), rotation=90)

        # Col E: Suggested Adjustments Content
        c = ws.cell(row=data_row, column=5, value=adjustments)
        style_cell(c, bg=WHITE, color=BLACK, bold=True, size=10, align="center", border=Border(top=THIN))

        # Col F: Rotated Side Label — INSTRUCTIONS
        c = ws.cell(row=data_row, column=6, value="INSTRUCTIONS")
        style_cell(c, bg=RED, color=WHITE, bold=True, size=8, align="center", border=Border(top=THIN), rotation=90)

        # Col G: Instructions Content
        c = ws.cell(row=data_row, column=7, value=instructions)
        style_cell(c, bg=WHITE, color=BLACK, bold=False, size=9, align="left", valign="top", border=Border(top=THIN))

        row += 1

    # --- Footer bar ---
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=7)
    footer_parts = [f"Site: {site_name}", f"Total Cameras: {total}"]
    if footer_note:
        footer_parts.append(footer_note)
    footer_text = "   |   ".join(footer_parts)
    c = ws.cell(row=row, column=1, value=footer_text)
    style_cell(c, bg=LGRAY, color=TEXT_GREY, italic=True, size=9, align="left")
    ws.row_dimensions[row].height = 19.5

    os.makedirs(os.path.dirname(output_path) or ".", exist_ok=True)
    wb.save(output_path)
    return output_path


# ---------------------------------------------------------------------------
# History and Archive helper
# ---------------------------------------------------------------------------
def list_sop_history(reports_dir: str = REPORTS_DIR) -> List[Dict[str, Any]]:
    files = glob.glob(os.path.join(reports_dir, "*SOP*.xlsx")) + glob.glob(os.path.join(reports_dir, "*sop*.xlsx"))
    files = list(set(files))
    results = []
    for f in files:
        fname = os.path.basename(f)
        stat = os.stat(f)
        mod_time = dt.datetime.fromtimestamp(stat.st_mtime).isoformat()
        size_kb = round(stat.st_size / 1024, 1)
        results.append({
            "filename": fname,
            "filePath": f,
            "sizeKb": size_kb,
            "modified": mod_time,
            "downloadUrl": f"/api/sop/download/{fname}"
        })
    results.sort(key=lambda x: x["modified"], reverse=True)
    return results
