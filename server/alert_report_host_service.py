#!/usr/bin/env python3
"""
Stallion Alert Activity Report Host Service (FastAPI)
Listens on port 5005 (0.0.0.0) to serve the automated report generator to both
the local Windows host and containerized backend (via host.docker.internal:5005).
"""
import os
import sys
import re
import json
import uuid
import glob
import shutil
import datetime as dt
from typing import List, Optional
from fastapi import FastAPI, File, UploadFile, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

from alert_report_engine import (
    normalize_camera_export,
    classify_and_ocr_images,
    extract_chart_data,
    run_build_report,
    REPORTS_DIR,
    PREVIEWS_DIR,
    DEFAULT_CAMERA_FIXES
)
from sop_engine import (
    parse_lytehouse_pdf,
    parse_image_batch,
    match_night_cameras,
    build_sop_workbook,
    list_sop_history,
    UPLOADS_DIR as SOP_UPLOADS_DIR
)

UPLOADS_DIR = os.path.join(REPORTS_DIR, "uploads")
os.makedirs(UPLOADS_DIR, exist_ok=True)
os.makedirs(SOP_UPLOADS_DIR, exist_ok=True)

app = FastAPI(title="Stallion Alert Activity Report & SOP Service", version="1.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class GenerateReportRequest(BaseModel):
    sessionId: Optional[str] = None
    siteName: Optional[str] = None
    config: dict


@app.get("/api/alert-reports/health")
def health():
    return {
        "status": "ok",
        "service": "Stallion Alert Activity Report Service",
        "timestamp": dt.datetime.now().isoformat(),
        "reports_dir": REPORTS_DIR
    }


@app.post("/api/alert-reports/upload-and-analyze")
async def upload_and_analyze(files: List[UploadFile] = File(...)):
    image_count = sum(1 for file in files if (file.filename or '').lower().endswith(('.png', '.jpg', '.jpeg')))
    excel_count = sum(1 for file in files if (file.filename or '').lower().endswith('.xlsx'))
    if image_count != 4 or excel_count != 1 or len(files) != 5:
        raise HTTPException(
            status_code=400,
            detail='Upload exactly 4 dashboard chart images and 1 .xlsx camera ranking spreadsheet.'
        )
    session_id = f"session_{dt.date.today().strftime('%Y%m%d')}_{uuid.uuid4().hex[:8]}"
    session_folder = os.path.join(UPLOADS_DIR, session_id)
    os.makedirs(session_folder, exist_ok=True)

    saved_images = []
    saved_excel = None
    file_metadata = []

    for file in files:
        fname = file.filename or "uploaded_file"
        dest_path = os.path.join(session_folder, fname)
        with open(dest_path, "wb") as f:
            content = await file.read()
            f.write(content)

        lower_name = fname.lower()
        if lower_name.endswith(".xlsx"):
            saved_excel = dest_path
            file_metadata.append({"filename": fname, "type": "excel", "path": dest_path})
        elif lower_name.endswith((".png", ".jpg", ".jpeg")):
            saved_images.append(dest_path)
            file_metadata.append({"filename": fname, "type": "image", "path": dest_path})

    # Step 1: Normalize Excel camera export
    excel_summary = None
    norm_excel_path = None
    if saved_excel:
        norm_excel_path = os.path.join(session_folder, "camera_export_normalised.xlsx")
        try:
            excel_summary = normalize_camera_export(saved_excel, norm_excel_path)
        except Exception as e:
            excel_summary = {"error": str(e), "sites": {}, "total_alerts": 0}

    # Step 2: Classify charts & OCR text
    classified = classify_and_ocr_images(saved_images)

    # Step 3: Extract structured data from charts and reconcile with Excel
    extracted = extract_chart_data(classified, excel_summary)

    expected_charts = {'site_alerts', 'site_share', 'hourly_activity', 'dow_averages'}
    missing_charts = expected_charts - set(classified)
    if missing_charts:
        raise HTTPException(
            status_code=422,
            detail='Could not identify: ' + ', '.join(sorted(missing_charts)) + '. Ensure all four original dashboard screenshots are included.'
        )
    if not excel_summary or excel_summary.get('error'):
        raise HTTPException(status_code=422, detail=f"Could not read camera spreadsheet: {(excel_summary or {}).get('error', 'unknown error')}")

    # If period dates are not yet set, default to past 7 days (or 14 days if two-week data)
    today = dt.date.today()
    if not extracted.get("period_end"):
        extracted["period_end"] = today.isoformat()
    if not extracted.get("period_start"):
        # default to 7 days prior
        extracted["period_start"] = (today - dt.timedelta(days=6)).isoformat()

    daily_totals = extracted.get('daily_totals') or []
    expected_days = (dt.date.fromisoformat(extracted['period_end']) - dt.date.fromisoformat(extracted['period_start'])).days + 1
    if len(daily_totals) != expected_days or not daily_totals:
        raise HTTPException(
            status_code=422,
            detail='The daily totals could not be read reliably from the Site Alerts chart. Upload the original high-resolution dashboard screenshot.'
        )
    if extracted.get('_hourly_bins_detected', 0) < 22:
        raise HTTPException(
            status_code=422,
            detail='The hourly averages could not be read reliably from every hour on the Hourly Activity Breakdown chart. Upload the original high-resolution dashboard screenshot.'
        )
    if expected_days == 7 and sum(daily_totals) != excel_summary.get('total_alerts'):
        raise HTTPException(
            status_code=422,
            detail=f"Dashboard daily total ({sum(daily_totals):,}) does not reconcile with camera export ({excel_summary.get('total_alerts', 0):,})."
        )

    # Prepopulate camera_period if empty
    if not extracted.get("camera_period") and extracted.get("period_start") and extracted.get("period_end"):
        d0 = dt.date.fromisoformat(extracted["period_start"])
        d1 = dt.date.fromisoformat(extracted["period_end"])
        extracted["camera_period"] = f"{d0.day} – {d1.day} {d1.strftime('%B %Y')}"

    # Set camera_xlsx path for config
    if norm_excel_path and os.path.exists(norm_excel_path):
        extracted["camera_xlsx"] = norm_excel_path
    elif saved_excel:
        extracted["camera_xlsx"] = saved_excel

    # Include detected camera name fixes
    fixes = dict(DEFAULT_CAMERA_FIXES)
    extracted["camera_name_fixes"] = fixes

    # Build response payload
    return {
        "status": "success",
        "sessionId": session_id,
        "filesUploaded": len(files),
        "fileMetadata": file_metadata,
        "classifiedCharts": {k: {"filename": os.path.basename(v["path"])} for k, v in classified.items()},
        "excelSummary": excel_summary,
        "prefilledConfig": extracted
    }


@app.post("/api/alert-reports/generate")
async def generate_report(req: GenerateReportRequest):
    cfg = req.config
    site_name = req.siteName or "Client"
    
    # If site_share_pct has sites, use the primary site for the report title
    if cfg.get("site_share_pct"):
        primary = list(cfg["site_share_pct"].keys())[0]
        if primary and primary != "Client":
            site_name = primary

    # Sanitize site name for filename
    clean_site = "".join([c if c.isalnum() or c in ("-", "_") else "_" for c in site_name])
    clean_site = re.sub(r'_+', '_', clean_site).strip('_')

    # Date range string
    p_start = cfg.get("period_start", dt.date.today().isoformat())
    p_end = cfg.get("period_end", dt.date.today().isoformat())
    date_label = f"{p_start}_to_{p_end}"

    timestamp = dt.datetime.now().strftime("%Y%m%d_%H%M%S")
    report_filename = f"{clean_site}_Alert_Activity_Report_{date_label}_{timestamp}.pdf"
    output_pdf_path = os.path.join(REPORTS_DIR, report_filename)

    # Save temporary config JSON next to report or in uploads
    temp_dir = os.path.join(REPORTS_DIR, "temp_configs")
    os.makedirs(temp_dir, exist_ok=True)
    temp_config_path = os.path.join(temp_dir, f"config_{timestamp}.json")
    with open(temp_config_path, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2)

    try:
        gen_result = run_build_report(temp_config_path, output_pdf_path)
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Report generation error: {str(e)}")
    finally:
        if os.path.exists(temp_config_path):
            os.remove(temp_config_path)

    report_id = os.path.splitext(report_filename)[0]
    preview_urls = [
        f"/api/alert-reports/previews/{report_id}/{os.path.basename(p)}"
        for p in gen_result.get("previews", [])
    ]

    return {
        "status": "success",
        "reportId": report_id,
        "filename": report_filename,
        "pdfUrl": f"/api/alert-reports/download/{report_filename}",
        "pdfPath": output_pdf_path,
        "pageCount": gen_result.get("page_count", 0),
        "previewUrls": preview_urls,
        "totalAlerts": gen_result.get("total_alerts", 0),
        "sites": gen_result.get("sites", []),
        "peakDate": gen_result.get("peak_date"),
        "peakAlerts": gen_result.get("peak_alerts"),
        "stepChange": gen_result.get("step_change")
    }


@app.get("/api/alert-reports/history")
def get_reports_history():
    files = glob.glob(os.path.join(REPORTS_DIR, "*.pdf"))
    reports = []
    for f in files:
        fname = os.path.basename(f)
        report_id = os.path.splitext(fname)[0]
        stat = os.stat(f)
        mod_time = dt.datetime.fromtimestamp(stat.st_mtime).isoformat()
        size_kb = round(stat.st_size / 1024, 1)

        # Look for page 1 preview
        preview_folder = os.path.join(PREVIEWS_DIR, report_id)
        page1_path = os.path.join(preview_folder, "page_1.png")
        preview_url = f"/api/alert-reports/previews/{report_id}/page_1.png" if os.path.exists(page1_path) else None

        reports.append({
            "reportId": report_id,
            "filename": fname,
            "sizeKb": size_kb,
            "modified": mod_time,
            "pdfUrl": f"/api/alert-reports/download/{fname}",
            "previewUrl": preview_url
        })

    reports.sort(key=lambda x: x["modified"], reverse=True)
    return reports


@app.get("/api/alert-reports/download/{filename}")
def download_pdf(filename: str):
    file_path = os.path.join(REPORTS_DIR, filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Report PDF not found")
    return FileResponse(
        file_path,
        media_type="application/pdf",
        filename=filename,
        headers={"Content-Disposition": f'inline; filename="{filename}"'}
    )


@app.get("/api/alert-reports/previews/{report_id}/{page_file}")
def get_preview(report_id: str, page_file: str):
    preview_path = os.path.join(PREVIEWS_DIR, report_id, page_file)
    if not os.path.exists(preview_path):
        raise HTTPException(status_code=404, detail="Preview page image not found")
    return FileResponse(preview_path, media_type="image/png")


@app.get("/api/alert-reports/uploads/{session_id}/{filename}")
def get_upload_file(session_id: str, filename: str):
    p = os.path.join(UPLOADS_DIR, session_id, filename)
    if not os.path.exists(p):
        raise HTTPException(status_code=404, detail="Uploaded file not found")
    media_type = "image/png" if p.lower().endswith(".png") else "application/octet-stream"
    return FileResponse(p, media_type=media_type)


# ===========================================================================
# Stallion Camera Review SOP Studio Endpoints
# ===========================================================================

class GenerateSopRequest(BaseModel):
    sessionId: Optional[str] = None
    siteName: str
    sheetName: Optional[str] = None
    title: Optional[str] = None
    footerNote: Optional[str] = None
    cameras: List[dict]


@app.get("/api/sop/health")
def sop_health():
    return {
        "status": "ok",
        "service": "Stallion Camera Review SOP Studio Service",
        "timestamp": dt.datetime.now().isoformat(),
        "reports_dir": REPORTS_DIR,
        "features": ["lytehouse_pdf_parsing", "image_batch_processing", "excel_sop_generation"]
    }


@app.post("/api/sop/upload-and-parse")
async def sop_upload_and_parse(
    dayFiles: List[UploadFile] = File(...),
    nightFiles: Optional[List[UploadFile]] = File(None),
    siteNameOverride: Optional[str] = Form(None)
):
    session_id = f"sop_{dt.date.today().strftime('%Y%m%d')}_{uuid.uuid4().hex[:8]}"
    session_folder = os.path.join(SOP_UPLOADS_DIR, session_id)
    os.makedirs(session_folder, exist_ok=True)

    # 1. Save Day Files
    saved_day_paths = []
    for f in dayFiles:
        fname = f.filename or "uploaded_day"
        dest = os.path.join(session_folder, f"day_raw_{fname}")
        with open(dest, "wb") as out:
            content = await f.read()
            out.write(content)
        saved_day_paths.append(dest)

    # 2. Save Night Files (if provided)
    saved_night_paths = []
    if nightFiles:
        for f in nightFiles:
            fname = f.filename or "uploaded_night"
            dest = os.path.join(session_folder, f"night_raw_{fname}")
            with open(dest, "wb") as out:
                content = await f.read()
                out.write(content)
            saved_night_paths.append(dest)

    # 3. Parse Day Files (PDF or Image Batch)
    is_day_pdf = len(saved_day_paths) == 1 and saved_day_paths[0].lower().endswith(".pdf")
    detected_site_name = ""
    if is_day_pdf:
        detected_site_name, day_cameras = parse_lytehouse_pdf(saved_day_paths[0], session_folder, prefix="day")
    else:
        day_cameras = parse_image_batch(saved_day_paths, session_folder, prefix="day")

    final_site_name = (siteNameOverride or detected_site_name or "Client Site").strip()
    sheet_name = re.sub(r"[^a-zA-Z0-9_]", "_", final_site_name).strip("_")[:31]

    # 4. Parse Night Files (if provided)
    if saved_night_paths:
        is_night_pdf = len(saved_night_paths) == 1 and saved_night_paths[0].lower().endswith(".pdf")
        if is_night_pdf:
            _, night_cameras = parse_lytehouse_pdf(saved_night_paths[0], session_folder, prefix="night")
        else:
            night_cameras = parse_image_batch(saved_night_paths, session_folder, prefix="night")
        match_night_cameras(day_cameras, night_cameras)
    else:
        for cam in day_cameras:
            cam["night_image"] = None
            cam["night_filename"] = None

    # 5. Build presentation URLs for frontend preview
    formatted_cameras = []
    for cam in day_cameras:
        day_url = f"/api/sop/uploads/{session_id}/{cam['filename']}" if cam.get("filename") else None
        night_url = f"/api/sop/uploads/{session_id}/{cam['night_filename']}" if cam.get("night_filename") else None

        formatted_cameras.append({
            "n": cam["n"],
            "cameraName": cam["camera_name"],
            "status": cam.get("status", "Processing"),
            "dayImage": cam.get("image_path"),
            "dayFilename": cam.get("filename"),
            "dayImageUrl": day_url,
            "nightImage": cam.get("night_image"),
            "nightFilename": cam.get("night_filename"),
            "nightImageUrl": night_url,
            "suggestedAdjustments": cam.get("suggested_adjustments", "No Suggestion"),
            "instructions": cam.get("instructions", ""),
            "alertsToday": cam.get("alerts_today", 0),
            "alertsWeek": cam.get("alerts_week", 0)
        })

    return {
        "sessionId": session_id,
        "siteName": final_site_name,
        "sheetName": sheet_name,
        "totalCameras": len(formatted_cameras),
        "processingCount": sum(1 for c in formatted_cameras if c["status"] == "Processing"),
        "offlineCount": sum(1 for c in formatted_cameras if c["status"] == "Offline"),
        "hasNightViews": any(bool(c["nightImage"]) for c in formatted_cameras),
        "cameras": formatted_cameras
    }


@app.post("/api/sop/generate")
def sop_generate(req: GenerateSopRequest):
    site_name = req.siteName.strip() or "Client Site"
    sheet_name = (req.sheetName or re.sub(r"[^a-zA-Z0-9_]", "_", site_name)).strip("_")[:31]
    
    timestamp = dt.datetime.now().strftime("%Y%m%d_%H%M%S")
    clean_site = re.sub(r"[^a-zA-Z0-9_-]", "_", site_name).strip("_")
    filename = f"{clean_site}_Camera_SOP_{timestamp}.xlsx"
    out_path = os.path.join(REPORTS_DIR, filename)

    # Ensure image paths exist on disk
    session_folder = os.path.join(SOP_UPLOADS_DIR, req.sessionId) if req.sessionId else None
    
    prepared_cameras = []
    for cam in req.cameras:
        day_img = cam.get("dayImage") or cam.get("day_image")
        if day_img and not os.path.exists(day_img) and session_folder:
            candidate = os.path.join(session_folder, os.path.basename(day_img))
            if os.path.exists(candidate):
                day_img = candidate

        night_img = cam.get("nightImage") or cam.get("night_image")
        if night_img and not os.path.exists(night_img) and session_folder:
            candidate = os.path.join(session_folder, os.path.basename(night_img))
            if os.path.exists(candidate):
                night_img = candidate

        prepared_cameras.append({
            "n": cam.get("n", 1),
            "camera_name": cam.get("cameraName") or cam.get("camera_name", ""),
            "status": cam.get("status", "Processing"),
            "day_image": day_img,
            "night_image": night_img,
            "adjustments": cam.get("suggestedAdjustments") or cam.get("adjustments", "No Suggestion"),
            "instructions": cam.get("instructions", ""),
            "priority": cam.get("priority", "Low")
        })

    try:
        written_path = build_sop_workbook(
            site_name=site_name,
            sheet_name=sheet_name,
            cameras=prepared_cameras,
            output_path=out_path,
            title=req.title,
            footer_note=req.footerNote
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to compile Excel workbook: {str(e)}")

    stat = os.stat(written_path)
    return {
        "success": True,
        "filename": filename,
        "filePath": written_path,
        "downloadUrl": f"/api/sop/download/{filename}",
        "sizeKb": round(stat.st_size / 1024, 1),
        "cameraCount": len(prepared_cameras),
        "timestamp": dt.datetime.now().isoformat()
    }


@app.get("/api/sop/history")
def sop_history():
    return list_sop_history(REPORTS_DIR)


@app.get("/api/sop/download/{filename}")
def sop_download(filename: str):
    file_path = os.path.join(REPORTS_DIR, filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="SOP Excel file not found")
    return FileResponse(
        file_path,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename=filename,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'}
    )


@app.get("/api/sop/uploads/{session_id}/{filename}")
def sop_get_upload_file(session_id: str, filename: str):
    p = os.path.join(SOP_UPLOADS_DIR, session_id, filename)
    if not os.path.exists(p):
        raise HTTPException(status_code=404, detail="SOP image not found")
    media_type = "image/png" if p.lower().endswith(".png") else "image/jpeg"
    return FileResponse(p, media_type=media_type)


if __name__ == "__main__":
    import uvicorn
    print(f"[*] Starting Stallion Alert Activity Report Service on port 5005...")
    uvicorn.run("alert_report_host_service:app", host="0.0.0.0", port=5005, reload=False)
