import os

def test_frontend():
    path = r"C:\Users\Stallion\Downloads\Maintenance-Database\src\pages\AlertReports.jsx"
    assert os.path.exists(path), f"File not found: {path}"
    content = open(path, "r", encoding="utf-8").read()
    assert "Client Alert Activity Report Studio" in content, "Missing title in AlertReports.jsx"
    assert "REQUIRED_SLOTS" in content, "Missing REQUIRED_SLOTS in AlertReports.jsx"
    assert "handleGenerateReport" in content, "Missing handleGenerateReport in AlertReports.jsx"
    print("=== FRONTEND COMPONENT VALIDATION PASSED ===")

if __name__ == "__main__":
    test_frontend()
