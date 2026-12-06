const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

async function fetchJSON(url, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    let errorMsg = `HTTP Error ${res.status}`;
    try {
      const err = await res.json();
      errorMsg = err.error || errorMsg;
    } catch {
      // ignore
    }
    throw new Error(errorMsg);
  }
  return res.json();
}

export const dssApi = {
  async getHealth() {
    return fetchJSON(`${API_BASE}/dss/health`);
  },

  async getSites(refresh = false) {
    const url = `${API_BASE}/dss/sites${refresh ? '?refresh=true' : ''}`;
    return fetchJSON(url);
  },

  async armSite(deviceCode, userEmail) {
    return fetchJSON(`${API_BASE}/dss/sites/${deviceCode}/arm`, {
      method: 'POST',
      body: JSON.stringify({ userEmail })
    });
  },

  async disarmSite(deviceCode, userEmail) {
    return fetchJSON(`${API_BASE}/dss/sites/${deviceCode}/disarm`, {
      method: 'POST',
      body: JSON.stringify({ userEmail })
    });
  },

  async batchArmSites(deviceCodes, userEmail) {
    return fetchJSON(`${API_BASE}/dss/sites/batch-arm`, {
      method: 'POST',
      body: JSON.stringify({ deviceCodes, userEmail })
    });
  },

  async batchDisarmSites(deviceCodes, userEmail) {
    return fetchJSON(`${API_BASE}/dss/sites/batch-disarm`, {
      method: 'POST',
      body: JSON.stringify({ deviceCodes, userEmail })
    });
  },

  async armPlan(planId) {
    return fetchJSON(`${API_BASE}/dss/plans/${planId}/arm`, {
      method: 'POST'
    });
  },

  async disarmPlan(planId) {
    return fetchJSON(`${API_BASE}/dss/plans/${planId}/disarm`, {
      method: 'POST'
    });
  },

  async getFleet() {
    return fetchJSON(`${API_BASE}/dss/fleet`);
  },

  async syncFleetToDB(userEmail) {
    return fetchJSON(`${API_BASE}/dss/fleet/sync-to-db`, {
      method: 'POST',
      body: JSON.stringify({ userEmail })
    });
  },

  async getHealthCheck() {
    return fetchJSON(`${API_BASE}/dss/health-check`);
  },

  async createDeviceTicket(deviceCode, deviceName, deviceIp, reason, userEmail) {
    return fetchJSON(`${API_BASE}/dss/health-check/create-ticket`, {
      method: 'POST',
      body: JSON.stringify({ deviceCode, deviceName, deviceIp, reason, userEmail })
    });
  },

  async getActivityLog(limit = 500, user = '', from = '', to = '') {
    const params = new URLSearchParams({ limit: String(limit) });
    if (user && user !== 'ALL') params.append('user', user);
    if (from) params.append('from', from);
    if (to) params.append('to', to);
    // Activity endpoint is at API root /activity
    const base = API_BASE.replace(/\/dss$/, '');
    return fetchJSON(`${base}/activity?${params}`);
  },

  async getOnlineUsers() {
    return fetchJSON(`${API_BASE}/dss/online-users`);
  },

  async grabLiveSnapshot(channelCode, streamType = 1) {
    return fetchJSON(`${API_BASE}/dss/live-grab`, {
      method: 'POST',
      body: JSON.stringify({ channelCode, streamType })
    });
  },

  async batchLiveGrabs(channelCodes, streamType = 1) {
    return fetchJSON(`${API_BASE}/dss/batch-live-grabs`, {
      method: 'POST',
      body: JSON.stringify({ channelCodes, streamType })
    });
  }
};
