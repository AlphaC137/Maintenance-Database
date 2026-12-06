import fitz
import re
import os

def parse_lytehouse_pdf(pdf_path):
    doc = fitz.open(pdf_path)
    site_name = ""
    
    # 1. Detect Site Name from Page 0
    first_page = doc[0]
    blocks = first_page.get_text("blocks")
    blocks.sort(key=lambda b: (b[1], b[0]))
    for b in blocks:
        txt = b[4].strip()
        if 20 < b[1] < 65 and len(txt) > 2 and "11/" not in txt and "http" not in txt and "about:" not in txt:
            site_name = txt
            break
            
    if not site_name:
        base = os.path.splitext(os.path.basename(pdf_path))[0]
        site_name = re.sub(r"-\d{4}-\d{2}-\d{2}.*", "", base).replace("_", " ").title()

    cameras = []
    
    for pno in range(len(doc)):
        page = doc[pno]
        p_blocks = page.get_text("blocks")
        img_list = page.get_images()
        
        # 1. Collect snapshot images on this page
        img_rects = []
        for img_info in img_list:
            xref = img_info[0]
            rects = page.get_image_rects(xref)
            if rects:
                r = rects[0]
                if r.width > 50 and r.height > 50:
                    img_rects.append({"xref": xref, "rect": r, "page": pno})
                    
        # Sort image rects in reading order: row by row (top-to-bottom, left-to-right)
        img_rects.sort(key=lambda item: (round(item["rect"].y0 / 60) * 60, item["rect"].x0))
        
        # 2. For each snapshot, find its camera name block directly below it
        used_blocks = set()
        for ir in img_rects:
            r = ir["rect"]
            best_block = None
            min_dist = 9999
            for idx, b in enumerate(p_blocks):
                bx0, by0, bx1, by1, btext = b[0], b[1], b[2], b[3], b[4].strip()
                if idx in used_blocks or not btext:
                    continue
                # Is it below the image?
                if (r.y1 - 15) <= by0 <= (r.y1 + 45):
                    # Horizontal overlap
                    if not (bx1 < r.x0 - 20 or bx0 > r.x1 + 20):
                        dist = abs(bx0 - r.x0) + abs(by0 - r.y1)
                        if dist < min_dist:
                            min_dist = dist
                            best_block = (idx, btext, fitz.Rect(bx0, by0, bx1, by1))
            
            cam_name = f"Camera {len(cameras) + 1}"
            if best_block:
                used_blocks.add(best_block[0])
                lines = [l.strip() for l in best_block[1].split("\n") if l.strip()]
                if lines:
                    cam_name = lines[0]
                    
            cameras.append({
                "n": len(cameras) + 1,
                "camera_name": cam_name,
                "status": "Processing",
                "xref": ir["xref"],
                "page": ir["page"],
                "rect": ir["rect"]
            })

    return site_name, cameras

site_name, cams = parse_lytehouse_pdf(r"C:\Users\Stallion\Downloads\146_kloof_roy_silver-2026-11-23T10-43-13-254Z.pdf")
print("Parsed Site Name:", site_name)
for c in cams:
    print(f"  Camera {c['n']}: {c['camera_name']} (xref={c['xref']})")
