import express from 'express';
import { execFile } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { saveEntity, getEntities, filterEntities } from './db.js';

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE_SCRIPT = path.join(__dirname, 'dss_bridge.py');
const PYTHON_BIN = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');

// In-memory fleet cache (60-second TTL)
let _fleetCache = null;
let _fleetCacheTs = 0;
const FLEET_CACHE_TTL_MS = 60_000;

async function logAuditAndActivity(action, entityType, entityName, description, userEmail) {
  const now = new Date().toISOString();
  try {
    await saveEntity('AuditLog', {
      action,
      entity_type: entityType,
      entity_name: entityName,
      description,
      user_email: userEmail,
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
      user_email: userEmail,
      created_date: now
    });
  } catch (e) { /* ignore */ }
}

function runBridge(args) {
  return new Promise((resolve, reject) => {
    execFile(PYTHON_BIN, [BRIDGE_SCRIPT, ...args], { maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        try {
          const parsed = JSON.parse(stdout);
          return reject(new Error(parsed.error || stderr || error.message));
        } catch {
          return reject(new Error(stderr || error.message));
        }
      }
      try {
        const data = JSON.parse(stdout);
        if (data.error) {
          return reject(new Error(data.error));
        }
        resolve(data);
      } catch (e) {
        reject(new Error(`Failed to parse bridge output: ${stdout.slice(0, 200)}`));
      }
    });
  });
}

// 1. Get DSS Health
router.get('/health', async (req, res) => {
  try {
    const health = await runBridge(['health']);
    res.json(health);
  } catch (err) {
    res.status(502).json({ error: err.message, status: 'disconnected' });
  }
});

