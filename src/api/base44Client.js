import { initialSeedData } from '@/lib/seedData';

const STORAGE_KEY = 'cctv_maintenance_local_db_v2';
const CURRENT_USER_KEY = 'cctv_maintenance_current_user_v2';

// Pure-JS SHA-256 fallback for non-secure HTTP contexts (e.g. LAN IP http://192.168.x.x:5173)
// where browsers disable window.crypto.subtle.
function sha256Fallback(str) {
  const utf8 = new TextEncoder().encode(str);
  const words = [];
  for (let i = 0; i < utf8.length; i++) {
    words[i >> 2] |= utf8[i] << (24 - (i % 4) * 8);
  }
  const bitLen = utf8.length * 8;
  words[bitLen >> 5] |= 0x80 << (24 - (bitLen % 32));
  words[(((bitLen + 64) >> 9) << 4) + 15] = bitLen;

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const rotr = (n, x) => (x >>> n) | (x << (32 - n));
  const w = new Array(64);

  for (let i = 0; i < words.length; i += 16) {
    let [a, b, c, d, e, f, g, h] = H;
    for (let j = 0; j < 64; j++) {
      if (j < 16) {
        w[j] = words[i + j] | 0;
      } else {
        const s0 = rotr(7, w[j - 15]) ^ rotr(18, w[j - 15]) ^ (w[j - 15] >>> 3);
        const s1 = rotr(17, w[j - 2]) ^ rotr(19, w[j - 2]) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
      }
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[j] + w[j]) | 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0;
      d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H = [(H[0] + a) | 0, (H[1] + b) | 0, (H[2] + c) | 0, (H[3] + d) | 0,
         (H[4] + e) | 0, (H[5] + f) | 0, (H[6] + g) | 0, (H[7] + h) | 0];
  }
  return H.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}

// Hash a password string with SHA-256 (Web Crypto in secure contexts, JS fallback over HTTP)
async function hashPassword(password) {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return sha256Fallback(password);
}

function loadStore() {
  try {
    // Clear out old v1 keys to prevent stale data contamination
    localStorage.removeItem('cctv_maintenance_local_db_v1');
    localStorage.removeItem('cctv_maintenance_current_user_v1');
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (e) {
    console.error('Failed to parse local storage DB:', e);
  }
  // Initialize with seed data
  const initialStore = JSON.parse(JSON.stringify(initialSeedData));
  saveStore(initialStore);
  return initialStore;
}

function saveStore(store) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch (e) {
    console.error('Failed to save to local storage DB:', e);
  }
}

let db = loadStore();

