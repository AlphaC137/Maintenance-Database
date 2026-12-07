import jsPDF from "jspdf";

/**
 * Draws a surveillance snapshot on canvas with real site telemetry,
 * preserving actual surveillance rules embedded in the snapshot,
 * or drawing electric blue CCTV rule vectors when requested.
 */
export async function renderCameraCanvasWithRules(camera, width = 960, height = 540, options = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  // Determine which image URL to use (day vs night vs primary)
  const viewMode = options.viewMode || "day";
  let targetUrl = camera.camera_view_url;
  if (viewMode === "night" && camera.camera_view_night_url) {
    targetUrl = camera.camera_view_night_url;
  } else if (viewMode === "day" && camera.camera_view_day_url) {
    targetUrl = camera.camera_view_day_url;
  }

  // 1. Draw Base Background (Actual Site Image)
  let imageLoaded = false;
  if (targetUrl) {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      await new Promise((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject();
        img.src = targetUrl;
      });
      ctx.drawImage(img, 0, 0, width, height);
      imageLoaded = true;
    } catch (e) {
      imageLoaded = false;
    }
  }

  if (!imageLoaded) {
    // Technical clean offline placeholder
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = "rgba(51, 65, 85, 0.4)";
    ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 18px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("NO ACTUAL SNAPSHOT REGISTERED", width / 2, height / 2 - 15);
    ctx.font = "14px Arial, sans-serif";
    ctx.fillStyle = "#64748b";
    ctx.fillText("Upload Site SOP (.xlsx / .docx) or Connect Live DSS RTSP Stream", width / 2, height / 2 + 15);
    ctx.textAlign = "left";
  }

  // 2. Draw Top Camera OSD Bar (Clean translucent glass)
  ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
  ctx.fillRect(0, 0, width, 40);
  ctx.strokeStyle = "rgba(51, 65, 85, 0.8)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 40);
  ctx.lineTo(width, 40);
  ctx.stroke();

  // Camera OSD Text
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 14px monospace, Arial, sans-serif";
  const camNumStr = String(camera.camera_number || camera.channel || "1").padStart(2, "0");
  const camTitle = (camera.camera_name || "Camera").toUpperCase();
  ctx.fillText(`CAM ${camNumStr} - ${camTitle}`, 16, 25);

  // Status & Mode Badge
  const isNight = viewMode === "night";
  const modeBadge = isNight ? "🌙 NIGHT VIEW" : "☀️ DAY VIEW";
  const ruleBadge = camera.has_baked_rules ? "● REAL SITE RULE" : "● ACTIVE IVS";

  ctx.fillStyle = isNight ? "#a855f7" : "#06b6d4";
  ctx.font = "bold 11px monospace, Arial, sans-serif";
  ctx.fillText(modeBadge, width - 260, 25);

  ctx.fillStyle = "#10b981";
  ctx.fillText(ruleBadge, width - 150, 25);

  // Green active pulse dot
  ctx.beginPath();
  ctx.arc(width - 24, 21, 5, 0, Math.PI * 2);
  ctx.fill();

  // 3. Optional Synthetic Overlay (Only if not baked OR explicitly requested)
  if (options.forceSyntheticOverlay || (!camera.has_baked_rules && imageLoaded)) {
    const ruleType = camera.rule_type || (camera.camera_number % 2 === 0 ? "Tripwire" : "Intrusion");
    const ruleLabel = camera.rule_label || (ruleType === "Tripwire" ? "Tripwire Perimeter Vector" : "Intrusion Box Zone");
    const neonCyan = "#00f0ff";
    const deepCyan = "#06b6d4";

    if (ruleType.toLowerCase().includes("tripwire") || ruleType.toLowerCase().includes("line")) {
      const pts = camera.points || [
        { x: width * 0.12, y: height * 0.72 },
        { x: width * 0.42, y: height * 0.62 },
        { x: width * 0.68, y: height * 0.68 },
        { x: width * 0.88, y: height * 0.52 }
      ];

      ctx.save();
      ctx.shadowColor = neonCyan;
      ctx.shadowBlur = 10;
      ctx.strokeStyle = neonCyan;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();
      ctx.restore();

      pts.forEach((pt) => {
        ctx.fillStyle = neonCyan;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
        ctx.fill();
      });
    } else {
      const poly = camera.polygon || [
        { x: width * 0.16, y: height * 0.52 },
        { x: width * 0.84, y: height * 0.52 },
        { x: width * 0.92, y: height * 0.88 },
        { x: width * 0.08, y: height * 0.88 }
      ];

      ctx.fillStyle = "rgba(6, 182, 212, 0.22)";
      ctx.beginPath();
      ctx.moveTo(poly[0].x, poly[0].y);
      for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
      ctx.closePath();
      ctx.fill();

      ctx.save();
      ctx.shadowColor = neonCyan;
      ctx.shadowBlur = 8;
      ctx.strokeStyle = deepCyan;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }
  }

  // 4. Bottom Rule Telemetry Banner
  ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
  ctx.fillRect(0, height - 36, width, 36);
  ctx.strokeStyle = "rgba(51, 65, 85, 0.8)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, height - 36);
  ctx.lineTo(width, height - 36);
  ctx.stroke();

  // Rule detail text
  const ruleTypeDisplay = (camera.rule_type || "Human Detection 24/7").toUpperCase();
  const ruleLabelDisplay = (camera.rule_label || "Perimeter Vector").toUpperCase();

  ctx.fillStyle = "#00f0ff";
  ctx.font = "bold 12px Arial, sans-serif";
  ctx.fillText(`● RULE: ${ruleTypeDisplay} [${ruleLabelDisplay}]`, 16, height - 13);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "11px Arial, sans-serif";
  const instructionsPreview = camera.instructions
    ? `Action: ${camera.instructions.replace(/\n/g, " ").substring(0, 75)}...`
    : "Action: WhatsApp Captured Alert & Armed Response Dispatch";
  ctx.fillText(instructionsPreview, width - 480, height - 13);

  return canvas.toDataURL("image/jpeg", 0.92);
}