// 2. Get All DSS Sites with Arm Status & KPIs
router.get('/sites', async (req, res) => {
  try {
    const force = req.query.refresh === 'true';
    const args = ['get-sites'];
    if (force) args.push('--force');
    const result = await runBridge(args);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Arm Single Site
router.post('/sites/:deviceCode/arm', async (req, res) => {
  const { deviceCode } = req.params;
  const userEmail = req.headers['x-user-email'] || req.body.userEmail || 'operator@stallion.co.za';
  try {
    const result = await runBridge(['arm-site', deviceCode]);
    await logAuditAndActivity(
      'DSS_SITE_ARMED',
      'DSS_Site',
      result.siteName || deviceCode,
      `Site armed (24/7): Updated plans [${(result.updatedPlans || []).join(', ')}] to All-Period Template (ID 1).`,
      userEmail
    );
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Disarm Single Site
router.post('/sites/:deviceCode/disarm', async (req, res) => {
  const { deviceCode } = req.params;
  const userEmail = req.headers['x-user-email'] || req.body.userEmail || 'operator@stallion.co.za';
  try {
    const result = await runBridge(['disarm-site', deviceCode]);
    await logAuditAndActivity(
      'DSS_SITE_DISARMED',
      'DSS_Site',
      result.siteName || deviceCode,
      `Site disarmed (After-Hours): Updated plans [${(result.updatedPlans || []).join(', ')}] to After Hours & WeekEn Template (ID 4).`,
      userEmail
    );
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Batch Arm Sites
router.post('/sites/batch-arm', async (req, res) => {
  const { deviceCodes = [] } = req.body;
  const userEmail = req.headers['x-user-email'] || req.body.userEmail || 'operator@stallion.co.za';

  if (!Array.isArray(deviceCodes) || deviceCodes.length === 0) {
    return res.status(400).json({ error: 'deviceCodes must be a non-empty array' });
  }

  const results = [];
  const errors = [];

  for (const dcode of deviceCodes) {
    try {
      const resSite = await runBridge(['arm-site', dcode]);
      results.push(resSite);
    } catch (err) {
      errors.push({ deviceCode: dcode, error: err.message });
    }
  }

  await logAuditAndActivity(
    'DSS_BATCH_ARM',
    'DSS_Site',
    `${results.length} Sites`,
    `Batch armed ${results.length} sites. Failures: ${errors.length}.`,
    userEmail
  );

  res.json({ success: errors.length === 0, count: results.length, results, errors });
});

// 6. Batch Disarm Sites
router.post('/sites/batch-disarm', async (req, res) => {
  const { deviceCodes = [] } = req.body;
  const userEmail = req.headers['x-user-email'] || req.body.userEmail || 'operator@stallion.co.za';

  if (!Array.isArray(deviceCodes) || deviceCodes.length === 0) {
    return res.status(400).json({ error: 'deviceCodes must be a non-empty array' });
  }

  const results = [];
  const errors = [];

  for (const dcode of deviceCodes) {
    try {
      const resSite = await runBridge(['disarm-site', dcode]);
      results.push(resSite);
    } catch (err) {
      errors.push({ deviceCode: dcode, error: err.message });
    }
  }

  await logAuditAndActivity(
    'DSS_BATCH_DISARM',
    'DSS_Site',
    `${results.length} Sites`,
    `Batch disarmed ${results.length} sites. Failures: ${errors.length}.`,
    userEmail
  );

  res.json({ success: errors.length === 0, count: results.length, results, errors });
});

// 7. Arm Single Plan
router.post('/plans/:planId/arm', async (req, res) => {
  const { planId } = req.params;
  try {
    const result = await runBridge(['arm-plan', planId]);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 8. Disarm Single Plan
router.post('/plans/:planId/disarm', async (req, res) => {
  const { planId } = req.params;
  try {
    const result = await runBridge(['disarm-plan', planId]);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 9. Fleet Discovery — GET /api/dss/fleet
//    Returns full NVR/device inventory with cameras. Cached 60 seconds.
// ─────────────────────────────────────────────────────────────────────────────

router.get('/fleet', async (req, res) => {
  try {
    const now = Date.now();
    if (_fleetCache && (now - _fleetCacheTs) < FLEET_CACHE_TTL_MS) {
      return res.json({ ..._fleetCache, cached: true });
    }
    const result = await runBridge(['fleet-sync']);
    _fleetCache = result;
    _fleetCacheTs = now;
    res.json({ ...result, cached: false });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 10. Fleet Sync-to-DB — POST /api/dss/fleet/sync-to-db
//     Upserts each device into DSSDevice entity.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/fleet/sync-to-db', async (req, res) => {
  const userEmail = req.headers['x-user-email'] || req.body?.userEmail || 'operator@stallion.co.za';
  try {
    // Fetch fresh fleet data from bridge
    const fleetData = await runBridge(['fleet-sync']);
    const { devices = [] } = fleetData;

    const saved = [];
    const errors = [];

    for (const dev of devices) {
      try {
        // Use deviceCode as the stable entity ID to allow upsert via saveEntity ON CONFLICT
        const record = {
          id: `dssdevice_${dev.deviceCode}`,
          deviceCode: dev.deviceCode,
          name: dev.name,
          ip: dev.ip,
          serialNumber: dev.sn || null,
          model: dev.model || null,
          status: dev.status,
          channelCount: dev.channelCount,
          lastSyncedAt: new Date().toISOString(),
          cameras: dev.cameras || []
        };
        const saved_rec = await saveEntity('DSSDevice', record);
        saved.push(saved_rec.id);
      } catch (devErr) {
        errors.push({ deviceCode: dev.deviceCode, error: devErr.message });
      }
    }

    // Audit & Activity log
    await logAuditAndActivity(
      'DSS_FLEET_SYNC',
      'DSSDevice',
      `${saved.length} Devices`,
      `Fleet sync: ${saved.length} devices upserted, ${errors.length} errors.`,
      userEmail
    );

    // Bust fleet cache so next GET is fresh
    _fleetCache = null;
    _fleetCacheTs = 0;

    res.json({
      success: errors.length === 0,
      synced: saved.length,
      errors,
      totalDevices: fleetData.totalDevices
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 11. Fleet Health Sentinel — GET /api/dss/health-check
// ─────────────────────────────────────────────────────────────────────────────
router.get('/health-check', async (req, res) => {
  try {
    const result = await runBridge(['health-check']);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 12. Create Maintenance Ticket — POST /api/dss/health-check/create-ticket
// ─────────────────────────────────────────────────────────────────────────────
router.post('/health-check/create-ticket', async (req, res) => {
  const { deviceCode, deviceName, deviceIp, reason, site_name } = req.body;
  const userEmail = req.headers['x-user-email'] || req.body?.userEmail || 'operator@stallion.co.za';

  if (!deviceCode || !deviceName) {
    return res.status(400).json({ error: 'deviceCode and deviceName are required' });
  }

  try {
    const now = new Date().toISOString();
    const ticket = await saveEntity('MaintenanceTicket', {
      title: `[DSS AUTO] Device Offline: ${deviceName}`,
      description: reason || `Device ${deviceName} (${deviceIp || 'unknown IP'}) was detected offline by Fleet Health Sentinel.`,
      priority: 'high',
      status: 'open',
      site_name: site_name || deviceName,
      device_code: deviceCode,
      device_ip: deviceIp || null,
      source: 'DSS_AUTO',
      created_date: now,
      assigned_to: 'unassigned'
    });

    // Audit & Activity log
    await logAuditAndActivity(
      'DSS_TICKET_CREATED',
      'MaintenanceTicket',
      ticket.title,
      `Auto-ticket raised for offline device ${deviceCode} (${deviceIp}).`,
      userEmail
    );

    res.status(201).json(ticket);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 13. Online Operators Presence — GET /api/dss/online-users
// ─────────────────────────────────────────────────────────────────────────────
router.get('/online-users', async (req, res) => {
  try {
    const result = await runBridge(['online-users']);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 14. On-Demand Live Camera Frame Grabber — POST /api/dss/live-grab
// ─────────────────────────────────────────────────────────────────────────────
router.post('/live-grab', async (req, res) => {
  const { channelCode, streamType = 1 } = req.body;
  if (!channelCode) {
    return res.status(400).json({ error: 'channelCode is required' });
  }

  const scriptPath = path.join(__dirname, 'dss_live_grabber.py');
  execFile(PYTHON_BIN, [scriptPath, String(channelCode), String(streamType)], { timeout: 25000 }, (error, stdout, stderr) => {
    if (error && !stdout) {
      return res.status(500).json({ error: stderr || error.message });
    }
    try {
      const data = JSON.parse(stdout);
      res.json(data);
    } catch (e) {
      res.status(500).json({ error: stdout || stderr || 'Failed to parse grabber output' });
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 15. Batch On-Demand Live Camera Frame Grabber — POST /api/dss/batch-live-grabs
// ─────────────────────────────────────────────────────────────────────────────
router.post('/batch-live-grabs', async (req, res) => {
  const { channelCodes = [], streamType = 1 } = req.body;
  if (!Array.isArray(channelCodes) || channelCodes.length === 0) {
    return res.status(400).json({ error: 'channelCodes array is required' });
  }

  const scriptPath = path.join(__dirname, 'dss_live_grabber.py');
  const results = [];
  const targets = channelCodes.slice(0, 12);

  for (const ch of targets) {
    try {
      const data = await new Promise((resolve) => {
        execFile(PYTHON_BIN, [scriptPath, String(ch), String(streamType)], { timeout: 15000 }, (err, stdout) => {
          if (err && !stdout) return resolve({ success: false, channelCode: ch, error: err.message });
          try {
            resolve(JSON.parse(stdout));
          } catch {
            resolve({ success: false, channelCode: ch, error: 'Parse error' });
          }
        });
      });
      results.push(data);
    } catch (e) {
      results.push({ success: false, channelCode: ch, error: e.message });
    }
  }

  res.json({ count: results.length, results });
});

// ─────────────────────────────────────────────────────────────────────────────
// 16. Serve Live Grabs from Container / Filesystem — GET /api/dss/live-image/:filename
// ─────────────────────────────────────────────────────────────────────────────
router.get('/live-image/:filename', (req, res) => {
  const filename = path.basename(req.params.filename);
  const possiblePaths = [
    path.join(__dirname, '..', 'public', 'camera_views', 'live', filename),
    path.join(__dirname, 'data', 'live', filename),
    path.join('/app', 'data', 'live', filename)
  ];
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      return res.sendFile(p);
    }
  }
  res.status(404).send('Live frame not found');
});

export default router;
