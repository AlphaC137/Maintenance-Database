#!/usr/bin/env python3
"""
DSS Control Room Bridge for Maintenance Database
Provides site-level and plan-level Arming / Disarming integration with Dahua DSS Professional.
"""

import sys
import os
import json
import time
from typing import Dict, Any, List, Optional

# Import DSSClient locally or from dss-mcp fallback
try:
    from dss_core import DSSClient
except ImportError:
    current_dir = os.path.dirname(os.path.abspath(__file__))
    if current_dir not in sys.path:
        sys.path.insert(0, current_dir)
    try:
        from dss_core import DSSClient
    except ImportError:
        sys.path.append(r'C:\Users\Stallion\dss-mcp')
        from dss_core import DSSClient

CACHE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dss_sites_cache.json")
CACHE_TTL = 45  # seconds

def get_client() -> DSSClient:
    client = DSSClient()
    client.ensure_authenticated()
    return client

def update_single_plan(client: DSSClient, plan_id: str, new_template_id: str) -> bool:
    res = client.request('GET', f'/brms/api/v1.1/alarm/plan/{plan_id}')
    raw = res.get('data', {})
    if not raw or not raw.get('id'):
        raise ValueError(f"Plan {plan_id} not found on DSS")

    payload = dict(raw)
    payload["timeTemplateId"] = str(new_template_id)
    payload["sourceCodes"] = [s["sourceCode"] for s in raw.get("sources", []) if s.get("sourceCode")]
    if "sources" in payload:
        del payload["sources"]
    if "linkBridgeInfo" in payload:
        del payload["linkBridgeInfo"]

    # Aligned linkUserInfo format
    payload["linkUserInfo"] = {
        "status": "1",
        "userIds": [u["userId"] for u in raw.get("linkUserInfo", {}).get("users", []) if u.get("userId")],
        "userGroupIds": [g["groupId"] for g in raw.get("linkUserInfo", {}).get("userGroups", []) if g.get("groupId")]
    }

    # Fix null arrays required by DSS schema
    for link_key in ["linkSnapshotInfo", "linkRecordInfo", "linkOutputInfo"]:
        if link_key in payload and payload[link_key].get("channelIds") is None:
            payload[link_key]["channelIds"] = []
    for link_key in ["linkPtzInfo", "linkWallInfo", "linkAccessInfo", "linkAudioLightInfo", "linkAudioInfo", "linkGateInfo"]:
        if link_key in payload and payload[link_key].get("channels") is None:
            payload[link_key]["channels"] = []
    if "linkMailInfo" in payload and payload["linkMailInfo"].get("recipients") is None:
        payload["linkMailInfo"]["recipients"] = []
    if "linkQuickCommandInfo" in payload and payload["linkQuickCommandInfo"].get("quickCommands") is None:
        payload["linkQuickCommandInfo"]["quickCommands"] = []
    if "linkVoicePromptInfo" in payload and payload["linkVoicePromptInfo"].get("content") is None:
        payload["linkVoicePromptInfo"]["content"] = ""

    update_res = client.request('PUT', f'/brms/api/v1.1/alarm/plan/{plan_id}', json_body=payload)
    if update_res.get("code") == 1000:
        return True
    else:
        raise RuntimeError(f"DSS update failed for plan {plan_id}: {update_res.get('desc')} (code {update_res.get('code')})")

