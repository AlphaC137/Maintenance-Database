#!/usr/bin/env python3
"""
DSS On-Demand Live Camera Frame Grabber
Connects to Dahua DSS Media Server (MTS), requests RTSP session,
and extracts live JPEG frame on demand via FFmpeg.
"""

import sys
import os
import json
import time
import base64
import subprocess
from typing import Dict, Any, Optional

current_dir = os.path.dirname(os.path.abspath(__file__))
if current_dir not in sys.path:
    sys.path.insert(0, current_dir)

from dss_core import DSSClient

# Determine suitable directory for saving frame
public_candidate = os.path.abspath(os.path.join(current_dir, "..", "public", "camera_views", "live"))
data_candidate = os.path.abspath(os.path.join(current_dir, "data", "live"))

if os.path.exists(os.path.dirname(public_candidate)):
    PUBLIC_LIVE_DIR = public_candidate
else:
    PUBLIC_LIVE_DIR = data_candidate

os.makedirs(PUBLIC_LIVE_DIR, exist_ok=True)

def grab_live_frame(channel_code: str, stream_type: int = 1, timeout_secs: int = 8) -> Dict[str, Any]:
    t0 = time.time()
    try:
        client = DSSClient()
        client.ensure_authenticated()

        payload = {
            "data": {
                "channelId": channel_code,
                "streamType": str(stream_type),
                "dataType": "1"
            }
        }

        # Query DSS MTS for stream token
        res = client.request("POST", "/brms/api/v1.0/MTS/Video/StartVideo", json_body=payload)
        data = res.get("data")
        if not data or not data.get("url"):
            # Fallback to streamType 2 (substream)
            if stream_type == 1:
                return grab_live_frame(channel_code, stream_type=2, timeout_secs=timeout_secs)
            return {
                "success": False,
                "channelCode": channel_code,
                "error": res.get("desc") or "Failed to allocate RTSP stream from DSS MTS"
            }

        url = data.get("url")
        token = data.get("token")
        rtsp_url = f"{url}?token={token}" if token and "?token=" not in url else url

        # Safe filename
        safe_ch = channel_code.replace("$", "_")
        filename = f"live_{safe_ch}_{int(time.time())}.jpg"
        filepath = os.path.join(PUBLIC_LIVE_DIR, filename)

        # Run FFmpeg to grab exactly 1 frame over TCP
        cmd = [
            "ffmpeg",
            "-y",
            "-rtsp_transport", "tcp",
            "-i", rtsp_url,
            "-vframes", "1",
            "-q:v", "2",
            filepath
        ]

        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout_secs)
        elapsed = round(time.time() - t0, 2)

        if os.path.exists(filepath) and os.path.getsize(filepath) > 1000:
            with open(filepath, "rb") as f:
                b64_str = base64.b64encode(f.read()).decode("utf-8")
            data_url = f"data:image/jpeg;base64,{b64_str}"

            return {
                "success": True,
                "channelCode": channel_code,
                "streamType": stream_type,
                "snapshotUrl": data_url,
                "dataUrl": data_url,
                "relativeUrl": f"/camera_views/live/{filename}",
                "filename": filename,
                "bytes": os.path.getsize(filepath),
                "elapsedSeconds": elapsed,
                "timestamp": time.strftime("%Y-%m-%d %H:%M:%S")
            }
        else:
            # If main stream timed out, try sub-stream once
            if stream_type == 1:
                return grab_live_frame(channel_code, stream_type=2, timeout_secs=timeout_secs)
            return {
                "success": False,
                "channelCode": channel_code,
                "error": f"FFmpeg exited with code {proc.returncode}: {proc.stderr[-200:] if proc.stderr else 'No output'}",
                "elapsedSeconds": elapsed
            }

    except subprocess.TimeoutExpired:
        if stream_type == 1:
            return grab_live_frame(channel_code, stream_type=2, timeout_secs=timeout_secs)
        return {
            "success": False,
            "channelCode": channel_code,
            "error": f"RTSP stream connection timed out after {timeout_secs}s",
            "elapsedSeconds": round(time.time() - t0, 2)
        }
    except Exception as e:
        return {
            "success": False,
            "channelCode": channel_code,
            "error": str(e),
            "elapsedSeconds": round(time.time() - t0, 2)
        }

def true_or_bool(val):
    return True if val else False

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Usage: dss_live_grabber.py <channelCode> [streamType]"}))
        sys.exit(1)

    ch = sys.argv[1]
    st = int(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2].isdigit() else 1
    result = grab_live_frame(ch, stream_type=st)
    print(json.dumps(result))