function generateId(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).substr(2, 9)}_${Date.now().toString(36)}`;
}

const DEFAULT_PROD_API_URL = 'https://maintenance-database-1coa.onrender.com/api';

const getApiUrl = () => {
  if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL.replace(/\/$/, '');
  }
  // Default to live Render backend in production / browser environment
  if (typeof window !== 'undefined' && window.location) {
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      return 'http://localhost:5000/api';
    }
    return DEFAULT_PROD_API_URL;
  }
  return DEFAULT_PROD_API_URL;
};

class ApiRequestError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.isApiRequestError = true;
  }
}

async function throwApiError(response, fallbackMessage) {
  let message = fallbackMessage;
  try {
    const body = await response.json();
    if (body?.error) message = body.error;
    else if (body?.message) message = body.message;
  } catch (e) {
    // Ignore JSON parse failures and use fallback message.
  }
  throw new ApiRequestError(message, response.status);
}

// Entity Factory to emulate base44.entities.[EntityName]
function createEntityHandler(entityName) {
  return {
    async list(sortField, limit) {
      const apiUrl = getApiUrl();
      if (apiUrl) {
        try {
          const params = new URLSearchParams();
          if (sortField) params.append('sort', sortField);
          if (limit) params.append('limit', limit);
          const res = await fetch(`${apiUrl}/entities/${entityName}?${params.toString()}`);
          if (res.ok) return await res.json();
        } catch (e) {
          console.warn(`Docker API fetch failed for ${entityName}.list, falling back to local DB:`, e);
        }
      }

      let items = [...(db[entityName] || [])];
      
      if (sortField) {
        let isDesc = false;
        let field = sortField;
        if (field.startsWith('-')) {
          isDesc = true;
          field = field.substring(1);
        }
        items.sort((a, b) => {
          const av = a[field] ?? '';
          const bv = b[field] ?? '';
          const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
          return isDesc ? -cmp : cmp;
        });
      }

      if (limit && typeof limit === 'number') {
        items = items.slice(0, limit);
      }

      return items;
    },

    async filter(query = {}) {
      const apiUrl = getApiUrl();
      if (apiUrl) {
        try {
          const params = new URLSearchParams(query);
          const res = await fetch(`${apiUrl}/entities/${entityName}?${params.toString()}`);
          if (res.ok) return await res.json();
        } catch (e) {
          console.warn(`Docker API fetch failed for ${entityName}.filter, falling back:`, e);
        }
      }

      const items = db[entityName] || [];
      return items.filter((item) => {
        for (const [key, value] of Object.entries(query)) {
          if (String(item[key]) !== String(value)) return false;
        }
        return true;
      });
    },

    async get(id) {
      const apiUrl = getApiUrl();
      if (apiUrl) {
        try {
          const res = await fetch(`${apiUrl}/entities/${entityName}/${id}`);
          if (!res.ok) {
            await throwApiError(res, `Failed to fetch ${entityName} record.`);
          }
          return await res.json();
        } catch (e) {
          if (e?.isApiRequestError) throw e;
          console.warn(`Docker API fetch failed for ${entityName}.get, falling back:`, e);
        }
      }

      const items = db[entityName] || [];
      const found = items.find((item) => item.id === id || String(item.id) === String(id));
      if (!found) {
        throw new Error(`Record with id ${id} not found in ${entityName}`);
      }
      return found;
    },

    async create(payload) {
      const apiUrl = getApiUrl();
      if (apiUrl) {
        try {
          const res = await fetch(`${apiUrl}/entities/${entityName}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          if (!res.ok) {
            await throwApiError(res, `Failed to create ${entityName} record.`);
          }

          const created = await res.json();
          if (!db[entityName]) db[entityName] = [];
          db[entityName] = db[entityName].filter((item) => item.id !== created.id);
          db[entityName].unshift(created);
          saveStore(db);
          return created;
        } catch (e) {
          if (e?.isApiRequestError) throw e;
          console.warn(`Docker API create failed for ${entityName}, falling back:`, e);
        }
      }

      const now = new Date().toISOString();
      const newItem = {
        id: payload.id || generateId(entityName.toLowerCase()),
        created_date: now,
        updated_date: now,
        ...payload
      };

      if (!db[entityName]) {
        db[entityName] = [];
      }
      db[entityName].unshift(newItem);
      saveStore(db);
      return newItem;
    },

    async update(id, payload) {
      const apiUrl = getApiUrl();
      if (apiUrl) {
        try {
          const res = await fetch(`${apiUrl}/entities/${entityName}/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          if (!res.ok) {
            await throwApiError(res, `Failed to update ${entityName} record.`);
          }

          const updated = await res.json();
          const items = db[entityName] || [];
          const idx = items.findIndex((item) => item.id === id || String(item.id) === String(id));
          if (idx !== -1) {
            items[idx] = updated;
          } else {
            items.unshift(updated);
          }
          db[entityName] = items;
          saveStore(db);
          return updated;
        } catch (e) {
          if (e?.isApiRequestError) throw e;
          console.warn(`Docker API update failed for ${entityName}, falling back:`, e);
        }
      }

      const items = db[entityName] || [];
      const index = items.findIndex((item) => item.id === id || String(item.id) === String(id));
      if (index === -1) {
        throw new Error(`Record with id ${id} not found in ${entityName}`);
      }

      const updatedItem = {
        ...items[index],
        ...payload,
        updated_date: new Date().toISOString()
      };

      items[index] = updatedItem;
      saveStore(db);
      return updatedItem;
    },

    async updateMany(filterQuery, updateOp) {
      const apiUrl = getApiUrl();
      const setFields = updateOp?.$set || updateOp || {};
      
      if (apiUrl) {
        try {
          const matching = await this.filter(filterQuery);
          const ids = matching.map((m) => m.id);
          const res = await fetch(`${apiUrl}/entities/${entityName}/batch`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids, updates: setFields })
          });
          if (res.ok) return await res.json();
        } catch (e) {
          console.warn(`Docker API updateMany failed for ${entityName}, falling back:`, e);
        }
      }

      const items = db[entityName] || [];
      const updatedList = [];

      items.forEach((item, index) => {
        let match = true;
        for (const [k, v] of Object.entries(filterQuery)) {
          if (String(item[k]) !== String(v)) {
            match = false;
            break;
          }
        }
        if (match) {
          const updated = {
            ...item,
            ...setFields,
            updated_date: new Date().toISOString()
          };
          items[index] = updated;
          updatedList.push(updated);
        }
      });

      saveStore(db);
      return updatedList;
    },

    async delete(id) {
      const apiUrl = getApiUrl();
      if (apiUrl) {
        try {
          const res = await fetch(`${apiUrl}/entities/${entityName}/${id}`, {
            method: 'DELETE'
          });
          if (!res.ok) {
            await throwApiError(res, `Failed to delete ${entityName} record.`);
          }

          const items = db[entityName] || [];
          db[entityName] = items.filter((item) => item.id !== id && String(item.id) !== String(id));
          saveStore(db);
          return await res.json();
        } catch (e) {
          if (e?.isApiRequestError) throw e;
          console.warn(`Docker API delete failed for ${entityName}, falling back:`, e);
        }
      }

      const items = db[entityName] || [];
      db[entityName] = items.filter((item) => item.id !== id && String(item.id) !== String(id));
      saveStore(db);
      return { success: true, id };
    }
  };
}

const entityNames = [
  'Site',
  'Platform',
  'Camera',
  'SecurityInfo',
  'TechnicalInfo',
  'Document',
  'Client',
  'AuditLog',
  'Notification',
  'User'
];

const entities = {};
entityNames.forEach((name) => {
  entities[name] = createEntityHandler(name);
});

// Proxy to dynamically handle any entity name access (e.g. base44.entities[entityName])
const entitiesProxy = new Proxy(entities, {
  get(target, prop) {
    if (typeof prop === 'string' && !(prop in target)) {
      target[prop] = createEntityHandler(prop);
    }
    return target[prop];
  }
});

// Current User Helpers
const DEFAULT_USER = null;

function getCurrentUser() {
  try {
    const stored = localStorage.getItem(CURRENT_USER_KEY);
    if (stored) return JSON.parse(stored);
  } catch (e) {
    // ignore
  }
  return DEFAULT_USER;
}

function setCurrentUser(user) {
  if (user) {
    localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(CURRENT_USER_KEY);
  }
}

// Client Object matching base44 exports
export const base44 = {
  entities: entitiesProxy,

  auth: {
    async me() {
      const user = getCurrentUser();
      if (!user) {
        throw { status: 401, message: 'Authentication required' };
      }
      return user;
    },

    async loginViaEmailPassword(email, password) {
      const emailLower = email.trim().toLowerCase();
      const hash = await hashPassword(password);

      // Look up user in the store / API
      let users = [];
      try {
        users = await entitiesProxy.User.list();
      } catch (e) {
        users = db['User'] || [];
      }
      const found = users.find((u) => u.email?.toLowerCase() === emailLower);

      if (!found) {
        throw { status: 401, message: 'No account found with this email address.' };
      }
      if (found.password_hash !== hash) {
        throw { status: 401, message: 'Incorrect password.' };
      }
      if (found.status === 'pending') {
        throw { status: 403, message: 'Your account is pending approval by an administrator.' };
      }
      if (found.status === 'disabled' || found.status === 'deactivated') {
        throw { status: 403, message: 'Your account has been disabled. Please contact an administrator.' };
      }
      if (found.status === 'rejected') {
        throw { status: 403, message: 'Your account access has been denied. Please contact an administrator.' };
      }

      const sessionUser = {
        id: found.id,
        email: found.email,
        full_name: found.full_name || found.email.split('@')[0],
        role: found.role || 'readonly',
        status: found.status || 'active'
      };
      setCurrentUser(sessionUser);
      return sessionUser;
    },

    async createUser({ email, password, full_name, role = 'readonly', status = 'active' }) {
      const emailLower = email.trim().toLowerCase();

      const apiUrl = getApiUrl();
      if (apiUrl) {
        try {
          const res = await fetch(`${apiUrl}/auth/users`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: emailLower, password, full_name, role, status })
          });
          if (res.ok) {
            const created = await res.json();
            if (!db['User']) db['User'] = [];
            db['User'] = db['User'].filter((item) => item.id !== created.id);
            db['User'].unshift(created);
            saveStore(db);
            return created;
          }
          const error = await res.json();
          throw { status: res.status, message: error.error || 'Failed to create user' };
        } catch (e) {
          console.warn('Backend auth create failed, falling back to local:', e);
        }
      }

      // Fallback to local storage
      let users = [];
      try {
        users = await entitiesProxy.User.list();
      } catch (e) {
        users = db['User'] || [];
      }
      const existing = users.find((u) => u.email?.toLowerCase() === emailLower);
      if (existing) {
        throw { status: 400, message: 'An account with this email already exists.' };
      }

      const hash = await hashPassword(password);
      const now = new Date().toISOString();
      const newUser = {
        id: 'usr_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now().toString(36),
        email: emailLower,
        full_name: full_name || emailLower.split('@')[0],
        role: role || 'readonly',
        status: status || 'active',
        password_hash: hash,
        created_date: now,
        updated_date: now
      };

      try {
        return await entitiesProxy.User.create(newUser);
      } catch (e) {
        if (!db['User']) db['User'] = [];
        db['User'].push(newUser);
        saveStore(db);
        return newUser;
      }
    },

    async updateUser(id, { email, full_name, role, status, password }) {
      const apiUrl = getApiUrl();
      if (apiUrl) {
        try {
          const payload = {};
          if (email) payload.email = email.trim().toLowerCase();
          if (full_name !== undefined) payload.full_name = full_name;
          if (role) payload.role = role;
          if (status) payload.status = status;
          // Send plain password to backend for hashing
          if (password && password.trim().length > 0) {
            payload.password = password.trim();
          }

          const res = await fetch(`${apiUrl}/auth/users/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          if (res.ok) {
            const updated = await res.json();
            const items = db['User'] || [];
            const idx = items.findIndex((item) => item.id === id || String(item.id) === String(id));
            if (idx !== -1) {
              items[idx] = updated;
            } else {
              items.unshift(updated);
            }
            db['User'] = items;
            saveStore(db);
            return updated;
          }
          const error = await res.json();
          throw { status: res.status, message: error.error || 'Failed to update user' };
        } catch (e) {
          if (e?.status && e?.message) throw e;
          console.warn('Backend auth update failed, falling back to local:', e);
        }
      }

      // Fallback to local storage
      const payload = {};
      if (email) payload.email = email.trim().toLowerCase();
      if (full_name !== undefined) payload.full_name = full_name;
      if (role) payload.role = role;
      if (status) payload.status = status;
      if (password && password.trim().length > 0) {
        payload.password_hash = await hashPassword(password.trim());
      }
      return await entitiesProxy.User.update(id, payload);
    },

    async deleteUser(id) {
      const apiUrl = getApiUrl();
      if (apiUrl) {
        try {
          const res = await fetch(`${apiUrl}/auth/users/${id}`, {
            method: 'DELETE'
          });
          if (res.ok) {
            const result = await res.json();
            const items = db['User'] || [];
            db['User'] = items.filter((item) => item.id !== id && String(item.id) !== String(id));
            saveStore(db);
            return result;
          }
          const error = await res.json();
          throw { status: res.status, message: error.error || 'Failed to delete user' };
        } catch (e) {
          if (e?.status && e?.message) throw e;
          console.warn('Backend auth delete failed, falling back to local:', e);
        }
      }

      // Fallback to local storage
      // Prevent deletion of super admin
      let user = null;
      try {
        user = await entitiesProxy.User.get(id);
      } catch (e) {
        // ignore if user not found
      }
      if (user && user.role === 'super_admin') {
        throw { status: 403, message: 'The Super Admin account cannot be deleted.' };
      }
      const result = await entitiesProxy.User.delete(id);

      // If the deleted account is currently signed in, clear stale auth state.
      const currentUser = getCurrentUser();
      if (currentUser?.id && String(currentUser.id) === String(id)) {
        setCurrentUser(null);
      }

      return result;
    },

    async approveUser(id) {
      const apiUrl = getApiUrl();
      if (apiUrl) {
        try {
          const res = await fetch(`${apiUrl}/auth/users/${id}/approve`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' }
          });
          if (res.ok) {
            const updated = await res.json();
            const items = db['User'] || [];
            const idx = items.findIndex((item) => item.id === id || String(item.id) === String(id));
            if (idx !== -1) {
              items[idx] = updated;
            } else {
              items.unshift(updated);
            }
            db['User'] = items;
            saveStore(db);
            return updated;
          }
          const error = await res.json();
          throw { status: res.status, message: error.error || 'Failed to approve user' };
        } catch (e) {
          if (e?.status && e?.message) throw e;
          console.warn('Backend auth approve failed, falling back to local:', e);
        }
      }

      // Fallback to local storage
      return await entitiesProxy.User.update(id, { status: 'active' });
    },

    async rejectUser(id) {
      const apiUrl = getApiUrl();
      if (apiUrl) {
        try {
          const res = await fetch(`${apiUrl}/auth/users/${id}/reject`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' }
          });
          if (res.ok) {
            const updated = await res.json();
            const items = db['User'] || [];
            const idx = items.findIndex((item) => item.id === id || String(item.id) === String(id));
            if (idx !== -1) {
              items[idx] = updated;
            } else {
              items.unshift(updated);
            }
            db['User'] = items;
            saveStore(db);
            return updated;
          }
          const error = await res.json();
          throw { status: res.status, message: error.error || 'Failed to reject user' };
        } catch (e) {
          if (e?.status && e?.message) throw e;
          console.warn('Backend auth reject failed, falling back to local:', e);
        }
      }

      // Fallback to local storage
      return await entitiesProxy.User.update(id, { status: 'rejected' });
    },

    async register({ email, password, full_name }) {
      const emailLower = email.trim().toLowerCase();

      let users = [];
      try {
        users = await entitiesProxy.User.list();
      } catch (e) {
        users = db['User'] || [];
      }

      const existing = users.find((u) => u.email?.toLowerCase() === emailLower);
      if (existing) {
        throw { status: 400, message: 'An account with this email already exists.' };
      }

      // If this is the first user ever registered, promote them to Super Admin
      const isFirstUser = !users || users.length === 0;
      const role = isFirstUser ? 'super_admin' : 'readonly';
      const status = isFirstUser ? 'active' : 'pending';

      const hash = await hashPassword(password);
      const now = new Date().toISOString();
      const newUser = {
        id: 'usr_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now().toString(36),
        email: emailLower,
        full_name: full_name || emailLower.split('@')[0],
        role,
        status,
        password_hash: hash,
        created_date: now,
        updated_date: now
      };

      try {
        await entitiesProxy.User.create(newUser);
      } catch (e) {
        if (!db['User']) db['User'] = [];
        db['User'].push(newUser);
        saveStore(db);
      }

      if (isFirstUser) {
        const sessionUser = {
          id: newUser.id,
          email: newUser.email,
          full_name: newUser.full_name,
          role: newUser.role,
          status: newUser.status
        };
        setCurrentUser(sessionUser);
        return { isFirstUser: true, user: sessionUser };
      }

      // Do NOT set current user for non-first users — they must be approved first
      return { pending: true, email: emailLower };
    },

    logout(redirectUrl) {
      setCurrentUser(null);
      if (redirectUrl) {
        window.location.href = redirectUrl;
      }
    },

    async resetPassword() { return { success: true }; },
    async resetPasswordRequest() { return { success: true }; },
    async verifyOtp() { return { access_token: 'local_mock_token' }; },
    setToken() {},
    async resendOtp() { return { success: true }; },
    loginWithProvider() {},
    redirectToLogin() {}
  },

  integrations: {
    Core: {
      async UploadFile({ file }) {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve({ file_url: reader.result });
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
      }
    }
  },

  functions: {
    async invoke(functionName, payload) {
      if (functionName === 'extractSopData') {
        return {
          data: {
            data: {
              site_name: 'Extracted Site Name',
              physical_address: '123 Monitored Way',
              client_company: 'Extracted Client Ltd',
              monitoring_schedule: '24/7'
            }
          }
        };
      }
      return { data: {} };
    }
  }
};