def fetch_all_sites_and_plans(force_refresh: bool = False) -> Dict[str, Any]:
    now = time.time()
    if not force_refresh and os.path.exists(CACHE_FILE):
        try:
            with open(CACHE_FILE, "r", encoding="utf-8") as f:
                cached = json.load(f)
                if now - cached.get("timestamp", 0) < CACHE_TTL:
                    return cached.get("data")
        except Exception:
            pass

    client = get_client()

    # 1. Fetch devices (sites)
    devices_res = client.list_devices()
    devices = devices_res if isinstance(devices_res, list) else []

    # 2. Fetch all alarm plans
    plans_res = client.request("POST", "/brms/api/v1.1/alarm/plan/fetch/page", json_body={"page": 1, "pageSize": 1000})
    plans_list = plans_res.get("data", {}).get("pageData", [])

    # Map plans by deviceCode
    # In each plan, sources has sourceCode like "1000465$1$0$0". Prefix is deviceCode.
    plans_by_device: Dict[str, List[Dict[str, Any]]] = {}
    for p in plans_list:
        pid = str(p.get("id"))
        pname = p.get("planName", "")
        tid = str(p.get("timeTemplateId", ""))
        tname = p.get("timeTemplateName", "")
        atype_id = str(p.get("alarmTypeId", ""))
        atype_name = p.get("alarmTypeName", "")
        sources = p.get("sources", [])
        
        # Collect distinct device codes linked to this plan
        device_codes = set()
        for s in sources:
            scode = s.get("sourceCode", "")
            if "$" in scode:
                dcode = scode.split("$")[0]
                device_codes.add(dcode)
        
        plan_summary = {
            "id": pid,
            "name": pname,
            "alarmTypeId": atype_id,
            "alarmTypeName": atype_name,
            "timeTemplateId": tid,
            "timeTemplateName": tname,
            "sourceCount": len(sources),
            "status": "ARMED" if tid == "1" else ("DISARMED" if tid == "4" else "CUSTOM")
        }

        for dcode in device_codes:
            if dcode not in plans_by_device:
                plans_by_device[dcode] = []
            plans_by_device[dcode].append(plan_summary)

    # 3. Build site-level inventory
    sites = []
    armed_count = 0
    disarmed_count = 0
    partial_count = 0
    no_plans_count = 0

    for dev in devices:
        dcode = str(dev.get("code") or dev.get("deviceCode") or "")
        dname = dev.get("name", "Unknown Site")
        dip = dev.get("deviceIp", "")
        dstat = dev.get("status", "1")  # 1 is online
        dcat = dev.get("category", "")
        
        # Count video channels
        video_channels = 0
        for unit in dev.get("units", []):
            if unit.get("unitType") == "1":
                video_channels += len(unit.get("channels", []))
        chans = video_channels if video_channels > 0 else dev.get("channelCount", 0)

        site_plans = plans_by_device.get(dcode, [])
        total_plans = len(site_plans)

        if total_plans == 0:
            arm_status = "NO_PLANS"
            no_plans_count += 1
        else:
            armed_plans = sum(1 for p in site_plans if p["timeTemplateId"] == "1")
            disarmed_plans = sum(1 for p in site_plans if p["timeTemplateId"] == "4")
            
            if armed_plans == total_plans:
                arm_status = "ARMED"
                armed_count += 1
            elif disarmed_plans == total_plans:
                arm_status = "DISARMED"
                disarmed_count += 1
            else:
                arm_status = "PARTIAL"
                partial_count += 1

        sites.append({
            "deviceCode": dcode,
            "name": dname,
            "ip": dip,
            "online": dstat == "1",
            "category": dcat,
            "channelCount": chans,
            "planCount": total_plans,
            "armStatus": arm_status,
            "plans": site_plans
        })

    # Sort sites by name
    sites.sort(key=lambda s: s["name"].lower())

    result_data = {
        "timestamp": now,
        "kpis": {
            "totalSites": len(sites),
            "totalPlans": len(plans_list),
            "armedSites": armed_count,
            "disarmedSites": disarmed_count,
            "partialSites": partial_count,
            "noPlansSites": no_plans_count
        },
        "sites": sites
    }

    # Save to cache
    try:
        with open(CACHE_FILE, "w", encoding="utf-8") as f:
            json.dump({"timestamp": now, "data": result_data}, f)
    except Exception:
        pass

    return result_data

def arm_site(device_code: str) -> Dict[str, Any]:
    """Arm site: change all linked plans to '1' (All-Period Template)"""
    client = get_client()
    data = fetch_all_sites_and_plans(force_refresh=True)
    target_site = None
    for s in data["sites"]:
        if s["deviceCode"] == device_code:
            target_site = s
            break
            
    if not target_site:
        raise ValueError(f"Site with deviceCode '{device_code}' not found")

    plans = target_site.get("plans", [])
    if not plans:
        return {"success": False, "message": f"Site '{target_site['name']}' has no alarm plans configured in DSS."}

    updated = []
    already_armed = []
    errors = []

    for p in plans:
        pid = p["id"]
        if p["timeTemplateId"] == "1":
            already_armed.append(pid)
            continue
        try:
            update_single_plan(client, pid, "1")
            updated.append(pid)
        except Exception as e:
            errors.append({"planId": pid, "error": str(e)})

    # Invalidate cache
    if os.path.exists(CACHE_FILE):
        try:
            os.remove(CACHE_FILE)
        except Exception:
            pass

    return {
        "success": len(errors) == 0,
        "deviceCode": device_code,
        "siteName": target_site["name"],
        "armStatus": "ARMED",
        "updatedPlans": updated,
        "alreadyArmed": already_armed,
        "errors": errors
    }

