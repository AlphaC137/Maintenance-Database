const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

async function fetchJSON(url) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' } });
  if (!res.ok) {
    let message = `HTTP Error ${res.status}`;
    try {
      const body = await res.json();
      message = body.error || body.warning || message;
    } catch {
      // keep the HTTP fallback
    }
    throw new Error(message);
  }
  return res.json();
}

export const lytehouseApi = {
  async getCameraHealth(refresh = false) {
    return fetchJSON(`${API_BASE}/lytehouse/camera-health${refresh ? '?refresh=true' : ''}`);
  },

  async ping() {
    return fetchJSON(`${API_BASE}/lytehouse/health`);
  }
};
