import os
import sys
import fitz
from sop_engine import build_sop_workbook

if __name__ == "__main__":
    # Test with extracted images from 146 Kloof Roy Silver
    pdf_path = r"C:\Users\Stallion\Downloads\146_kloof_roy_silver-2026-11-23T10-43-13-254Z.pdf"
    doc = fitz.open(pdf_path)
    out_dir = r"C:\Users\Stallion\Downloads\reports\sop_test_images"
    os.makedirs(out_dir, exist_ok=True)
    
    # Extract images to files
    cams = [
        {"n": 1, "camera_name": "Kloof Corner", "xref": 8, "adj": "No Suggestion", "inst": "1. 1x Rule on camera\n   * Rule 1: Human Detection (24/7)\n2. Instructions:\n   * Armed response for suspicious movement near wall\n   * Post situation awareness on WhatsApp", "pri": "Low"},
        {"n": 2, "camera_name": "Braai Area", "xref": 13, "adj": "Better lighting in the area for better detection", "inst": "1. 1x Rule on camera\n   * Rule 1: Human Detection (24/7)\n2. Instructions:\n   * Armed response for activity after 22:00\n   * Alert on-site guard", "pri": "Medium"},
        {"n": 3, "camera_name": "Main to Flat", "xref": 14, "adj": "No Suggestion", "inst": "1. 1x Rule on camera\n   * Rule 1: Human Detection (24/7)\n2. Instructions:\n   * Armed response for breach on walkway", "pri": "Low"},
        {"n": 4, "camera_name": "Flatlet to Main", "xref": 15, "adj": "No Suggestion", "inst": "1. 1x Rule on camera\n   * Rule 1: Human Detection (24/7)\n2. Instructions:\n   * Armed response for breach on walkway", "pri": "Low"},
        {"n": 5, "camera_name": "Kloof Street", "xref": 16, "adj": "Trim tree branches causing potential blind spots", "inst": "1. 1x Rule on camera\n   * Rule 1: Human Detection (24/7)\n   * Rule 2: Vehicle Loitering Detection\n2. Instructions:\n   * Contact Armed response for loitering at street boundary", "pri": "Medium"},
    ]
    
    for c in cams:
        img_data = doc.extract_image(c["xref"])
        img_path = os.path.join(out_dir, f"cam_{c['n']}.{img_data['ext']}")
        with open(img_path, "wb") as f:
            f.write(img_data["image"])
        c["day_image"] = img_path
        c["night_image"] = None
        c["adjustments"] = c["adj"]
        c["instructions"] = c["inst"]
        c["priority"] = c["pri"]
        c["status"] = "Processing"

    test_out = r"C:\Users\Stallion\Downloads\reports\146_Kloof_Roy_Silver_Camera_SOP_Test.xlsx"
    res = build_sop_workbook("146 Kloof Roy Silver", "146_Kloof_Roy_Silver", cams, test_out)
    print("Generated test workbook successfully:", res)
