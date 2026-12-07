import os
import re
import json
import io
import openpyxl
from PIL import Image
import zipfile
import xml.etree.ElementTree as ET

BASE_DIR = r"C:\Users\Stallion\Downloads\Maintenance-Database"
PUBLIC_DIR = os.path.join(BASE_DIR, "public", "camera_views")
SOP_DIR = r"C:\Users\Stallion\Downloads\Site Reports & SOPs"

os.makedirs(PUBLIC_DIR, exist_ok=True)

manifest = {}

# -------------------------------------------------------------
# 1. 80 STRAND
# -------------------------------------------------------------
def process_80_strand():
    site_key = "80_strand"
    site_name = "80 Strand"
    out_dir = os.path.join(PUBLIC_DIR, site_key)
    os.makedirs(out_dir, exist_ok=True)
    
    excel_path = os.path.join(SOP_DIR, "80_Strand_Camera_SOP.xlsx")
    wb = openpyxl.load_workbook(excel_path, data_only=True)
    sheet = wb.active
    
    # Map images by (row, col)
    img_map = {}
    for img in sheet._images:
        fc = getattr(img.anchor, '_from', None)
        if fc:
            img_map[(fc.row + 1, fc.col + 1)] = img

    cameras = []
    cam_num = 1
    for r in range(4, 30, 2):
        name_cell = sheet.cell(r, 1).value
        num_cell = sheet.cell(r + 1, 1).value
        if not name_cell and not num_cell:
            continue
            
        cam_title = str(name_cell or f"Camera {cam_num}").strip()
        cam_no = int(num_cell) if str(num_cell).isdigit() else cam_num
        
        # Day Image (Col 2)
        day_img = img_map.get((r + 1, 2))
        day_rel_url = None
        if day_img:
            ext = day_img.format.lower()
            fname = f"cam_{cam_no:02d}_day.{ext}"
            fpath = os.path.join(out_dir, fname)
            with open(fpath, "wb") as f:
                f.write(day_img._data())
            day_rel_url = f"/camera_views/{site_key}/{fname}"
            
        # Night Image (Col 3)
        night_img = img_map.get((r + 1, 3))
        night_rel_url = None
        if night_img:
            ext = night_img.format.lower()
            fname = f"cam_{cam_no:02d}_night.{ext}"
            fpath = os.path.join(out_dir, fname)
            with open(fpath, "wb") as f:
                f.write(night_img._data())
            night_rel_url = f"/camera_views/{site_key}/{fname}"
            
        # Adjustments & Instructions
        adj = str(sheet.cell(r + 1, 5).value or "").strip()
        if adj.upper() == "SUGGESTED ADJUSTMENTS":
            adj = str(sheet.cell(r + 1, 6).value or "").strip()
            
        inst = str(sheet.cell(r + 1, 7).value or sheet.cell(r + 1, 6).value or "").strip()
        
        # Parse rule line from instructions
        rule_type = "Human Detection (24/7)"
        rule_label = "24/7 Monitoring Vector"
        if "reception" in inst.lower():
            rule_type = "Tripwire / Intrusion"
            rule_label = "Reception (24/7)"
        elif "walkway" in inst.lower():
            rule_type = "Tripwire"
            rule_label = "Walkway (24/7)"
        elif "kerb" in inst.lower():
            rule_type = "Tripwire"
            rule_label = "Kerb Line (24/7)"
        elif "perimeter" in inst.lower():
            rule_type = "Tripwire"
            rule_label = "Perimeter Boundary Line"
            
        primary_url = day_rel_url or night_rel_url
        
        cameras.append({
            "id": f"cam_80strand_{cam_no:02d}",
            "camera_number": cam_no,
            "camera_name": cam_title,
            "site_id": "site_80_strand",
            "site_name": site_name,
            "camera_status": "Active",
            "camera_type": "Dahua / Hikvision IVS",
            "camera_view_url": primary_url,
            "camera_view_day_url": day_rel_url,
            "camera_view_night_url": night_rel_url,
            "has_baked_rules": True,
            "rule_type": rule_type,
            "rule_label": rule_label,
            "instructions": inst,
            "adjustments": adj,
            "direction": "A ⇄ B"
        })
        cam_num += 1

    manifest[site_key] = {
        "site_id": "site_80_strand",
        "site_name": site_name,
        "client_company": "80 Strand Commercial",
        "platform_name": "HikCentral / DSS Pro",
        "total_cameras": len(cameras),
        "cameras": cameras
    }
    print(f"Processed 80 Strand: {len(cameras)} cameras extracted.")

