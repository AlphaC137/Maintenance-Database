import sys
sys.path.append(r"C:\Users\Stallion\Downloads\Maintenance-Database\server")
from dss_core import DSSClient

dss = DSSClient()
dss.ensure_authenticated()

# Testing with real channel codes
test_channels = [
    "1000000$1$0$0",
    "1000000$1$0$1",
    "1000338$1$0$5",
    "1000510$1$0$0"
]

for ch in test_channels:
    payload = {
        "data": {
            "channelId": ch,
            "streamType": "1",
            "dataType": "1"
        }
    }
    r = dss.request("POST", "/brms/api/v1.0/MTS/Video/StartVideo", json_body=payload)
    print(f"Channel: {ch} -> Code: {r.get('code')}, Desc: {r.get('desc')}")
    if r.get("data"):
        print(f"  Data: {r.get('data')}")
