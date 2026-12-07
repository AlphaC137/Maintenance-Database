import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { getEntities, filterEntities, getEntityById, saveEntity, updateEntity, deleteEntity } from './db.js';
import { seedDatabase } from './seed.js';
import dssRouter from './dssRoutes.js';
import alertReportRouter from './alertReportRoutes.js';
import sopRouter from './sopRoutes.js';
import lytehouseRouter from './lytehouseRoutes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '.env') });

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '50mb' }));

// Request logging middleware
app.use((req, res, next) => {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${req.method} ${req.path}`);
  next();
});

// ─────────────────────────────────────────────────────────────────────────────
// Universal Platform Activity Log Middleware
// Captures every action performed by ANYONE on the platform (POST, PUT, PATCH, DELETE, Auth, DSS)
// ─────────────────────────────────────────────────────────────────────────────
app.use((req, res, next) => {
  const method = req.method;
  const path = req.path;

  // Skip internal health checks, activity queries itself, and generic read-only GET listing
  if (
    path === '/api/health' ||
    path === '/api/dss/health' ||
    path === '/api/activity' ||
    path.startsWith('/api/activity') ||
    (method === 'GET' && path.startsWith('/api/entities')) ||
    (method === 'GET' && path.startsWith('/api/dss/fleet') && !req.query.refresh) ||
    !path.startsWith('/api/')
  ) {
    return next();
  }

  const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const isImportantAction = method === 'GET' && (path === '/api/dss/sites' || path === '/api/dss/health-check');

  if (!isMutating && !isImportantAction) {
    return next();
  }

  const startMs = Date.now();

  res.on('finish', () => {
    const durationMs = Date.now() - startMs;
    const userEmail = req.headers['x-user-email'] || req.body?.userEmail || req.body?.email || null;
    const ipAddress = req.ip || req.connection?.remoteAddress || null;

    setImmediate(async () => {
      try {
        let action = 'PLATFORM_ACTION';
        let desc = `${method} ${path}`;

        if (path.includes('/batch-arm')) {
          action = 'DSS_BATCH_ARM';
          desc = `Batch arming executed on ${req.body?.deviceCodes?.length || 'selected'} sites`;
        } else if (path.includes('/batch-disarm')) {
          action = 'DSS_BATCH_DISARM';
          desc = `Batch disarming executed on ${req.body?.deviceCodes?.length || 'selected'} sites`;
        } else if (path.includes('/arm')) {
          action = 'DSS_SITE_ARM';
          desc = `Site armed to 24/7 All-Period Template (${path.split('/')[4] || 'site'})`;
        } else if (path.includes('/disarm')) {
          action = 'DSS_SITE_DISARM';
          desc = `Site disarmed to After Hours & WeekEn (${path.split('/')[4] || 'site'})`;
        } else if (path.includes('/sync-to-db')) {
          action = 'DSS_FLEET_SYNC';
          desc = 'Fleet discovery sync: 200 devices updated in platform database';
        } else if (path.includes('/create-ticket')) {
          action = 'MAINTENANCE_TICKET_CREATED';
          desc = `Maintenance ticket raised for ${req.body?.deviceName || req.body?.deviceCode || 'device'}`;
        } else if (path.startsWith('/api/entities/')) {
          const entity = path.split('/')[3];
          action = `ENTITY_${method}_${entity?.toUpperCase()}`;
          desc = `${method} on ${entity} ${req.body?.name || ''}`;
        } else if (path.startsWith('/api/auth/')) {
          action = `AUTH_${method}`;
          desc = `User auth operation on ${path}`;
        }

        await saveEntity('ActivityLog', {
          action,
          description: desc,
          method,
          path,
          status_code: res.statusCode,
          user_email: userEmail || 'anonymous',
          ip_address: ipAddress,
          user_agent: req.headers['user-agent'] || null,
          duration_ms: durationMs,
          created_date: new Date().toISOString()
        });
      } catch (err) {
        console.warn('[ActivityLog] Failed to write log entry:', err.message);
      }
    });
  });

  next();
});

// Mount DSS Control Room integration router (AFTER activity logger middleware)
app.use('/api/dss', dssRouter);

// Mount Stallion Alert Activity Reports router
app.use('/api/alert-reports', alertReportRouter);

// Mount Stallion Camera Review SOP router
app.use('/api/sop', sopRouter);

// Mount Lytehouse camera health router (MCP-backed, read-only)
app.use('/api/lytehouse', lytehouseRouter);

function sendError(res, err) {
  const status = err?.statusCode || err?.status || 500;
  const message = err?.message || 'Unexpected server error.';
  res.status(status).json({ error: message });
}

// Health Check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), service: 'CCTV Maintenance Docker API' });
});

// List Entities
app.get('/api/entities/:entity', async (req, res) => {
  try {
    const { entity } = req.params;
    const { sort, limit, ...filters } = req.query;
    const parsedLimit = limit ? parseInt(limit, 10) : undefined;

    if (limit && Number.isNaN(parsedLimit)) {
      return res.status(400).json({ error: 'Invalid limit query parameter.' });
    }

    let items;
    if (Object.keys(filters).length > 0) {
      items = await filterEntities(entity, filters);
    } else {
      items = await getEntities(entity, sort, parsedLimit);
    }
    res.json(items);
  } catch (err) {
    sendError(res, err);
  }
});

// Get Single Entity
app.get('/api/entities/:entity/:id', async (req, res) => {
  try {
    const { entity, id } = req.params;
    const item = await getEntityById(entity, id);
    if (!item) return res.status(404).json({ error: `Record ${id} not found in ${entity}` });
    res.json(item);
  } catch (err) {
    sendError(res, err);
  }
});

// Create Entity
app.post('/api/entities/:entity', async (req, res) => {
  try {
    const { entity } = req.params;
    const created = await saveEntity(entity, req.body);
    res.status(201).json(created);
  } catch (err) {
    sendError(res, err);
  }
});

// Update Entity
app.put('/api/entities/:entity/:id', async (req, res) => {
  try {
    const { entity, id } = req.params;
    const updated = await updateEntity(entity, id, req.body);
    res.json(updated);
  } catch (err) {
    sendError(res, err);
  }
});

// Batch Update Entity
app.patch('/api/entities/:entity/batch', async (req, res) => {
  try {
    const { entity } = req.params;
    const { ids, updates } = req.body;
    if (!Array.isArray(ids)) return res.status(400).json({ error: 'ids array required' });
    if (!updates || typeof updates !== 'object') return res.status(400).json({ error: 'updates object required' });

    const results = [];
    for (const id of ids) {
      const updated = await updateEntity(entity, id, updates);
      results.push(updated);
    }
    res.json(results);
  } catch (err) {
    sendError(res, err);
  }
});

// Delete Entity
app.delete('/api/entities/:entity/:id', async (req, res) => {
  try {
    const { entity, id } = req.params;
    const result = await deleteEntity(entity, id);
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

// Auth Endpoints for User Operations
app.post('/api/auth/users', async (req, res) => {
  try {
    const { email, password, full_name, role = 'readonly', status = 'active' } = req.body;
    
    if (!email || !password || !full_name) {
      return res.status(400).json({ error: 'Email, password, and full_name are required.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const existingUsers = await getEntities('User');
    const isFirstUser = existingUsers.length === 0;

    const crypto = await import('crypto');
    const hash = crypto.createHash('sha256').update(password).digest('hex');

    const user = await saveEntity('User', {
      email: email.trim().toLowerCase(),
      full_name: full_name.trim(),
      role: isFirstUser ? 'super_admin' : role,
      status: isFirstUser ? 'active' : status,
      password_hash: hash
    });

    // Return user without password hash
    const { password_hash, ...safeUser } = user;
    res.status(201).json(safeUser);
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/api/auth/users/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { email, full_name, role, status, password } = req.body;

    const existing = await getEntityById('User', id);
    if (!existing) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const updateData = {};
    if (email) updateData.email = email.trim().toLowerCase();
    if (full_name) updateData.full_name = full_name.trim();
    if (role) updateData.role = role;
    if (status) updateData.status = status;
    
    if (password && password.trim().length > 0) {
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters.' });
      }
      const crypto = await import('crypto');
      updateData.password_hash = crypto.createHash('sha256').update(password).digest('hex');
    }

    const updated = await updateEntity('User', id, updateData);
    const { password_hash, ...safeUser } = updated;
    res.json(safeUser);
  } catch (err) {
    sendError(res, err);
  }
});

app.delete('/api/auth/users/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await deleteEntity('User', id);
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

// User Approval/Rejection Endpoints
app.put('/api/auth/users/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;
    const updated = await updateEntity('User', id, { status: 'active' });
    const { password_hash, ...safeUser } = updated;
    res.json(safeUser);
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/api/auth/users/:id/reject', async (req, res) => {
  try {
    const { id } = req.params;
    const updated = await updateEntity('User', id, { status: 'rejected' });
    const { password_hash, ...safeUser } = updated;
    res.json(safeUser);
  } catch (err) {
    sendError(res, err);
  }
});

// Site Management Endpoints
app.delete('/api/sites/:id/permanent', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await deleteEntity('Site', id);
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Activity Log Query — GET /api/activity
// Query params: limit (default 200), user (email filter), from (ISO date), to (ISO date)
// ─────────────────────────────────────────────────────────────────────────────
app.get('/api/activity', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit || '200', 10), 1000);
    const userFilter = req.query.user ? String(req.query.user).toLowerCase() : null;
    const fromDate = req.query.from ? new Date(req.query.from) : null;
    const toDate = req.query.to ? new Date(req.query.to) : null;

    let logs = await getEntities('ActivityLog', '-created_date');

    if (userFilter) {
      logs = logs.filter(l => l.user_email && l.user_email.toLowerCase().includes(userFilter));
    }
    if (fromDate) {
      logs = logs.filter(l => l.created_date && new Date(l.created_date) >= fromDate);
    }
    if (toDate) {
      logs = logs.filter(l => l.created_date && new Date(l.created_date) <= toDate);
    }

    res.json(logs.slice(0, limit));
  } catch (err) {
    sendError(res, err);
  }
});

// Auto Seed on Startup & Start Server
seedDatabase().then(() => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CCTV Maintenance Docker API server running on http://0.0.0.0:${PORT}`);
  });
});