# -------------------------------------------------------------
# 2. THE NEIGHBORHOOD ESTATE
# -------------------------------------------------------------
def process_neighborhood_estate():
    site_key = "neighborhood_estate"
    site_name = "The Neighborhood Estate"
    out_dir = os.path.join(PUBLIC_DIR, site_key)
    os.makedirs(out_dir, exist_ok=True)
    
    excel_path = os.path.join(SOP_DIR, "The Neighborhood Estate SOP.xlsx")
    wb = openpyxl.load_workbook(excel_path, data_only=True)
    sheet = wb.active
    
    img_map = {}
    for img in sheet._images:
        fc = getattr(img.anchor, '_from', None)
        if fc:
            img_map[(fc.row + 1, fc.col + 1)] = img

    cameras = []
    cam_index = 1
    # Iterate through rows looking for CAMERA headers
    for r in range(4, sheet.max_row + 1, 2):
        name_cell = sheet.cell(r, 1).value
        num_cell = sheet.cell(r + 1, 1).value
        if not name_cell and not num_cell:
            continue
            
        raw_name = str(name_cell or "").strip()
        if not raw_name.startswith("CAMERA"):
            continue
            
        cam_no_val = sheet.cell(r + 1, 1).value
        try:
            cam_no = int(cam_no_val)
        except (ValueError, TypeError):
            cam_no = cam_index
            
        day_img = img_map.get((r + 1, 2))
        day_rel_url = None
        if day_img:
            ext = "jpg" if day_img.format.lower() in ["jpeg", "jpg"] else day_img.format.lower()
            fname = f"cam_{cam_index:03d}_{raw_name.replace(' ', '_')}_day.{ext}"
            fpath = os.path.join(out_dir, fname)
            with open(fpath, "wb") as f:
                f.write(day_img._data())
            day_rel_url = f"/camera_views/{site_key}/{fname}"
            
        night_img = img_map.get((r + 1, 3))
        night_rel_url = None
        if night_img:
            ext = "jpg" if night_img.format.lower() in ["jpeg", "jpg"] else night_img.format.lower()
            fname = f"cam_{cam_index:03d}_{raw_name.replace(' ', '_')}_night.{ext}"
            fpath = os.path.join(out_dir, fname)
            with open(fpath, "wb") as f:
                f.write(night_img._data())
            night_rel_url = f"/camera_views/{site_key}/{fname}"
            
        adj = str(sheet.cell(r + 1, 5).value or "").strip()
        inst = str(sheet.cell(r + 1, 7).value or "").strip()
        
        rule_type = "Perimeter Intrusion / Tripwire"
        rule_label = "Human Detection (24/7)"
        if "2x rule" in inst.lower() or "walk path" in inst.lower():
            rule_label = "Fence + Walk Path (24/7)"
        elif "human detection" in inst.lower():
            rule_label = "Human Detection (24/7)"
            
        primary_url = day_rel_url or night_rel_url
        if primary_url:
            cameras.append({
                "id": f"cam_nh_{cam_index:03d}",
                "camera_number": cam_no,
                "camera_name": f"{raw_name} - Perimeter Sector",
                "site_id": "site_s8do7zg2", # matches db id for Neighbourhood Estate Office
                "site_name": site_name,
                "camera_status": "Active",
                "camera_type": "Hikvision AcuSense Smart IP",
                "camera_view_url": primary_url,
                "camera_view_day_url": day_rel_url,
                "camera_view_night_url": night_rel_url,
                "has_baked_rules": True,
                "rule_type": rule_type,
                "rule_label": rule_label,
                "instructions": inst,
                "adjustments": adj,
                "direction": "A ⇄ B"
            })
            cam_index += 1

    manifest[site_key] = {
        "site_id": "site_s8do7zg2",
        "site_name": site_name,
        "client_company": "The Neighborhood Estate HOA",
        "platform_name": "HikCentral Professional",
        "total_cameras": len(cameras),
        "cameras": cameras
    }
    print(f"Processed The Neighborhood Estate: {len(cameras)} cameras extracted.")

