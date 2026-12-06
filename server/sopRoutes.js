import express from 'express';
import multer from 'multer';
import { saveEntity } from './db.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

// Determine host service URL: in Docker use host.docker.internal, on Windows host use 127.0.0.1
const REPORT_SERVICE_HOST = process.env.REPORT_SERVICE_HOST || 
  (process.env.DOCKER_CONTAINER || process.platform !== 'win32' ? 'host.docker.internal' : '127.0.0.1');
const REPORT_SERVICE_PORT = process.env.REPORT_SERVICE_PORT || '5005';
const REPORT_SERVICE_URL = `http://${REPORT_SERVICE_HOST}:${REPORT_SERVICE_PORT}`;

console.log(`[SopRoutes] Configured SOP engine service URL: ${REPORT_SERVICE_URL}`);

async function logAuditAndActivity(action, entityType, entityName, description, userEmail) {
  const now = new Date().toISOString();
  try {
    await saveEntity('AuditLog', {
      action,
      entity_type: entityType,
      entity_name: entityName,
      description,
      user_email: userEmail || 'anonymous',
      created_date: now
    });
  } catch (e) { /* ignore */ }
  try {
    await saveEntity('ActivityLog', {
      action,
      entity_type: entityType,
      entity_name: entityName,
      description,
      method: 'POST',
      status_code: 200,
      user_email: userEmail || 'anonymous',
      created_date: now
    });
  } catch (e) { /* ignore */ }
}

// Health check
router.get('/health', async (req, res) => {
  try {
    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/sop/health`);
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `Upstream error: ${upstream.statusText}` });
    }
    const data = await upstream.json();
    res.json({ ...data, gateway: 'Express SopRouter' });
  } catch (err) {
    res.status(502).json({ error: `Failed to connect to SOP host service at ${REPORT_SERVICE_URL}: ${err.message}` });
  }
});

// Upload and Parse Day & Night Inputs (PDF or Image Batches)
router.post('/upload-and-parse', upload.fields([
  { name: 'dayFiles', maxCount: 200 },
  { name: 'nightFiles', maxCount: 200 }
]), async (req, res) => {
  try {
    if (!req.files || !req.files.dayFiles || req.files.dayFiles.length === 0) {
      return res.status(400).json({ error: 'No Day input files uploaded. Please upload a Day PDF or daytime camera images.' });
    }

    const formData = new FormData();
    for (const file of req.files.dayFiles) {
      const blob = new Blob([file.buffer], { type: file.mimetype });
      formData.append('dayFiles', blob, file.originalname);
    }

    if (req.files.nightFiles) {
      for (const file of req.files.nightFiles) {
        const blob = new Blob([file.buffer], { type: file.mimetype });
        formData.append('nightFiles', blob, file.originalname);
      }
    }

    if (req.body.siteNameOverride) {
      formData.append('siteNameOverride', req.body.siteNameOverride);
    }

    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/sop/upload-and-parse`, {
      method: 'POST',
      body: formData
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return res.status(upstream.status).json({ error: `Parsing failed: ${errText}` });
    }

    const data = await upstream.json();
    res.json(data);
  } catch (err) {
    console.error('[SopRoutes] Upload error:', err);
    res.status(500).json({ error: err.message || 'Error processing uploaded files' });
  }
});

// Generate Excel SOP Workbook
router.post('/generate', async (req, res) => {
  try {
    const { sessionId, siteName, sheetName, title, footerNote, cameras } = req.body;
    if (!cameras || cameras.length === 0) {
      return res.status(400).json({ error: 'No camera data provided in request body.' });
    }

    const userEmail = req.headers['x-user-email'] || req.body?.userEmail || 'operator';

    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/sop/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, siteName, sheetName, title, footerNote, cameras })
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return res.status(upstream.status).json({ error: `Generation failed: ${errText}` });
    }

    const result = await upstream.json();

    // Log platform audit
    await logAuditAndActivity(
      'SOP_WORKBOOK_GENERATED',
      'SOP',
      siteName || result.filename,
      `Generated Camera Review SOP Workbook for ${siteName} (${result.cameraCount} cameras)`,
      userEmail
    );

    res.json(result);
  } catch (err) {
    console.error('[SopRoutes] Generate error:', err);
    res.status(500).json({ error: err.message || 'Failed to generate SOP workbook' });
  }
});

// SOP history
router.get('/history', async (req, res) => {
  try {
    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/sop/history`);
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: 'Failed to fetch history' });
    }
    const data = await upstream.json();
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// Download Excel SOP
router.get('/download/:filename', async (req, res) => {
  try {
    const { filename } = req.params;
    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/sop/download/${encodeURIComponent(filename)}`);
    if (!upstream.ok) {
      return res.status(upstream.status).send('SOP file not found');
    }

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    const buffer = await upstream.arrayBuffer();
    res.send(Buffer.from(buffer));
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Get uploaded camera thumbnail
router.get('/uploads/:sessionId/:filename', async (req, res) => {
  try {
    const { sessionId, filename } = req.params;
    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/sop/uploads/${encodeURIComponent(sessionId)}/${encodeURIComponent(filename)}`);
    if (!upstream.ok) {
      return res.status(upstream.status).send('Upload file not found');
    }

    res.setHeader('Content-Type', filename.endsWith('.png') ? 'image/png' : 'image/jpeg');
    const buffer = await upstream.arrayBuffer();
    res.send(Buffer.from(buffer));
  } catch (err) {
    res.status(500).send(err.message);
  }
});

export default router;
