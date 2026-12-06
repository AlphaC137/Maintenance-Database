import os

def test_compose():
    path = r"C:\Users\Stallion\Downloads\Maintenance-Database\docker-compose.yml"
    assert os.path.exists(path), f"Missing {path}"
    content = open(path, "r", encoding="utf-8").read()

    assert "cctv_report_engine" in content, "docker-compose.yml missing cctv_report_engine service"
    assert "Dockerfile.report" in content, "docker-compose.yml missing Dockerfile.report reference"
    assert "REPORT_SERVICE_HOST=cctv_report_engine" in content, "cctv_backend missing REPORT_SERVICE_HOST"
    assert "5005:5005" in content, "cctv_report_engine missing port 5005"

    print("=== DOCKER COMPOSE CONFIGURATION VALIDATION PASSED ===")

if __name__ == "__main__":
    test_compose()