def disarm_site(device_code: str) -> Dict[str, Any]:
    """Disarm site: change all linked plans to '4' (After Hours & WeekEn)"""
    client = get_client()
    data = fetch_all_sites_and_plans(force_refresh=True)
    target_site = None
    for s in data["sites"]:
        if s["deviceCode"] == device_code:
            target_site = s
            break
            
    if not target_site:
        raise ValueError(f"Site with deviceCode '{device_code}' not found")

    plans = target_site.get("plans", [])
    if not plans:
        return {"success": False, "message": f"Site '{target_site['name']}' has no alarm plans configured in DSS."}

    updated = []
    already_disarmed = []
    errors = []

    for p in plans:
        pid = p["id"]
        if p["timeTemplateId"] == "4":
            already_disarmed.append(pid)
            continue
        try:
            update_single_plan(client, pid, "4")
            updated.append(pid)
        except Exception as e:
            errors.append({"planId": pid, "error": str(e)})

    # Invalidate cache
    if os.path.exists(CACHE_FILE):
        try:
            os.remove(CACHE_FILE)
        except Exception:
            pass

    return {
        "success": len(errors) == 0,
        "deviceCode": device_code,
        "siteName": target_site["name"],
        "armStatus": "DISARMED",
        "updatedPlans": updated,
        "alreadyDisarmed": already_disarmed,
        "errors": errors
    }

def arm_plan(plan_id: str) -> Dict[str, Any]:
    client = get_client()
    update_single_plan(client, plan_id, "1")
    if os.path.exists(CACHE_FILE):
        try:
            os.remove(CACHE_FILE)
        except Exception:
            pass
    return {"success": True, "planId": plan_id, "timeTemplateId": "1", "status": "ARMED"}

def disarm_plan(plan_id: str) -> Dict[str, Any]:
    client = get_client()
    update_single_plan(client, plan_id, "4")
    if os.path.exists(CACHE_FILE):
        try:
            os.remove(CACHE_FILE)
        except Exception:
            pass
    return {"success": True, "planId": plan_id, "timeTemplateId": "4", "status": "DISARMED"}


# ─────────────────────────────────────────────────────────────────────────────
# Fleet Discovery / Sync
# ─────────────────────────────────────────────────────────────────────────────

def fleet_sync() -> Dict[str, Any]:
    """
    Return a full structured inventory of all NVRs/devices with their channels/cameras.
    Uses list_devices() from dss_core.py — no reimplementation.
    """
    client = get_client()
    raw_devices = client.list_devices()

    devices_out = []
    for d in raw_devices:
        device_code = str(d.get("code") or d.get("deviceCode") or "")
        status_raw = str(d.get("status", ""))
        status = "online" if status_raw == "1" else "offline"

        # Collect camera channels (unitType "1" = video unit)
        cameras = []
        for unit in d.get("units", []):
            for ch in unit.get("channels", []):
                # Include video channels (channelType 1) and anything named IPC
                if str(ch.get("channelType")) == "1" or "IPC" in str(ch.get("channelName", "")):
                    ch_status_raw = str(ch.get("status", ""))
                    cameras.append({
                        "channelCode": ch.get("channelCode"),
                        "channelName": ch.get("channelName"),
                        "channelSeq": ch.get("channelSeq"),
                        "status": "online" if ch_status_raw == "1" else "offline"
                    })

        channel_count = len(cameras) if cameras else int(d.get("channelCount") or 0)

        devices_out.append({
            "deviceCode": device_code,
            "name": d.get("name", ""),
            "ip": d.get("deviceIp", ""),
            "port": d.get("port") or d.get("devicePort"),
            "sn": d.get("sn"),
            "model": d.get("deviceModelStr") or d.get("deviceModel"),
            "firmware": d.get("firmware") or d.get("firmwareVersion"),
            "deviceType": d.get("deviceType") or d.get("category"),
            "status": status,
            "orgCode": d.get("orgCode") or d.get("departmentCode"),
            "channelCount": channel_count,
            "cameras": cameras
        })

    devices_out.sort(key=lambda d: d["name"].lower())

    return {
        "timestamp": time.time(),
        "totalDevices": len(devices_out),
        "onlineDevices": sum(1 for d in devices_out if d["status"] == "online"),
        "offlineDevices": sum(1 for d in devices_out if d["status"] == "offline"),
        "devices": devices_out
    }


