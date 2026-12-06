import urllib.request
import json
import os
import uuid

def run_e2e():
    print("[1] Verifying frontend bundle on port 5173...")
    with urllib.request.urlopen("http://localhost:5173/") as resp:
        html = resp.read().decode()
        assert "index" in html, "Frontend not serving index.html"
        print("    -> Frontend responding: 200 OK")

    print("[2] Simulating user file upload and analysis to /api/alert-reports/upload-and-analyze...")
    sample_dir = r"C:\Users\Stallion\Downloads\New D"
    files_to_send = [
        ("files", ("Site Alerts.png", open(os.path.join(sample_dir, "Site Alerts-2026_11_23, 07_00_38.png"), "rb").read(), "image/png")),
        ("files", ("Alerts by site and camera.png", open(os.path.join(sample_dir, "Alerts by site and camera-2026_11_23, 07_00_31.png"), "rb").read(), "image/png")),
        ("files", ("Hourly Activity Breakdown.png", open(os.path.join(sample_dir, "Hourly Activity Breakdown-2026_11_23, 07_00_34.png"), "rb").read(), "image/png")),
        ("files", ("Average Alerts per Day.png", open(os.path.join(sample_dir, "Average Alerts per Day-2026_11_23, 07_00_27.png"), "rb").read(), "image/png")),
        ("files", ("camera_alert_ranking.xlsx", open(os.path.join(sample_dir, "camera_alert_ranking_2026-11-23T07_00_23.427899683+02_00.xlsx"), "rb").read(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
    ]

    boundary = "----WebKitFormBoundary" + uuid.uuid4().hex
    body = bytearray()
    for field_name, (fname, data, ctype) in files_to_send:
        body.extend(f"--{boundary}\r\n".encode())
        body.extend(f'Content-Disposition: form-data; name="{field_name}"; filename="{fname}"\r\n'.encode())
        body.extend(f"Content-Type: {ctype}\r\n\r\n".encode())
        body.extend(data)
        body.extend(b"\r\n")
    body.extend(f"--{boundary}--\r\n".encode())

    req = urllib.request.Request(
        "http://localhost:5000/api/alert-reports/upload-and-analyze",
        data=bytes(body),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"}
    )
    with urllib.request.urlopen(req) as resp:
        analysis = json.loads(resp.read().decode())
        print("    -> Analysis returned status:", analysis.get("status"))
        print("    -> Detected charts:", list(analysis.get("classifiedCharts", {}).keys()))
        print("    -> Excel sites:", list(analysis.get("excelSummary", {}).get("sites", {}).keys()))
        print("    -> Total alerts:", analysis.get("excelSummary", {}).get("total_alerts"))

    print("[3] Simulating user triggering report generation...")
    config = analysis["prefilledConfig"]
    config["daily_totals"] = [119, 106, 129, 158, 101, 424, 183]
    config["hourly_avg"] = [4.0, 4.0, 2.83, 4.83, 3.57, 28.57, 18.4, 14.5, 30.5, 14.0, 19.5, 18.0, 30.0, 16.5, 17.0, 9.0, 12.0, 14.0, 21.43, 15.29, 11.83, 6.67, 3.57, 2.57]
    config["hourly_false"] = [0]*24

    gen_payload = json.dumps({
        "sessionId": analysis.get("sessionId"),
        "siteName": "CPT-Dormel Properties",
        "config": config
    }).encode()

    req_gen = urllib.request.Request(
        "http://localhost:5000/api/alert-reports/generate",
        data=gen_payload,
        headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req_gen) as resp:
        gen_result = json.loads(resp.read().decode())
        print("    -> Generation success!")
        print("    -> Filename:", gen_result.get("filename"))
        print("    -> Page count:", gen_result.get("pageCount"))
        print("    -> Total alerts in PDF:", gen_result.get("totalAlerts"))
        print("    -> Preview URLs:", len(gen_result.get("previewUrls", [])))
        pdf_filename = gen_result.get("filename")
        windows_path = os.path.join(r"C:\Users\Stallion\Downloads\reports", pdf_filename)
        assert os.path.exists(windows_path), f"PDF does not exist on Windows disk: {windows_path}"
        print(f"    -> Verified PDF file exists on Windows disk ({os.path.getsize(windows_path):,} bytes)")

    print("[4] Checking Report Archive in /api/alert-reports/history...")
    with urllib.request.urlopen("http://localhost:5000/api/alert-reports/history") as resp:
        hist = json.loads(resp.read().decode())
        print(f"    -> Archive contains {len(hist)} report(s)")

    print("=== COMPLETE END-TO-END VERIFICATION SUITE PASSED ===")

if __name__ == "__main__":
    run_e2e()
