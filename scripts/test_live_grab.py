import sys
import subprocess
import os
sys.path.append(r"C:\Users\Stallion\Downloads\Maintenance-Database\server")
from dss_core import DSSClient

dss = DSSClient()
dss.ensure_authenticated()

ch = "1000000$1$0$0" # Stables External Camera
print(f"Requesting live stream from DSS for channel: {ch}...")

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
print(f"Stream URL: {url}, Token: {token}")

if not url:
    print("Failed to get stream URL")
    sys.exit(1)

# Format RTSP URL with token parameter
if token and "?token=" not in url:
    rtsp_url = f"{url}?token={token}"
else:
    rtsp_url = url

out_jpg = r"C:\Users\Stallion\Downloads\Maintenance-Database\public\camera_views\live_grab_test.jpg"

print(f"Running FFmpeg against {rtsp_url}...")
cmd = [
    "ffmpeg",
    "-y",
    "-rtsp_transport", "tcp",
    "-i", rtsp_url,
    "-vframes", "1",
    "-q:v", "2",
    out_jpg
]

p = subprocess.run(cmd, capture_output=True, text=True, timeout=12)
print("FFmpeg returncode:", p.returncode)
if os.path.exists(out_jpg):
    print(f"SUCCESS: Captured live JPEG frame! Size: {os.path.getsize(out_jpg)} bytes")
else:
    print("FFmpeg stderr tail:")
    print(p.stderr[-500:])