# ─────────────────────────────────────────────────────────────────────────────
# Fleet Health Sentinel
# ─────────────────────────────────────────────────────────────────────────────

def health_check() -> Dict[str, Any]:
    """
    Identify offline devices and camera health stats across the fleet.
    """
    client = get_client()
    raw_devices = client.list_devices()

    total_devices = 0
    online_devices = 0
    offline_devices = 0
    total_cameras = 0
    online_cameras = 0
    offline_cameras = 0
    offline_list = []

    for d in raw_devices:
        total_devices += 1
        device_code = str(d.get("code") or d.get("deviceCode") or "")
        device_name = d.get("name", "")
        device_ip = d.get("deviceIp", "")
        status_raw = str(d.get("status", ""))
        is_online = status_raw == "1"

        if is_online:
            online_devices += 1
        else:
            offline_devices += 1

        # Count cameras for this device
        dev_cam_total = 0
        dev_cam_online = 0
        dev_cam_offline = 0

        for unit in d.get("units", []):
            for ch in unit.get("channels", []):
                if str(ch.get("channelType")) == "1" or "IPC" in str(ch.get("channelName", "")):
                    dev_cam_total += 1
                    total_cameras += 1
                    ch_status_raw = str(ch.get("status", ""))
                    if ch_status_raw == "1":
                        dev_cam_online += 1
                        online_cameras += 1
                    else:
                        dev_cam_offline += 1
                        offline_cameras += 1

        if not is_online:
            offline_list.append({
                "deviceCode": device_code,
                "name": device_name,
                "ip": device_ip,
                "offlineSince": None,  # DSS doesn't expose this directly
                "cameras": {
                    "total": dev_cam_total,
                    "online": dev_cam_online,
                    "offline": dev_cam_offline
                }
            })

    return {
        "timestamp": time.time(),
        "totalDevices": total_devices,
        "onlineDevices": online_devices,
        "offlineDevices": offline_devices,
        "cameraStats": {
            "total": total_cameras,
            "online": online_cameras,
            "offline": offline_cameras
        },
        "offlineList": offline_list
    }

def get_online_users() -> Dict[str, Any]:
    """
    Retrieve list of operators / users currently logged into DSS.
    """
    client = get_client()
    users = client.get_online_users()
    return {
        "timestamp": time.time(),
        "count": len(users),
        "users": users
    }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "No command provided"}))
        sys.exit(1)

    cmd = sys.argv[1].lower()
    try:
        if cmd == "get-sites":
            force = len(sys.argv) > 2 and sys.argv[2] == "--force"
            res = fetch_all_sites_and_plans(force_refresh=force)
            print(json.dumps(res))
        elif cmd == "arm-site":
            if len(sys.argv) < 3:
                print(json.dumps({"error": "deviceCode required"}))
                sys.exit(1)
            res = arm_site(sys.argv[2])
            print(json.dumps(res))
        elif cmd == "disarm-site":
            if len(sys.argv) < 3:
                print(json.dumps({"error": "deviceCode required"}))
                sys.exit(1)
            res = disarm_site(sys.argv[2])
            print(json.dumps(res))
        elif cmd == "arm-plan":
            if len(sys.argv) < 3:
                print(json.dumps({"error": "planId required"}))
                sys.exit(1)
            res = arm_plan(sys.argv[2])
            print(json.dumps(res))
        elif cmd == "disarm-plan":
            if len(sys.argv) < 3:
                print(json.dumps({"error": "planId required"}))
                sys.exit(1)
            res = disarm_plan(sys.argv[2])
            print(json.dumps(res))
        elif cmd == "health":
            client = get_client()
            print(json.dumps({
                "status": "connected",
                "host": client.host,
                "user": client.username,
                "tokenActive": bool(client.token)
            }))
        elif cmd == "fleet-sync":
            res = fleet_sync()
            print(json.dumps(res))
        elif cmd == "health-check":
            res = health_check()
            print(json.dumps(res))
        elif cmd == "online-users":
            res = get_online_users()
            print(json.dumps(res))
        else:
            print(json.dumps({"error": f"Unknown command: {cmd}"}))
            sys.exit(1)
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)
