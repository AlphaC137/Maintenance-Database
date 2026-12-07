import os
import sys
import json
import tempfile

from alert_report_engine import (
    normalize_camera_export,
    classify_and_ocr_images,
    run_build_report,
    REPORTS_DIR
)

def test_engine():
    print("[*] Testing Camera Export Normalization...")
    sample_xlsx = r"C:\Users\Stallion\Downloads\New D\camera_alert_ranking_2026-11-23T07_00_23.427899683+02_00.xlsx"
    with tempfile.NamedTemporaryFile(suffix=".xlsx", delete=False) as tf:
        out_xlsx = tf.name

    try:
        norm_res = normalize_camera_export(sample_xlsx, out_xlsx)
        assert "sites" in norm_res, "Normalization result missing 'sites'"
        assert norm_res["total_alerts"] > 0, "Normalization total_alerts must be > 0"
        print(f"    -> OK: {len(norm_res['sites'])} site(s), {norm_res['total_alerts']} total alerts")

        print("[*] Testing Branded PDF Report Generation...")
        sample_config = r"C:\Users\Stallion\Downloads\New D\report_config.json"
        test_pdf = os.path.join(REPORTS_DIR, "Engine_Verification_Report.pdf")

        gen_res = run_build_report(sample_config, test_pdf)
        assert gen_res["status"] == "success", "Report generation failed"
        assert os.path.exists(test_pdf), f"PDF file not found: {test_pdf}"
        assert gen_res["page_count"] > 0, "No pages generated"
        assert len(gen_res["previews"]) == gen_res["page_count"], "Preview page count mismatch"
        print(f"    -> OK: {gen_res['page_count']} pages generated, previews created in {len(gen_res['previews'])} files")

        print("[*] Testing Chart Classification & RapidOCR...")
        sample_imgs = [
            r"C:\Users\Stallion\Downloads\New D\Site Alerts-2026_11_23, 07_00_38.png",
            r"C:\Users\Stallion\Downloads\New D\Alerts by site and camera-2026_11_23, 07_00_31.png"
        ]
        classified = classify_and_ocr_images(sample_imgs)
        assert len(classified) > 0, "Failed to classify chart images"
        print(f"    -> OK: Classified {len(classified)} chart(s): {list(classified.keys())}")

        print("=== ALL REPORT ENGINE TESTS PASSED ===")
    finally:
        if os.path.exists(out_xlsx):
            os.remove(out_xlsx)

if __name__ == "__main__":
    test_engine()
