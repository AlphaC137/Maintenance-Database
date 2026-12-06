import sys
import subprocess
import os
sys.path.append(r"C:\Users\Stallion\Downloads\Maintenance-Database\server")
from dss_core import DSSClient

dss = DSSClient()
dss.ensure_authenticated()

ch = "1000510$1$0$0" # Fair Price Hazyview
payload = {
    "data": {
        "channelId": ch,
        "streamType": "2", # Sub-stream (lighter for remote WAN/P2P)
        "dataType": "1"
    }
}
r = dss.request("POST", "/brms/api/v1.0/MTS/Video/StartVideo", json_body=payload)
data = r.get("data", {})
url = data.get("url")
token = data.get("token")
print(f"Sub-stream URL: {url}, Token: {token}")

if url:
    rtsp_url = f"{url}?token={token}"
    out_jpg = r"C:\Users\Stallion\Downloads\Maintenance-Database\public\camera_views\hazyview_sub_live.jpg"
    cmd = [
        "ffmpeg", "-y",
        "-rtsp_transport", "tcp",
        "-i", rtsp_url,
        "-vframes", "1",
        "-q:v", "2",
        out_jpg
    ]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=12)
    print("Returncode:", p.returncode)
    if os.path.exists(out_jpg):
        print(f"SUCCESS: Captured live sub-stream frame! Size: {os.path.getsize(out_jpg)} bytes")
    else:
        print("Stderr tail:", p.stderr[-300:])
