import express from 'express';
import { execFile } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PYTHON_BIN = process.env.PYTHON_BIN || 'python3';
const MCP_DIR = process.env.LYTEHOUSE_MCP_DIR || '/lytehouse-mcp';
const BRIDGE = path.join(__dirname, 'lytehouse_bridge.py');
const CACHE_TTL_MS = 60_000;

let cache = { data: null, at: 0 };

function runBridge() {
  return new Promise((resolve, reject) => {
    execFile(
      PYTHON_BIN,
      [BRIDGE],
      {
        cwd: __dirname,
        timeout: 90_000,
        maxBuffer: 20 * 1024 * 1024,
        env: { ...process.env, LYTEHOUSE_MCP_DIR: MCP_DIR, PYTHON_BIN }
      },
      (error, stdout, stderr) => {
        if (error) {
          const detail = (stderr || error.message || '').trim().slice(0, 500);
          return reject(new Error(`Lytehouse MCP bridge failed: ${detail}`));
        }
        try {
          const parsed = JSON.parse(stdout);
          if (parsed.error) return reject(new Error(parsed.error));
          resolve(parsed);
        } catch (e) {
          reject(new Error('Lytehouse MCP bridge returned invalid JSON'));
        }
      }
    );
  });
}

router.get('/camera-health', async (req, res) => {
  const force = req.query.refresh === 'true';
  const fresh = cache.data && Date.now() - cache.at < CACHE_TTL_MS;

  if (fresh && !force) {
    return res.json({ ...cache.data, cached: true, cache_age_seconds: Math.floor((Date.now() - cache.at) / 1000) });
  }

  try {
    const data = await runBridge();
    cache = { data, at: Date.now() };
    return res.json({ ...data, cached: false, cache_age_seconds: 0 });
  } catch (err) {
    if (cache.data) {
      return res.status(502).json({
        ...cache.data,
        cached: true,
        stale: true,
        warning: err.message
      });
    }
    return res.status(502).json({ error: err.message });
  }
});

router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    source: 'Lytehouse MCP server',
    cache_configured: true,
    cache_ttl_seconds: CACHE_TTL_MS / 1000
  });
});

export default router;