# -------------------------------------------------------------
# 3. THE WILLOW ESTATE
# -------------------------------------------------------------
def process_the_willow_estate():
    site_key = "the_willow_estate"
    site_name = "The Willow Estate"
    out_dir = os.path.join(PUBLIC_DIR, site_key)
    os.makedirs(out_dir, exist_ok=True)
    
    excel_path = os.path.join(SOP_DIR, "The Willow Estate.xlsx")
    wb = openpyxl.load_workbook(excel_path, data_only=True)
    sheet = wb.active
    
    img_map = {}
    for img in sheet._images:
        fc = getattr(img.anchor, '_from', None)
        if fc:
            img_map[(fc.row + 1, fc.col + 1)] = img

    cameras = []
    cam_index = 1
    for r in range(3, sheet.max_row + 1, 2):
        name_cell = sheet.cell(r, 1).value
        num_cell = sheet.cell(r + 1, 1).value
        if not name_cell and not num_cell:
            continue
            
        raw_name = str(name_cell or f"Camera {cam_index}").strip()
        try:
            cam_no = int(num_cell)
        except (ValueError, TypeError):
            cam_no = cam_index
            
        day_img = img_map.get((r + 1, 2))
        day_rel_url = None
        if day_img:
            ext = "jpg" if day_img.format.lower() in ["jpeg", "jpg"] else day_img.format.lower()
            fname = f"cam_{cam_index:02d}_day.{ext}"
            fpath = os.path.join(out_dir, fname)
            with open(fpath, "wb") as f:
                f.write(day_img._data())
            day_rel_url = f"/camera_views/{site_key}/{fname}"
            
        night_img = img_map.get((r + 1, 3))
        night_rel_url = None
        if night_img:
            ext = "jpg" if night_img.format.lower() in ["jpeg", "jpg"] else night_img.format.lower()
            fname = f"cam_{cam_index:02d}_night.{ext}"
            fpath = os.path.join(out_dir, fname)
            with open(fpath, "wb") as f:
                f.write(night_img._data())
            night_rel_url = f"/camera_views/{site_key}/{fname}"
            
        adj = str(sheet.cell(r + 1, 5).value or "").strip()
        inst = str(sheet.cell(r + 1, 7).value or "").strip()
        
        primary_url = day_rel_url or night_rel_url
        if primary_url:
            cameras.append({
                "id": f"cam_willow_{cam_index:02d}",
                "camera_number": cam_no,
                "camera_name": f"{raw_name} - Estate Boundary",
                "site_id": "site_willow_estate",
                "site_name": site_name,
                "camera_status": "Active",
                "camera_type": "IP Bullet / Dome (IVS)",
                "camera_view_url": primary_url,
                "camera_view_day_url": day_rel_url,
                "camera_view_night_url": night_rel_url,
                "has_baked_rules": True,
                "rule_type": "Human Detection (24/7)",
                "rule_label": "Perimeter & Gate Line",
                "instructions": inst,
                "adjustments": adj,
                "direction": "A ⇄ B"
            })
            cam_index += 1

    manifest[site_key] = {
        "site_id": "site_willow_estate",
        "site_name": site_name,
        "client_company": "The Willow Estate HOA",
        "platform_name": "Dahua DSS Pro",
        "total_cameras": len(cameras),
        "cameras": cameras
    }
    print(f"Processed The Willow Estate: {len(cameras)} cameras extracted.")

# -------------------------------------------------------------
# 4. INOSPACE ALLANDALE
# -------------------------------------------------------------
def process_inospace_allandale():
    site_key = "inospace_allandale"
    site_name = "INOSPACE ALLANDALE EXCHANGE"
    out_dir = os.path.join(PUBLIC_DIR, site_key)
    os.makedirs(out_dir, exist_ok=True)
    
    excel_path = os.path.join(SOP_DIR, "Inospace_Allandale.xlsx")
    wb = openpyxl.load_workbook(excel_path, data_only=True)
    sheet = wb.active
    
    img_map = {}
    for img in sheet._images:
        fc = getattr(img.anchor, '_from', None)
        if fc:
            img_map[(fc.row + 1, fc.col + 1)] = img

    cameras = []
    cam_index = 1
    # Rows step by 15: 5, 20, 35, 50, 65...
    for r in range(5, 300, 15):
        name_cell = sheet.cell(r - 1, 1).value
        num_cell = sheet.cell(r, 1).value
        if not name_cell and not num_cell:
            continue
            
        raw_name = str(name_cell or f"Camera {cam_index}").strip()
        try:
            cam_no = int(num_cell)
        except (ValueError, TypeError):
            cam_no = cam_index
            
        day_img = img_map.get((r, 2))
        day_rel_url = None
        if day_img:
            ext = "jpg" if day_img.format.lower() in ["jpeg", "jpg"] else day_img.format.lower()
            fname = f"cam_{cam_index:02d}_day.{ext}"
            fpath = os.path.join(out_dir, fname)
            with open(fpath, "wb") as f:
                f.write(day_img._data())
            day_rel_url = f"/camera_views/{site_key}/{fname}"
            
        night_img = img_map.get((r, 4))
        night_rel_url = None
        if night_img:
            ext = "png" if night_img.format.lower() == "png" else "jpg"
            fname = f"cam_{cam_index:02d}_night.{ext}"
            fpath = os.path.join(out_dir, fname)
            with open(fpath, "wb") as f:
                f.write(night_img._data())
            night_rel_url = f"/camera_views/{site_key}/{fname}"
            
        adj = str(sheet.cell(r, 7).value or "").strip()
        inst = str(sheet.cell(r, 9).value or "").strip()
        
        primary_url = day_rel_url or night_rel_url
        if primary_url:
            cameras.append({
                "id": f"cam_inospace_{cam_index:02d}",
                "camera_number": cam_no,
                "camera_name": f"{raw_name} - Allandale Logistics",
                "site_id": "site_foc0fmsk", # matches db id for INOSPACE ALLANDALE EXCHANGE
                "site_name": site_name,
                "camera_status": "Active",
                "camera_type": "IVS Bullet Smart Camera",
                "camera_view_url": primary_url,
                "camera_view_day_url": day_rel_url,
                "camera_view_night_url": night_rel_url,
                "has_baked_rules": True,
                "rule_type": "Fence Line Intrusion (18:00 - 06:00)",
                "rule_label": "Perimeter Vector",
                "instructions": inst,
                "adjustments": adj,
                "direction": "A ⇄ B"
            })
            cam_index += 1

    manifest[site_key] = {
        "site_id": "site_foc0fmsk",
        "site_name": site_name,
        "client_company": "Inospace Industrial Parks",
        "platform_name": "HikCentral / DSS Pro",
        "total_cameras": len(cameras),
        "cameras": cameras
    }
    print(f"Processed Inospace Allandale: {len(cameras)} cameras extracted.")

