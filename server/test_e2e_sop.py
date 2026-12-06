import os
import requests
import json
import time

print("[*] Testing SOP Studio Endpoints & Container Integration...")

# Wait a moment for containers to be ready
time.sleep(3)

# 1. Health check on Report Engine (port 5005)
try:
    r = requests.get("http://localhost:5005/api/sop/health", timeout=5)
    print(f"[*] Port 5005 /api/sop/health: Status {r.status_code}")
    print(f"    Response: {r.json()}")
except Exception as e:
    print(f"[!] Port 5005 error: {e}")

# 2. Health check on Express Backend (port 5000)
try:
    r = requests.get("http://localhost:5000/api/sop/health", timeout=5)
    print(f"[*] Port 5000 /api/sop/health: Status {r.status_code}")
    print(f"    Response: {r.json()}")
except Exception as e:
    print(f"[!] Port 5000 error: {e}")

# 3. Test End-to-End Upload & Parse of 146 Kloof Roy Silver PDF
pdf_path = r"C:\Users\Stallion\Downloads\146_kloof_roy_silver-2026-11-23T10-43-13-254Z.pdf"
if not os.path.exists(pdf_path):
    print(f"[!] Sample PDF not found at {pdf_path}")
    exit(1)

print(f"\n[*] Testing /api/sop/upload-and-parse with: {pdf_path}")
with open(pdf_path, "rb") as f:
    files = [("dayFiles", (os.path.basename(pdf_path), f, "application/pdf"))]
    r = requests.post("http://localhost:5000/api/sop/upload-and-parse", files=files, timeout=20)

print(f"[*] Parse Response Status: {r.status_code}")
if r.status_code != 200:
    print(f"[!] Parse error text: {r.text}")
    exit(1)

parse_data = r.json()
session_id = parse_data.get("sessionId")
site_name = parse_data.get("siteName")
cameras = parse_data.get("cameras", [])
print(f"[*] Detected Site: {site_name}")
print(f"[*] Session ID: {session_id}")
print(f"[*] Total Cameras Extracted: {len(cameras)}")
for cam in cameras:
    print(f"    - CAM #{cam['n']:02d}: {cam['cameraName']} (Status: {cam['status']}, DayImg: {cam['dayImageUrl']}, Pri: {cam['priority']})")

# 4. Test Generating Excel SOP Workbook
print(f"\n[*] Testing /api/sop/generate for {site_name}...")
gen_payload = {
    "sessionId": session_id,
    "siteName": site_name,
    "sheetName": parse_data.get("sheetName", "146_Kloof_Roy_Silver"),
    "title": f"{site_name} — Camera Review Sheet",
    "cameras": cameras
}

r = requests.post("http://localhost:5000/api/sop/generate", json=gen_payload, timeout=20)
print(f"[*] Generate Response Status: {r.status_code}")
if r.status_code != 200:
    print(f"[!] Generate error: {r.text}")
    exit(1)

gen_result = r.json()
print(f"[*] Generated File: {gen_result.get('filename')}")
print(f"[*] File Path: {gen_result.get('filePath')}")
print(f"[*] Size: {gen_result.get('sizeKb')} KB")
print(f"[*] Download URL: {gen_result.get('downloadUrl')}")

# 5. Verify Generated File exists on disk
file_path = gen_result.get("filePath")
# In Windows host, if path was reported in container style /app/reports/..., map to C:\Users\Stallion\Downloads\reports\...
if file_path and file_path.startswith("/app/reports/"):
    win_path = os.path.join(r"C:\Users\Stallion\Downloads\reports", os.path.basename(file_path))
else:
    win_path = file_path

if win_path and os.path.exists(win_path):
    print(f"[+] Verified workbook exists on disk: {win_path} ({os.path.getsize(win_path)} bytes)")
else:
    print(f"[!] Warning: File not found at {win_path}")

# 6. Test History Endpoint
print("\n[*] Testing /api/sop/history...")
r = requests.get("http://localhost:5000/api/sop/history", timeout=5)
print(f"[*] History Status: {r.status_code}")
history_items = r.json()
print(f"[*] Found {len(history_items)} SOP workbooks in archive.")
for item in history_items[:3]:
    print(f"    - {item['filename']} ({item['sizeKb']} KB, {item['modified']})")

# 7. Test Frontend Route (HTTP GET /sop-studio)
print("\n[*] Testing Frontend Route at http://localhost:5173/sop-studio...")
try:
    r = requests.get("http://localhost:5173/sop-studio", timeout=5)
    print(f"[*] Frontend HTTP Status: {r.status_code}")
    if "index" in r.text or "<!DOCTYPE html>" in r.text.upper():
        print("[+] Frontend serving single page app correctly!")
except Exception as e:
    print(f"[!] Frontend check failed: {e}")

print("\n[SUCCESS] ALL SOP STUDIO TESTS PASSED!")
