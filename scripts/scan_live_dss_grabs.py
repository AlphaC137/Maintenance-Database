import sys
import subprocess
import os
sys.path.append(r"C:\Users\Stallion\Downloads\Maintenance-Database\server")
from dss_core import DSSClient

dss = DSSClient()
dss.ensure_authenticated()

cams = dss.list_cameras()
online_cams = [c for c in cams if str(c.get("status")) == "1"]
print(f"Total online cameras in DSS: {len(online_cams)}")

# Sample 15 cameras across diverse devices
seen_devs = set()
sample = []
for c in online_cams:
    dev = c.get("deviceCode")
    if dev not in seen_devs:
        seen_devs.add(dev)
        sample.append(c)
    if len(sample) >= 15:
        break

out_dir = r"C:\Users\Stallion\Downloads\Maintenance-Database\public\camera_views\live_test"
os.makedirs(out_dir, exist_ok=True)

for idx, cam in enumerate(sample, 1):
    ch = cam.get("channelCode")
    dev_name = cam.get("deviceName")
    ch_name = cam.get("channelName")
    print(f"\n[{idx}/15] Testing Live Grab for {dev_name} - {ch_name} ({ch})...")
    
    payload = {
        "data": {
            "channelId": ch,
            "streamType": "1",
            "dataType": "1"
        }
    }
    r = dss.request("POST", "/brms/api/v1.0/MTS/Video/StartVideo", json_body=payload)
    data = r.get("data", {})
    url = data.get("url")
    token = data.get("token")
    
    if not url:
        print(f"  -> MTS StartVideo failed: {r.get('desc')}")
        continue
        
    rtsp_url = f"{url}?token={token}" if token and "?token=" not in url else url
    out_file = os.path.join(out_dir, f"live_{cam.get('deviceCode')}_{cam.get('channelSeq')}.jpg")
    
    cmd = [
        "ffmpeg", "-y",
        "-rtsp_transport", "tcp",
        "-i", rtsp_url,
        "-vframes", "1",
        "-q:v", "2",
        out_file
    ]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=8)
        if os.path.exists(out_file) and os.path.getsize(out_file) > 1000:
            print(f"  -> SUCCESS! Live frame captured: {os.path.getsize(out_file):,} bytes")
        else:
            print(f"  -> Stream opened but frame not grabbed (rc: {p.returncode})")
    except subprocess.TimeoutExpired:
        print("  -> Timeout connecting to RTSP stream")