# -------------------------------------------------------------
# 5. FAIRPRICE HAZYVIEW
# -------------------------------------------------------------
def process_fairprice_hazyview():
    site_key = "fairprice_hazyview"
    site_name = "Fair Price Hazyview"
    out_dir = os.path.join(PUBLIC_DIR, site_key)
    os.makedirs(out_dir, exist_ok=True)
    
    docx_path = os.path.join(SOP_DIR, "Fairprice Hazyview.docx")
    cameras = []
    
    with zipfile.ZipFile(docx_path) as z:
        # image1: Camera 04, image2: Camera 20, image3: D4
        fp_specs = [
            ("cam_04", 4, "Camera 04 - Retail Entrance & Loading", "word/media/image1.png", "Perimeter Tripwire", "Entrance Tripwire Vector (24/7)", "Post alert to Fairprice WhatsApp. Contact guard on any human presence after trading hours."),
            ("cam_20", 20, "Camera 20 - Warehouse Perimeter", "word/media/image2.png", "Intrusion Zone", "Rear Yard Intrusion Polygon (24/7)", "Any loitering or perimeter crossing triggers immediate armed response dispatch."),
            ("cam_d4", 14, "Camera D4 - Cash Office & Store Corridor", "word/media/image3.png", "Intrusion Zone", "Internal Motion Guard (24/7)", "Strictly no entry after 18:00. Guard to inspect immediately.")
        ]
        
        for cam_slug, cam_no, cam_name, img_archive_path, r_type, r_lbl, inst in fp_specs:
            data = z.read(img_archive_path)
            fname = f"{cam_slug}.png"
            fpath = os.path.join(out_dir, fname)
            with open(fpath, "wb") as f:
                f.write(data)
                
            rel_url = f"/camera_views/{site_key}/{fname}"
            cameras.append({
                "id": f"cam_fp_hazyview_{cam_no:02d}",
                "camera_number": cam_no,
                "camera_name": cam_name,
                "site_id": "site_fp_hazyview",
                "site_name": site_name,
                "camera_status": "Active",
                "camera_type": "Dahua DH-SD Speed Dome / Bullet",
                "camera_view_url": rel_url,
                "camera_view_day_url": rel_url,
                "camera_view_night_url": rel_url,
                "has_baked_rules": True,
                "rule_type": r_type,
                "rule_label": r_lbl,
                "instructions": inst,
                "adjustments": "Verify line alignment with curb and security gate",
                "direction": "A ⇄ B"
            })
            
    manifest[site_key] = {
        "site_id": "site_fp_hazyview",
        "site_name": site_name,
        "client_company": "Fairprice Retail Group",
        "platform_name": "Dahua DSS Pro",
        "total_cameras": len(cameras),
        "cameras": cameras
    }
    print(f"Processed Fairprice Hazyview: {len(cameras)} cameras extracted.")

if __name__ == "__main__":
    process_80_strand()
    process_neighborhood_estate()
    process_the_willow_estate()
    process_inospace_allandale()
    process_fairprice_hazyview()
    
    # Save unified manifest JSON
    manifest_path = os.path.join(PUBLIC_DIR, "site_camera_manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        
    total_cams = sum(s["total_cameras"] for s in manifest.values())
    print(f"\nSUCCESS: Extracted all actual site camera snapshots with rule lines!")
    print(f"Total sites: {len(manifest)} | Total real cameras: {total_cams}")
    print(f"Manifest saved to: {manifest_path}")
