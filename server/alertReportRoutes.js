import express from 'express';
import multer from 'multer';
import { saveEntity } from './db.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

// Determine host service URL: in Docker use host.docker.internal, on Windows host use 127.0.0.1
const REPORT_SERVICE_HOST = process.env.REPORT_SERVICE_HOST || 
  (process.env.DOCKER_CONTAINER || process.platform !== 'win32' ? 'host.docker.internal' : '127.0.0.1');
const REPORT_SERVICE_PORT = process.env.REPORT_SERVICE_PORT || '5005';
const REPORT_SERVICE_URL = `http://${REPORT_SERVICE_HOST}:${REPORT_SERVICE_PORT}`;

console.log(`[AlertReportRoutes] Configured report engine service URL: ${REPORT_SERVICE_URL}`);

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
    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/alert-reports/health`);
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `Upstream error: ${upstream.statusText}` });
    }
    const data = await upstream.json();
    res.json({ ...data, gateway: 'Express AlertReportRouter' });
  } catch (err) {
    res.status(502).json({ error: `Failed to connect to report host service at ${REPORT_SERVICE_URL}: ${err.message}` });
  }
});

// Upload and auto-analyze chart images and Excel workbook
router.post('/upload-and-analyze', upload.array('files'), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No files uploaded. Please upload the 4 chart images and 1 camera spreadsheet.' });
    }

    const formData = new FormData();
    for (const file of req.files) {
      const blob = new Blob([file.buffer], { type: file.mimetype });
      formData.append('files', blob, file.originalname);
    }

    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/alert-reports/upload-and-analyze`, {
      method: 'POST',
      body: formData
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return res.status(upstream.status).json({ error: `Analysis failed: ${errText}` });
    }

    const data = await upstream.json();
    res.json(data);
  } catch (err) {
    console.error('[AlertReportRoutes] Upload error:', err);
    res.status(500).json({ error: err.message || 'Error processing uploaded files' });
  }
});

// Generate Report PDF
router.post('/generate', async (req, res) => {
  try {
    const { sessionId, siteName, config } = req.body;
    if (!config) {
      return res.status(400).json({ error: 'Missing report config in request body.' });
    }

    const userEmail = req.headers['x-user-email'] || req.body?.userEmail || 'operator';

    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/alert-reports/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, siteName, config })
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return res.status(upstream.status).json({ error: `Generation failed: ${errText}` });
    }

    const result = await upstream.json();

    // Log platform audit
    await logAuditAndActivity(
      'ALERT_REPORT_GENERATED',
      'Report',
      siteName || result.reportId,
      `Generated branded client Alert Activity Report for ${siteName || 'Client'} (${result.pageCount} pages, ${result.totalAlerts} alerts)`,
      userEmail
    );

    res.json(result);
  } catch (err) {
    console.error('[AlertReportRoutes] Generate error:', err);
    res.status(500).json({ error: err.message || 'Failed to generate report' });
  }
});

// Report history
router.get('/history', async (req, res) => {
  try {
    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/alert-reports/history`);
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: 'Failed to fetch history' });
    }
    const data = await upstream.json();
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// Download PDF
router.get('/download/:filename', async (req, res) => {
  try {
    const { filename } = req.params;
    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/alert-reports/download/${encodeURIComponent(filename)}`);
    if (!upstream.ok) {
      return res.status(upstream.status).send('Report not found');
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    const buffer = await upstream.arrayBuffer();
    res.send(Buffer.from(buffer));
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Get page preview image
router.get('/previews/:reportId/:pageFile', async (req, res) => {
  try {
    const { reportId, pageFile } = req.params;
    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/alert-reports/previews/${encodeURIComponent(reportId)}/${encodeURIComponent(pageFile)}`);
    if (!upstream.ok) {
      return res.status(upstream.status).send('Preview not found');
    }

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    const buffer = await upstream.arrayBuffer();
    res.send(Buffer.from(buffer));
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Get uploaded image thumbnail
router.get('/uploads/:sessionId/:filename', async (req, res) => {
  try {
    const { sessionId, filename } = req.params;
    const upstream = await fetch(`${REPORT_SERVICE_URL}/api/alert-reports/uploads/${encodeURIComponent(sessionId)}/${encodeURIComponent(filename)}`);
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
