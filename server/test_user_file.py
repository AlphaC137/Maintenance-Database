import requests
import json
import os

pdf_path = r"C:\Users\Stallion\Downloads\test 1.pdf"
print(f"[*] Uploading user test file: {pdf_path}")

with open(pdf_path, "rb") as f:
    files = [("dayFiles", ("test 1.pdf", f, "application/pdf"))]
    r = requests.post("http://localhost:5173/api/sop/upload-and-parse", files=files, timeout=30)

print(f"[*] Parse Status: {r.status_code}")
if r.status_code != 200:
    print(f"[!] Error: {r.text}")
    exit(1)

data = r.json()
print(f"[*] Detected Site: {data.get('siteName')}")
print(f"[*] Total Cameras: {len(data.get('cameras', []))}")
for c in data.get("cameras", []):
    print(f"    - CAM #{c['n']:02d}: {c['cameraName']} (Status: {c['status']}, DayImg: {c['dayImageUrl']})")

print("\n[*] Compiling Excel SOP Workbook...")
gen_r = requests.post("http://localhost:5173/api/sop/generate", json={
    "sessionId": data.get("sessionId"),
    "siteName": data.get("siteName"),
    "sheetName": data.get("sheetName"),
    "cameras": data.get("cameras")
}, timeout=30)

print(f"[*] Generate Status: {gen_r.status_code}")
result = gen_r.json()
print(f"[*] Result: {json.dumps(result, indent=2)}")

# Verify workbook exists
out_file = os.path.join(r"C:\Users\Stallion\Downloads\reports", result["filename"])
if os.path.exists(out_file):
    print(f"\n[SUCCESS] Generated workbook verified on disk: {out_file} ({os.path.getsize(out_file)} bytes)")
else:
    print(f"[!] Warning: File not found at {out_file}")
