#!/usr/bin/env python3
"""
Dahua DSS Professional Core Client Engine
Engineered for Stallion Integrated & SOC Operations
Author: Charles, Lead Systems Architect
"""

import os
import sys
import json
import time
import hashlib
from typing import Optional, Dict, Any, List
import urllib3
import requests

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

class DSSClient:
    def __init__(
        self,
        host: Optional[str] = None,
        port: Optional[int] = None,
        username: Optional[str] = None,
        password: Optional[str] = None,
        client_type: str = "WINPC_V2"
    ):
        self.host = host or os.getenv("DSS_HOST", "192.168.20.31")
        self.port = int(port or os.getenv("DSS_PORT", "443"))
        self.username = username or os.getenv("DSS_USERNAME", "Charles")
        self.password = password or os.getenv("DSS_PASSWORD", "Stallion_2550")
        self.client_type = client_type or os.getenv("DSS_CLIENT_TYPE", "WINPC_V2")
        self.base_url = f"https://{self.host}:{self.port}"
        
        self.session = requests.Session()
        self.session.verify = False
        
        self.token: Optional[str] = None
        self.token_expiry: float = 0.0
        self.user_id: Optional[str] = None
        self.cache_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".token_cache.json")
        self._load_cached_token()

    @staticmethod
    def _md5(val: str) -> str:
        if isinstance(val, str):
            val = val.encode("utf-8")
        return hashlib.md5(val).hexdigest()

    def _load_cached_token(self):
        if os.path.exists(self.cache_file):
            try:
                with open(self.cache_file, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    if data.get("host") == self.host and data.get("username") == self.username:
                        if time.time() < data.get("expiry", 0):
                            self.token = data.get("token")
                            self.token_expiry = data.get("expiry", 0)
                            self.user_id = data.get("userId")
            except Exception:
                pass

    def _save_cached_token(self):
        try:
            with open(self.cache_file, "w", encoding="utf-8") as f:
                json.dump({
                    "host": self.host,
                    "username": self.username,
                    "token": self.token,
                    "expiry": self.token_expiry,
                    "userId": self.user_id
                }, f, indent=2)
        except Exception:
            pass

    def authenticate(self) -> bool:
        """
        Execute two-stage challenge-response authentication with Dahua DSS:
        1. Query challenge (/admin/API/accounts/authorize) -> realm, randomKey
        2. Compute nested MD5 signature:
           temp1 = md5(password)
           temp2 = md5(username + temp1)
           temp3 = md5(temp2)
           temp4 = md5(username:realm:temp3)
           signature = md5(temp4:randomKey)
        3. Post response -> retrieve X-Subject-Token
        """
        challenge_url = f"{self.base_url}/admin/API/accounts/authorize"
        init_body = {
            "userName": self.username,
            "clientType": self.client_type
        }
        
        res1 = self.session.post(challenge_url, json=init_body, timeout=10)
        if res1.status_code != 401:
            raise ConnectionError(f"Unexpected challenge response: HTTP {res1.status_code} - {res1.text}")
        
        challenge = res1.json()
        realm = challenge.get("realm")
        random_key = challenge.get("randomKey")
        if not realm or not random_key:
            raise ValueError(f"Malformed challenge returned from DSS: {challenge}")

        # Compute signature
        t1 = self._md5(self.password)
        t2 = self._md5(self.username + t1)
        t3 = self._md5(t2)
        t4 = self._md5(f"{self.username}:{realm}:{t3}")
        sig = self._md5(f"{t4}:{random_key}")

        auth_body = {
            "userName": self.username,
            "randomKey": random_key,
            "signature": sig,
            "clientType": self.client_type
        }

        res2 = self.session.post(challenge_url, json=auth_body, timeout=10)
        auth_data = res2.json()

        if res2.status_code == 200 and "token" in auth_data:
            self.token = auth_data["token"]
            self.user_id = auth_data.get("userId")
            # tokenRate is in seconds (typically 1800s / 30 mins)
            duration = int(auth_data.get("tokenRate") or 1800)
            self.token_expiry = time.time() + duration - 60
            self._save_cached_token()
            return True
        elif auth_data.get("code") == 2004:
            # User already logged in on server side - re-use cached token or reset
            if self.token:
                return True
            raise PermissionError(f"Dahua DSS rejected login: User '{self.username}' session already active (code 2004).")
        else:
            raise PermissionError(f"Authentication failed: {auth_data}")

    def ensure_authenticated(self) -> str:
        if self.token and time.time() < self.token_expiry:
            return self.token
        self.authenticate()
        return self.token

    def _headers(self) -> Dict[str, str]:
        token = self.ensure_authenticated()
        return {
            "X-Subject-Token": token,
            "Content-Type": "application/json;charset=UTF-8"
        }

    def request(self, method: str, path: str, json_body: Optional[Dict[str, Any]] = None, params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        url = f"{self.base_url}{path}"
        headers = self._headers()
        
        try:
            r = self.session.request(method, url, headers=headers, json=json_body, params=params, timeout=15)
        except requests.exceptions.RequestException as e:
            raise ConnectionError(f"Failed to communicate with DSS server at {url}: {e}")

        # Check for expired token / unauthenticated
        if r.status_code == 401 or (r.headers.get("content-type", "").startswith("application/json") and r.json().get("code") in [100004, 100005, 1104]):
            # Retry once with refreshed authentication
            self.authenticate()
            headers = self._headers()
            r = self.session.request(method, url, headers=headers, json=json_body, params=params, timeout=15)

        try:
            return r.json()
        except Exception:
            return {"status_code": r.status_code, "text": r.text}

    def check_health(self) -> Dict[str, Any]:
        """Query platform software version and uptime/identity."""
        url = f"{self.base_url}/brms/api/platform/version"
        r = self.session.get(url, timeout=5)
        ver_info = r.json() if r.status_code == 200 else {}
        is_auth = False
        overview = {}
        try:
            self.ensure_authenticated()
            is_auth = True
            ov_res = self.request("GET", "/brms/api/v1.1/account/device/overview")
            overview = ov_res.get("data", {})
        except Exception as e:
            overview = {"error": str(e)}

        return {
            "status": "connected" if ver_info else "unreachable",
            "server": f"{self.host}:{self.port}",
            "platform": ver_info.get("platform", "Dahua DSS"),
            "softwareVersion": ver_info.get("softwareVersion"),
            "protocolVersion": ver_info.get("protocolVersion"),
            "authenticated": is_auth,
            "username": self.username,
            "deviceOverview": overview
        }

    def get_device_overview(self) -> Dict[str, Any]:
        """Retrieve total, online, and offline counts for surveillance recorders."""
        res = self.request("GET", "/brms/api/v1.1/account/device/overview")
        return res.get("data", {})

    def list_organization_tree(self) -> List[Dict[str, Any]]:
        """Retrieve the organizational hierarchy and client site departments."""
        res = self.request("GET", "/admin/API/tree/deviceOrg")
        return res.get("data", {}).get("departments", [])

    def list_devices(self, online_only: bool = False, search: Optional[str] = None) -> List[Dict[str, Any]]:
        """
        Retrieve all 200 surveillance recorders / NVRs / edge units registered in DSS.
        Includes IP, Port, Serial Number, Status, Model, OrgCode, and Channel breakdown.
        """
        res = self.request("POST", "/admin/API/tree/devices", json_body={})
        devices = res.get("data", {}).get("devices", [])
        
        filtered = []
        for d in devices:
            if online_only and str(d.get("status")) != "1":
                continue
            if search:
                s_lower = search.lower()
                name = str(d.get("name", "")).lower()
                ip = str(d.get("deviceIp", "")).lower()
                sn = str(d.get("sn", "")).lower()
                code = str(d.get("code", "")).lower()
                model = str(d.get("deviceModelStr", "")).lower()
                if not (s_lower in name or s_lower in ip or s_lower in sn or s_lower in code or s_lower in model):
                    continue
            filtered.append(d)
        return filtered

    def get_device_by_code(self, device_code: str) -> Optional[Dict[str, Any]]:
        """Find a specific device and its channels by its device code."""
        devices = self.list_devices()
        for d in devices:
            if str(d.get("code")) == str(device_code):
                return d
        return None

    def list_cameras(self, device_code: Optional[str] = None, site_name: Optional[str] = None) -> List[Dict[str, Any]]:
        """
        Flatten and return all camera channels across all devices or for a specific device / site.
        """
        devices = self.list_devices()
        cameras = []
        for d in devices:
            if device_code and str(d.get("code")) != str(device_code):
                continue
            if site_name and site_name.lower() not in str(d.get("name", "")).lower():
                continue
            
            d_name = d.get("name")
            d_code = d.get("code")
            d_ip = d.get("deviceIp")
            d_status = d.get("status")

            for unit in d.get("units", []):
                for ch in unit.get("channels", []):
                    # channelType 1 is video camera
                    if str(ch.get("channelType")) == "1" or "IPC" in str(ch.get("channelName", "")):
                        cameras.append({
                            "channelCode": ch.get("channelCode"),
                            "channelName": ch.get("channelName"),
                            "channelSeq": ch.get("channelSeq"),
                            "status": ch.get("status"), # 1 = online, 2/0 = offline
                            "deviceCode": d_code,
                            "deviceName": d_name,
                            "deviceIp": d_ip,
                            "deviceStatus": d_status,
                            "gpsX": ch.get("gpsX"),
                            "gpsY": ch.get("gpsY")
                        })
        return cameras

    def get_live_stream_url(self, channel_code: str, stream_type: int = 1) -> Dict[str, Any]:
        """
        Obtain real-time RTSP stream URL for a given camera channelCode (e.g. '1000000$1$0$0').
        streamType: 1 for Main Stream, 2 for Sub Stream.
        """
        payload = {
            "data": {
                "channelId": channel_code,
                "streamType": str(stream_type),
                "dataType": "1"
            }
        }
        res = self.request("POST", "/admin/API/MTS/Video/StartVideo", json_body=payload)
        data = res.get("data", {})
        return {
            "channelCode": channel_code,
            "streamType": stream_type,
            "rtspUrl": data.get("url"),
            "session": data.get("session"),
            "token": data.get("token"),
            "raw": data
        }

    def get_event_broker_config(self) -> Dict[str, Any]:
        """Retrieve real-time event broker messaging endpoints (ActiveMQ, MQTT, AMQP)."""
        res = self.request("POST", "/admin/API/BRM/Config/GetMqConfig", json_body={})
        return res.get("data", {})

    # ==================== USER MANAGEMENT ====================

    def list_users(self, search: Optional[str] = None, online_only: bool = False) -> List[Dict[str, Any]]:
        """
        Retrieve all DSS user accounts from /brms/api/v1.1/user/list.
        Returns full user objects including id, userName, isOnline, userType, status, groupId.
        """
        res = self.request("GET", "/brms/api/v1.1/user/list")
        users = res.get("data", {}).get("results", [])
        filtered = []
        for u in users:
            if online_only and str(u.get("isOnline")) != "1":
                continue
            if search:
                sl = search.lower()
                if sl not in str(u.get("userName", "")).lower() and sl not in str(u.get("id", "")).lower():
                    continue
            filtered.append(u)
        return filtered

    def get_user_by_id(self, user_id: str) -> Optional[Dict[str, Any]]:
        """Retrieve a specific DSS user by their numeric user ID."""
        users = self.list_users()
        for u in users:
            if str(u.get("id")) == str(user_id):
                return u
        return None

    def get_user_by_name(self, username: str) -> Optional[Dict[str, Any]]:
        """Retrieve a specific DSS user by their username (case-insensitive)."""
        users = self.list_users()
        uname_lower = username.lower()
        for u in users:
            if str(u.get("userName", "")).lower() == uname_lower:
                return u
        return None

    def list_user_groups(self) -> List[Dict[str, Any]]:
        """Retrieve all DSS user groups (Operators, Premium desks, etc.)."""
        res = self.request("GET", "/brms/api/v1.1/user/group/list")
        return res.get("data", {}).get("results", []) or res.get("data", []) or []

    def get_online_users(self) -> List[Dict[str, Any]]:
        """Return only currently logged-in DSS users."""
        return self.list_users(online_only=True)

    def get_user_device_access(self, user_id: str) -> Dict[str, Any]:
        """
        Attempt to retrieve which devices/orgs a user has access to.
        Tries multiple endpoint patterns discovered via DSS API probing.
        """
        results = {}
        endpoints_to_try = [
            ("GET", f"/brms/api/v1.1/user/{user_id}/devices"),
            ("GET", f"/brms/api/v1.1/user/{user_id}/channels"),
            ("GET", f"/brms/api/v1.1/user/{user_id}/roles"),
            ("GET", f"/brms/api/v1.1/user/{user_id}/privileges"),
            ("GET", f"/brms/api/v1.1/user/{user_id}/permission"),
            ("POST", "/admin/API/tree/deviceOrgByUser", {"userId": user_id}),
        ]
        for method, path in endpoints_to_try[:5]:
            try:
                r = self.request(method, path)
                if r.get("code") in [1000, 200, 0] or (r.get("data") and r["data"]):
                    results[path] = r.get("data", r)
            except Exception:
                pass
        # Try the POST version
        try:
            r = self.request("POST", "/admin/API/tree/deviceOrgByUser", json_body={"userId": user_id})
            if r.get("code") in [1000, 200, 0] or r.get("data"):
                results["/admin/API/tree/deviceOrgByUser"] = r.get("data", r)
        except Exception:
            pass
        return results

    # ==================== ALARM & EVENT MANAGEMENT ====================

    def query_alarms(
        self,
        start_time: Optional[str] = None,
        end_time: Optional[str] = None,
        alarm_type: Optional[int] = None,
        status: Optional[int] = None,
        page: int = 1,
        page_size: int = 50,
        channel_code: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Query DSS alarm/event records with optional time range, type, status, and camera filter.
        status: 0=unprocessed, 1=processed, 2=ignored. alarm_type: varies per DSS config.
        """
        payload: Dict[str, Any] = {
            "pageNum": page,
            "pageSize": page_size,
        }
        if start_time:
            payload["startTime"] = start_time
        if end_time:
            payload["endTime"] = end_time
        if alarm_type is not None:
            payload["alarmType"] = alarm_type
        if status is not None:
            payload["status"] = status
        if channel_code:
            payload["channelId"] = channel_code

        # Try primary alarm query endpoints in order of likelihood
        for path in [
            "/admin/API/BRM/AlarmRecord/GetAlarmRecord",
            "/admin/API/alarm/record/list",
            "/brms/api/v1.1/alarm/record",
            "/admin/API/alarm/list",
        ]:
            try:
                res = self.request("POST", path, json_body={"data": payload})
                if res.get("code") in [1000, 200, 0]:
                    return {"endpoint": path, "data": res.get("data", {}), "code": res.get("code")}
                # Try without wrapping
                res2 = self.request("POST", path, json_body=payload)
                if res2.get("code") in [1000, 200, 0]:
                    return {"endpoint": path, "data": res2.get("data", {}), "code": res2.get("code")}
            except Exception:
                pass
        return {"error": "No alarm query endpoint responded successfully", "tried_payload": payload}

    def get_unprocessed_alarm_count(self) -> Dict[str, Any]:
        """
        Query count of unprocessed (pending) alarms in the DSS queue.
        Uses status=0 (unprocessed) filter.
        """
        return self.query_alarms(status=0, page_size=1)

    def list_alarm_plans(self, page: int = 1, page_size: int = 100) -> Dict[str, Any]:
        """
        Retrieve configured alarm plans (rules that route alerts to operators).
        """
        payload = {"pageNum": page, "pageSize": page_size}
        res = self.request("POST", "/admin/API/BRM/AlarmPlan/GetAlarmPlanSummary", json_body={"data": payload})
        if res.get("code") in [1000, 200, 0]:
            return res.get("data", {})
        # Fallback
        res2 = self.request("POST", "/admin/API/BRM/AlarmPlan/GetAlarmPlanSummary", json_body=payload)
        return res2.get("data", res2)

    def raw_api_call(self, method: str, path: str, body: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """
        Execute a raw authenticated API call to any DSS endpoint.
        Useful for exploring undocumented APIs or running one-off queries.
        """
        return self.request(method.upper(), path, json_body=body)

    def logout(self) -> bool:
        """Explicitly unauthorize and terminate active DSS session token."""
        if not self.token:
            return True
        try:
            r = self.session.post(
                f"{self.base_url}/admin/API/accounts/unauthorize",
                headers={"X-Subject-Token": self.token},
                json={},
                timeout=5
            )
            success = r.status_code == 200 and r.json().get("code") == 1000
            self.token = None
            self.token_expiry = 0
            if os.path.exists(self.cache_file):
                try:
                    os.remove(self.cache_file)
                except Exception:
                    pass
            return success
        except Exception:
            return False
