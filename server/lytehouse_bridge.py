#!/usr/bin/env python3
"""Read-only Lytehouse camera inventory through the Lytehouse MCP server.

Called by the Maintenance-Database backend. It speaks MCP stdio to the real
lytehouse_server.py, so the dashboard is reading from the same MCP surface the
control room uses. It writes nothing to Lytehouse.

Output is JSON on stdout. RTSP credentials are redacted before output.
"""
import asyncio
import json
import os
import re
import sys
from collections import defaultdict
from datetime import datetime, timezone

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

MCP_DIR = os.environ.get("LYTEHOUSE_MCP_DIR", "/lytehouse-mcp")
SERVER = os.path.join(MCP_DIR, "lytehouse_server.py")
PY_BIN = os.environ.get("PYTHON_BIN", "python3")
TIMEOUT = 75


def redact_rtsp(value):
    if not isinstance(value, str):
        return value
    return re.sub(r"(rtsp?://)[^/]*@", r"\1***@", value)


def payload(result):
    text = "".join(getattr(c, "text", "") or "" for c in result.content)
    if not text:
        raise RuntimeError("MCP tool returned no text payload")
    return json.loads(text)


async def call(session, name, args=None):
    result = await session.call_tool(name, args or {})
    data = payload(result)
    if isinstance(data, dict) and data.get("error"):
        raise RuntimeError(f"{name}: {data['error']}")
    return data


async def collect():
    params = StdioServerParameters(
        command=PY_BIN,
        args=[SERVER],
        env={**os.environ},
    )
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            await asyncio.wait_for(session.initialize(), timeout=30)

            health = await call(session, "lytehouse_check_platform_health")
            if health.get("status") != "connected" or not health.get("authenticated"):
                raise RuntimeError("Lytehouse MCP authentication failed")

            sites_data = await call(session, "lytehouse_list_sites", {"limit": 5000})
            cameras_data = await call(session, "lytehouse_list_cameras", {"limit": 5000, "page": 1})
            offline_data = await call(session, "lytehouse_get_offline_cameras")
            fleet_data = await call(session, "lytehouse_get_fleet_health")

    sites = sites_data.get("sites", []) if isinstance(sites_data, dict) else []
    cameras = cameras_data.get("cameras", []) if isinstance(cameras_data, dict) else []
    offline_rows = offline_data.get("offline_cameras", []) if isinstance(offline_data, dict) else []
    fleet_cameras = fleet_data.get("cameras", []) if isinstance(fleet_data, dict) else []

    site_names = {s.get("id"): s.get("name", "") for s in sites}
    fleet_by_id = {c.get("camera_id"): c for c in fleet_cameras if c.get("camera_id")}
    offline_ids = set()
    for row in offline_rows:
        cid = row.get("camera_id") or row.get("id")
        if cid:
            offline_ids.add(cid)

    offline = []
    online = []
    by_site = defaultdict(lambda: {"site_id": "", "site_name": "", "total": 0, "online": 0, "offline": 0})

    for cam in cameras:
        cid = cam.get("id")
        site_id = cam.get("site_id")
        fleet = fleet_by_id.get(cid, {})
        common = {
            "id": cid,
            "name": cam.get("name", ""),
            "site_id": site_id,
            "site_name": site_names.get(site_id, ""),
            "channel": cam.get("channel", ""),
            "enabled": bool(cam.get("enabled")),
            "ip": redact_rtsp(cam.get("ip", "")),
            "processing": fleet.get("processing", ""),
            "recording": fleet.get("recording", ""),
        }
        key = site_id or "unknown"
        bucket = by_site[key]
        bucket["site_id"] = site_id or ""
        bucket["site_name"] = site_names.get(site_id, "Unknown site")
        bucket["total"] += 1
        if cid in offline_ids:
            offline.append({**common, "status": "Offline"})
            bucket["offline"] += 1
        else:
            online.append({**common, "status": "Online"})
            bucket["online"] += 1

    total = len(cameras)
    off_count = len(offline)
    return {
        "source": "Lytehouse MCP server",
        "generated_at": health.get("generated_at") or datetime.now(timezone.utc).isoformat(),
        "account": health.get("username", ""),
        "total_cameras": total,
        "online_count": total - off_count,
        "offline_count": off_count,
        "offline_percentage": round((off_count / total * 100), 2) if total else 0,
        "site_count": len(by_site),
        "sites": sorted(by_site.values(), key=lambda s: (-s["offline"], s["site_name"].casefold())),
        "offline": sorted(offline, key=lambda c: (c["site_name"].casefold(), c["name"].casefold())),
        "online": sorted(online, key=lambda c: (c["site_name"].casefold(), c["name"].casefold())),
    }


async def main():
    try:
        data = await asyncio.wait_for(collect(), timeout=TIMEOUT)
        print(json.dumps(data, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        sys.exit(1)


if __name__ == "__main__":
    asyncio.run(main())