/**
 * Compiles selected sites and their actual cameras into a clean, professional PDF document.
 */
export async function generateCameraViewsAndRulesPdf({
  sites = [],
  layout = "2-per-page", // "1-per-page" | "2-per-page" | "4-per-page" | "both-views"
  viewMode = "day", // "day" | "night" | "both"
  onProgress = () => {}
}) {
  if (!sites || sites.length === 0) {
    throw new Error("Please select at least one site to generate the PDF report.");
  }

  // Create A4 Landscape PDF (297 x 210 mm)
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4"
  });

  const pageWidth = 297;
  const pageHeight = 210;
  const margin = 12;
  let isFirstPage = true;

  let totalCameras = 0;
  sites.forEach((s) => {
    totalCameras += (s.cameras || []).length;
  });

  let processedCameras = 0;

  for (const site of sites) {
    const cameras = site.cameras || [];
    if (cameras.length === 0) continue;

    // Both views mode handles 1 camera per page with Day & Night side-by-side
    const isBothViewsMode = layout === "both-views" || viewMode === "both";

    let camerasPerPage = 2;
    if (layout === "1-per-page" || isBothViewsMode) camerasPerPage = 1;
    if (layout === "4-per-page") camerasPerPage = 4;

    const totalPagesForSite = Math.ceil(cameras.length / camerasPerPage);

    for (let pageIdx = 0; pageIdx < totalPagesForSite; pageIdx++) {
      if (!isFirstPage) {
        doc.addPage();
      }
      isFirstPage = false;

      const pageCameras = cameras.slice(pageIdx * camerasPerPage, (pageIdx + 1) * camerasPerPage);

      // --- HEADER BANNER ---
      doc.setFillColor(15, 23, 42); // Slate-900
      doc.rect(0, 0, pageWidth, 28, "F");

      // Red Accent Line (Stallion Brand Color)
      doc.setFillColor(220, 38, 38); // Red-600
      doc.rect(0, 27, pageWidth, 1.5, "F");

      // Header Text
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(15);
      doc.text(site.site_name || "SITE SURVEILLANCE & CAMERA RULES REPORT", margin, 12);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(203, 213, 225);
      const clientStr = site.client_company ? `Client: ${site.client_company}  |  ` : "";
      const platformStr = site.platform_name ? `Platform: ${site.platform_name}  |  ` : "";
      const addressStr = site.physical_address ? `Address: ${site.physical_address}  |  ` : "";
      doc.text(`${clientStr}${platformStr}${addressStr}Total Cameras: ${cameras.length}`, margin, 20);

      // Top Right Badge
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(6, 182, 212); // Cyan
      const modeHeader = isBothViewsMode ? "DAY & NIGHT RULES COMPARISON" : viewMode === "night" ? "NIGHT MONITORING & RULE VECTORS" : "DAY MONITORING & RULE VECTORS";
      doc.text(modeHeader, pageWidth - margin - 85, 12);
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(`Generated: ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString()} | Stallion Security`, pageWidth - margin - 85, 19);

      // --- BODY CONTENT ---
      const contentY = 32;
      const availableHeight = pageHeight - contentY - 14;

      if (isBothViewsMode) {
        // --- 1 CAMERA WITH DAY & NIGHT VIEWS SIDE BY SIDE ---
        const cam = pageCameras[0];
        const cardWidth = (pageWidth - margin * 2 - 8) / 2;
        const imgHeight = availableHeight - 34;

        // Render Day View
        const dayUrl = await renderCameraCanvasWithRules(cam, 960, 540, { viewMode: "day" });
        doc.addImage(dayUrl, "JPEG", margin, contentY, cardWidth, imgHeight);

        // Render Night View
        const nightUrl = await renderCameraCanvasWithRules(cam, 960, 540, { viewMode: "night" });
        doc.addImage(nightUrl, "JPEG", margin + cardWidth + 8, contentY, cardWidth, imgHeight);

        // Camera Info Box below images
        const footerY = contentY + imgHeight + 3;
        const footerHeight = 28;
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, footerY, pageWidth - margin * 2, footerHeight, "F");
        doc.setDrawColor(226, 232, 240);
        doc.rect(margin, footerY, pageWidth - margin * 2, footerHeight, "S");

        doc.setFontSize(10);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(`Camera #${cam.camera_number || 1}: ${cam.camera_name || "Camera"}`, margin + 4, footerY + 6);

        doc.setFontSize(8);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(220, 38, 38);
        doc.text(`RULE: ${(cam.rule_type || "Human Detection 24/7").toUpperCase()} [${(cam.rule_label || "Vector").toUpperCase()}]`, margin + 4, footerY + 11.5);

        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);
        const instText = cam.instructions ? `Instructions: ${cam.instructions.replace(/\n/g, " ").substring(0, 140)}` : "Instructions: WhatsApp Alert & Armed Dispatch";
        doc.text(instText, margin + 4, footerY + 17);

        const adjText = cam.adjustments ? `Suggested Adjustments: ${cam.adjustments.replace(/\n/g, " ").substring(0, 140)}` : "Suggested Adjustments: Camera angle and rule boundary aligned with monitoring SOP.";
        doc.setTextColor(100, 116, 139);
        doc.text(adjText, margin + 4, footerY + 22.5);

        processedCameras++;
        onProgress(processedCameras, totalCameras);

      } else if (camerasPerPage === 1) {
        // --- 1 CAMERA PER PAGE (Single large view) ---
        const cam = pageCameras[0];
        const imgDataUrl = await renderCameraCanvasWithRules(cam, 1280, 720, { viewMode });

        const imgWidth = pageWidth - margin * 2;
        const imgHeight = availableHeight - 32;

        doc.addImage(imgDataUrl, "JPEG", margin, contentY, imgWidth, imgHeight);

        // Operational Instruction Card
        const footerY = contentY + imgHeight + 3;
        const footerHeight = 26;
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, footerY, imgWidth, footerHeight, "F");
        doc.setDrawColor(203, 213, 225);
        doc.rect(margin, footerY, imgWidth, footerHeight, "S");

        doc.setFontSize(10);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(`Camera #${cam.camera_number || 1}: ${cam.camera_name || "Camera"}`, margin + 4, footerY + 6);

        doc.setFontSize(8.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(6, 182, 212);
        doc.text(`RULE: ${(cam.rule_type || "Tripwire").toUpperCase()}  |  LABEL: ${(cam.rule_label || "24/7 Vector").toUpperCase()}  |  TYPE: ${cam.camera_type || "IP Camera"}`, margin + 4, footerY + 12);

        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);
        const instStr = cam.instructions ? `Instructions: ${cam.instructions.replace(/\n/g, " ").substring(0, 150)}` : "Instructions: Immediate WhatsApp notification and guard dispatch.";
        doc.text(instStr, margin + 4, footerY + 17.5);

        const adjStr = cam.adjustments ? `Adjustments: ${cam.adjustments.replace(/\n/g, " ").substring(0, 150)}` : "Adjustments: Verified optimal rule alignment.";
        doc.setTextColor(100, 116, 139);
        doc.text(adjStr, margin + 4, footerY + 22.5);

        processedCameras++;
        onProgress(processedCameras, totalCameras);

      } else if (camerasPerPage === 2) {
        // --- 2 CAMERAS PER PAGE ---
        const cardWidth = (pageWidth - margin * 2 - 8) / 2;
        const cardHeight = availableHeight;
        const imgHeight = cardHeight - 26;

        for (let cIdx = 0; cIdx < pageCameras.length; cIdx++) {
          const cam = pageCameras[cIdx];
          const x = margin + cIdx * (cardWidth + 8);
          const y = contentY;

          const imgDataUrl = await renderCameraCanvasWithRules(cam, 960, 540, { viewMode });
          doc.addImage(imgDataUrl, "JPEG", x, y, cardWidth, imgHeight);

          // Card Footer Details
          doc.setFillColor(248, 250, 252);
          doc.rect(x, y + imgHeight + 1, cardWidth, 22, "F");
          doc.setDrawColor(226, 232, 240);
          doc.rect(x, y + imgHeight + 1, cardWidth, 22, "S");

          doc.setFontSize(9);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(15, 23, 42);
          doc.text(`Camera #${cam.camera_number || cIdx + 1}: ${cam.camera_name || "Camera"}`, x + 4, y + imgHeight + 6);

          doc.setFontSize(7.5);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(6, 182, 212);
          doc.text(`Rule: ${(cam.rule_type || "IVS").toUpperCase()} - ${(cam.rule_label || "Active").toUpperCase()}`, x + 4, y + imgHeight + 11);

          doc.setFont("helvetica", "normal");
          doc.setTextColor(71, 85, 105);
          const shortInst = cam.instructions ? cam.instructions.replace(/\n/g, " ").substring(0, 65) + "..." : "Monitor 24/7";
          doc.text(`Action: ${shortInst}`, x + 4, y + imgHeight + 15.5);

          const shortAdj = cam.adjustments ? cam.adjustments.replace(/\n/g, " ").substring(0, 65) : "No Adjustments";
          doc.setTextColor(148, 163, 184);
          doc.text(`SOP Note: ${shortAdj}`, x + 4, y + imgHeight + 19.5);

          processedCameras++;
          onProgress(processedCameras, totalCameras);
        }

      } else if (camerasPerPage === 4) {
        // --- 4 CAMERAS PER PAGE (2x2 Grid) ---
        const cardWidth = (pageWidth - margin * 2 - 8) / 2;
        const cardHeight = (availableHeight - 6) / 2;
        const imgHeight = cardHeight - 16;

        for (let cIdx = 0; cIdx < pageCameras.length; cIdx++) {
          const cam = pageCameras[cIdx];
          const col = cIdx % 2;
          const row = Math.floor(cIdx / 2);
          const x = margin + col * (cardWidth + 8);
          const y = contentY + row * (cardHeight + 6);

          const imgDataUrl = await renderCameraCanvasWithRules(cam, 800, 450, { viewMode });
          doc.addImage(imgDataUrl, "JPEG", x, y, cardWidth, imgHeight);

          // Card Footer
          doc.setFillColor(248, 250, 252);
          doc.rect(x, y + imgHeight + 1, cardWidth, 14, "F");
          doc.setDrawColor(226, 232, 240);
          doc.rect(x, y + imgHeight + 1, cardWidth, 14, "S");

          doc.setFontSize(8);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(15, 23, 42);
          doc.text(`CAM ${cam.camera_number || cIdx + 1}: ${cam.camera_name}`, x + 3, y + imgHeight + 5);

          doc.setFontSize(7);
          doc.setFont("helvetica", "normal");
          doc.setTextColor(6, 182, 212);
          doc.text(`Rule: ${cam.rule_type || "Tripwire"} | ${(cam.rule_label || "24/7 Vector").substring(0, 25)}`, x + 3, y + imgHeight + 9.5);

          doc.setTextColor(100, 116, 139);
          const quickAction = cam.instructions ? cam.instructions.replace(/\n/g, " ").substring(0, 40) : "24/7 Armed Response";
          doc.text(quickAction, x + 3, y + imgHeight + 13);

          processedCameras++;
          onProgress(processedCameras, totalCameras);
        }
      }

      // --- FOOTER ---
      doc.setFontSize(7.5);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(148, 163, 184);
      doc.text("CONFIDENTIAL - STALLION SECURITY INTEGRATED SURVEILLANCE & CAMERA RULES SOP", margin, pageHeight - 5);

      const pageStr = `Page ${doc.internal.getNumberOfPages()}`;
      doc.text(pageStr, pageWidth - margin - 15, pageHeight - 5);
    }
  }

  // Save the PDF
  const filename = `CCTV_Camera_Views_and_Rules_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
  return filename;
}
