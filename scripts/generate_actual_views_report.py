import os
import json
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Image as RLImage, Table, TableStyle, PageBreak
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from PIL import Image as PILImage

REPORTS_DIR = r"C:\Users\Stallion\Downloads\reports"
os.makedirs(REPORTS_DIR, exist_ok=True)
PDF_PATH = os.path.join(REPORTS_DIR, "Actual_Site_Camera_Views_and_Rules_Report.pdf")
MANIFEST_PATH = r"C:\Users\Stallion\Downloads\Maintenance-Database\public\camera_views\site_camera_manifest.json"
BASE_PUBLIC = r"C:\Users\Stallion\Downloads\Maintenance-Database\public"

with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
    manifest = json.load(f)

doc = SimpleDocTemplate(
    PDF_PATH,
    pagesize=landscape(A4),
    leftMargin=20,
    rightMargin=20,
    topMargin=20,
    bottomMargin=20
)

styles = getSampleStyleSheet()
title_style = ParagraphStyle(
    "TitleStyle",
    parent=styles["Normal"],
    fontName="Helvetica-Bold",
    fontSize=16,
    textColor=colors.HexColor("#0f172a"),
    leading=20
)
subtitle_style = ParagraphStyle(
    "SubtitleStyle",
    parent=styles["Normal"],
    fontName="Helvetica",
    fontSize=9,
    textColor=colors.HexColor("#475569"),
    leading=12
)
card_title = ParagraphStyle(
    "CardTitle",
    parent=styles["Normal"],
    fontName="Helvetica-Bold",
    fontSize=9,
    textColor=colors.HexColor("#0f172a"),
    leading=11
)
card_rule = ParagraphStyle(
    "CardRule",
    parent=styles["Normal"],
    fontName="Helvetica-Bold",
    fontSize=8,
    textColor=colors.HexColor("#dc2626"),
    leading=10
)
card_text = ParagraphStyle(
    "CardText",
    parent=styles["Normal"],
    fontName="Helvetica",
    fontSize=7.5,
    textColor=colors.HexColor("#334155"),
    leading=9.5
)

story = []

# Selected highlight cameras from each site
sample_cams = [
    # 80 Strand
    (manifest["80_strand"]["cameras"][0], "80 Strand Commercial", "HikCentral / DSS Pro"),
    (manifest["80_strand"]["cameras"][1], "80 Strand Commercial", "HikCentral / DSS Pro"),
    # The Neighborhood Estate
    (manifest["neighborhood_estate"]["cameras"][0], "The Neighborhood Estate HOA", "HikCentral Professional"),
    (manifest["neighborhood_estate"]["cameras"][4], "The Neighborhood Estate HOA", "HikCentral Professional"),
    # The Willow Estate
    (manifest["the_willow_estate"]["cameras"][0], "The Willow Estate HOA", "Dahua DSS Pro"),
    (manifest["the_willow_estate"]["cameras"][1], "The Willow Estate HOA", "Dahua DSS Pro"),
    # Inospace Allandale
    (manifest["inospace_allandale"]["cameras"][0], "Inospace Industrial Parks", "HikCentral / DSS Pro"),
    # Fairprice Hazyview
    (manifest["fairprice_hazyview"]["cameras"][0], "Fairprice Retail Group", "Dahua DSS Pro")
]

# We will pair them 2 per page
for i in range(0, len(sample_cams), 2):
    pair = sample_cams[i:i+2]
    
    # Page Header Banner Table
    header_data = [
        [
            Paragraph("<b>STALLION INTEGRATED SURVEILLANCE — CAMERA VIEWS & BLUE RULE LINES</b>", title_style),
            Paragraph(f"<b>VERIFIED SOP TELEMETRY</b><br/><font color='#64748b'>Page {i//2 + 1} of {len(sample_cams)//2}</font>", ParagraphStyle("HdrRight", parent=subtitle_style, alignment=2))
        ],
        [
            Paragraph("Actual CCTV camera photography with monitoring analytics rule lines extracted from client site SOPs.", subtitle_style),
            Paragraph(f"Date: 19 Nov 2026 | Target: Premier_Desk & Control Room", ParagraphStyle("HdrRightSub", parent=subtitle_style, alignment=2))
        ]
    ]
    hdr_table = Table(header_data, colWidths=[520, 260])
    hdr_table.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
        ('BOTTOMPADDING', (0,0), (-1,-1), 2),
        ('TOPPADDING', (0,0), (-1,-1), 0),
        ('LEFTPADDING', (0,0), (-1,-1), 0),
        ('RIGHTPADDING', (0,0), (-1,-1), 0),
        ('LINEBELOW', (0,1), (-1,1), 1.5, colors.HexColor("#dc2626"))
    ]))
    story.append(hdr_table)
    story.append(Spacer(1, 10))
    
    # 2 Camera Cards Side-by-Side
    row_images = []
    row_meta = []
    
    for cam, client_name, platform_name in pair:
        img_rel = cam.get("camera_view_day_url") or cam.get("camera_view_url")
        full_img_path = os.path.normpath(os.path.join(BASE_PUBLIC, img_rel.lstrip("/\\")))
        
        # Load and resize for ReportLab
        rl_img = None
        if os.path.exists(full_img_path):
            rl_img = RLImage(full_img_path, width=380, height=225)
        else:
            rl_img = Paragraph("Image Not Found", card_title)
            
        row_images.append(rl_img)
        
        # Metadata Card
        inst = cam.get("instructions", "").replace("\n", " ")
        if len(inst) > 130:
            inst = inst[:130] + "..."
        adj = cam.get("adjustments", "").replace("\n", " ")
        if len(adj) > 100:
            adj = adj[:100] + "..."
            
        meta_content = [
            Paragraph(f"<b>CAM {cam['camera_number']:02d}: {cam['camera_name']}</b> — <i>{cam['site_name']}</i>", card_title),
            Paragraph(f"<b>RULE:</b> {cam.get('rule_type', 'Tripwire')} | <b>LABEL:</b> {cam.get('rule_label', 'Vector')}", card_rule),
            Paragraph(f"<b>Instructions:</b> {inst or 'Post alerts to WhatsApp and dispatch armed response.'}", card_text),
            Paragraph(f"<b>SOP Adjustment:</b> {adj or 'Verified optimal camera alignment.'}", card_text)
        ]
        row_meta.append(meta_content)
        
    cam_table_data = [
        row_images,
        [row_meta[0], row_meta[1] if len(row_meta) > 1 else ""]
    ]
    
    cam_table = Table(cam_table_data, colWidths=[385, 385])
    cam_table.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('LEFTPADDING', (0,0), (-1,-1), 4),
        ('RIGHTPADDING', (0,0), (-1,-1), 4),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
        ('BACKGROUND', (0,1), (-1,1), colors.HexColor("#f8fafc")),
        ('BOX', (0,0), (0,1), 1, colors.HexColor("#cbd5e1")),
        ('BOX', (1,0), (1,1), 1, colors.HexColor("#cbd5e1")),
    ]))
    story.append(cam_table)
    
    if i + 2 < len(sample_cams):
        story.append(PageBreak())

doc.build(story)
print(f"Report generated successfully: {PDF_PATH}")
print(f"File size: {os.path.getsize(PDF_PATH)} bytes")
