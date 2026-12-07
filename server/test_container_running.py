import subprocess
import urllib.request
import json
import time

def test_container():
    print("[*] Checking cctv_report_engine container status...")
    out = subprocess.check_output(
        ["docker", "ps", "--filter", "name=cctv_report_engine", "--format", "{{.Names}} - {{.Status}}"],
        text=True
    ).strip()
    print(f"    -> Status: {out}")
    assert "cctv_report_engine" in out, "cctv_report_engine is not running in Docker"

    print("[*] Checking health endpoint on port 5005...")
    req = urllib.request.Request("http://localhost:5005/api/alert-reports/health")
    with urllib.request.urlopen(req) as resp:
        assert resp.status == 200, f"Health check returned {resp.status}"
        data = json.loads(resp.read().decode())
        assert data.get("status") == "ok", "Service status is not ok"
        print(f"    -> OK: {data}")

    print("=== DOCKER CONTAINER VERIFICATION PASSED ===")

if __name__ == "__main__":
    test_container()
