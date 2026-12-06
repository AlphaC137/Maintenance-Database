import urllib.request
import json

def test_api():
    print("[*] Testing Express API Health endpoint...")
    req = urllib.request.Request("http://localhost:5000/api/alert-reports/health")
    with urllib.request.urlopen(req) as resp:
        assert resp.status == 200, f"Health check failed: {resp.status}"
        data = json.loads(resp.read().decode())
        assert data.get("status") == "ok", "Service status not ok"
        print(f"    -> OK: {data}")

    print("[*] Testing Express API History endpoint...")
    req = urllib.request.Request("http://localhost:5000/api/alert-reports/history")
    with urllib.request.urlopen(req) as resp:
        assert resp.status == 200, f"History check failed: {resp.status}"
        history = json.loads(resp.read().decode())
        assert isinstance(history, list), "History must be an array"
        print(f"    -> OK: Found {len(history)} historical report(s)")

    print("=== API ENDPOINT TESTS PASSED ===")

if __name__ == "__main__":
    test_api()
