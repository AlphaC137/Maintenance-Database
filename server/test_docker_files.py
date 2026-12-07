import os

def test_docker_files():
    req_path = r"C:\Users\Stallion\Downloads\Maintenance-Database\server\requirements-report.txt"
    docker_path = r"C:\Users\Stallion\Downloads\Maintenance-Database\server\Dockerfile.report"

    assert os.path.exists(req_path), f"Missing {req_path}"
    assert os.path.exists(docker_path), f"Missing {docker_path}"

    req_text = open(req_path, "r", encoding="utf-8").read()
    docker_text = open(docker_path, "r", encoding="utf-8").read()

    assert "rapidocr-onnxruntime" in req_text, "Missing rapidocr-onnxruntime in requirements"
    assert "reportlab" in req_text, "Missing reportlab in requirements"
    assert "python:3.11-slim" in docker_text, "Dockerfile.report must use python:3.11-slim"
    assert "fonts-crosextra-carlito" in docker_text, "Dockerfile.report must install Carlito font"
    assert "EXPOSE 5005" in docker_text, "Dockerfile.report must expose port 5005"

    print("=== DOCKERFILE AND REQUIREMENTS VALIDATION PASSED ===")

if __name__ == "__main__":
    test_docker_files()
