# CCTV Maintenance Database — Handoff Document

**Project:** Maintenance-Database  
**Repository:** https://github.com/AlphaC137/Maintenance-Database  
**Date:** 2026-10-02  
**Prepared for:** Antigravity CLI (Google Agent)  
**Prepared by:** Huncho (Hermes Agent)

---

## 1. Project Overview

A full-stack CCTV maintenance management platform for tracking security camera installations across client sites. Field technicians and managers use it to log maintenance activities, track equipment lifecycles, manage service intervals, and generate printable site passports.

**Core value:** Centralized maintenance tracking for physical security infrastructure — if a camera goes down, this system tells you who to call and when it was last serviced.

---

## 2. Tech Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| Frontend | React + Vite | React 18.2, Vite 6.1 |
| Styling | Tailwind CSS + shadcn/ui | Tailwind 3.4 |
| State | TanStack Query | v5.84 |
| Backend | Express.js + SQLite | Node 20 |
| Database | SQLite (Dockerized) | — |
| Auth | SHA-256 password hashing | — |
| Build | Vite | 6.1 |
| Lint | ESLint (flat config) | 9.19 |

---

## 3. Current State

### ✅ Working
- Full CRUD for Sites, Cameras, Clients, Platforms
- User management with role-based access (super_admin, admin, maintenance, readonly)
- Dashboard with metrics and analytics
- CSV import/export
- Printable site passports (PDF via jsPDF + html2canvas)
- Command palette (Ctrl+K) for quick navigation
- Dockerized backend with auto-seeding
- Responsive layout with sidebar navigation

### 🔧 Recently Modified (uncommitted)
| File | Change |
|------|--------|
| `src/App.jsx` | Code splitting — all pages lazy-loaded with React.lazy + Suspense |
| `src/main.jsx` | Added React.StrictMode |
| `src/components/ErrorBoundary.jsx` | **NEW** — catches component crashes, shows recovery UI |
| `src/components/Skeletons.jsx` | **NEW** — PageSkeleton, TableSkeleton, CardSkeleton, FormSkeleton |
| `src/components/StatCard.jsx` | Wrapped with React.memo |
| `src/components/StatusBadge.jsx` | Wrapped with React.memo |
| `src/api/base44Client.js` | Fixed super_admin full_name: "Siyabonga Lebeloane" → "Sydwell Lebeloane" |

### ⚠️ Known Issues
- No automated tests (unit or E2E)
- No CI/CD pipeline
- No input validation on API endpoints (Zod not integrated)
- No rate limiting on auth endpoints
- Frontend bundle has chunks >500 kB (SiteDetail 426 kB, Dashboard 433 kB)
- `seedData.js` is 442 kB — bloats the bundle
- No error boundary existed until now
- AuthContext swallows errors silently in some paths

---

## 4. Architecture

```
┌─────────────────────────────────────────────────────┐
│  Browser (React SPA)                                │
│  ┌─────────┐  ┌──────────┐  ┌───────────────────┐  │
│  │ Vite    │  │ Tailwind │  │ shadcn/ui         │  │
│  │ dev srv │  │ CSS      │  │ components        │  │
│  └────┬────┘  └──────────┘  └───────────────────┘  │
│       │                                             │
│  ┌────┴────────────────────────────────────────┐   │
│  │  TanStack Query (caching, optimistic UI)     │   │
│  └────┬────────────────────────────────────────┘   │
│       │                                             │
│  ┌────┴────────────────────────────────────────┐   │
│  │  base44Client.js (API layer, localStorage)   │   │
│  └────┬────────────────────────────────────────┘   │
└───────┼─────────────────────────────────────────────┘
        │ HTTP (CORS: *)
┌───────┴─────────────────────────────────────────────┐
│  Express API (Docker container)                     │
│  ┌──────────┐  ┌──────────┐  ┌──────────────────┐  │
│  │ /api/    │  │ /api/    │  │ /api/auth/       │  │
│  │ entities │  │ sites    │  │ users            │  │
│  └────┬─────┘  └────┬─────┘  └────┬─────────────┘  │
│       │              │              │                │
│  ┌────┴──────────────┴──────────────┴───────────┐   │
│  │  SQLite (better-sqlite3)                     │   │
│  │  Volume: cctv_data                           │   │
│  └──────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────┘
```

### Data Model (SQLite)
- **User** — id, email, full_name, role, status, password_hash, created_date, updated_date
- **Site** — id, name, client_id, location, camera_count, status, last_service, next_service, notes
- **Camera** — id, site_id, name, model, ip_address, status, install_date, last_service
- **Client** — id, name, contact_person, email, phone, address
- **Platform** — id, name, type, url, credentials
- **AuditLog** — id, user_id, action, entity_type, entity_id, timestamp

### Role Hierarchy
| Role | Permissions |
|------|-------------|
| super_admin | Full access, user management, delete |
| admin | Full access, delete |
| maintenance | Edit sites/cameras, no delete |
| readonly | View only |

---

## 5. Key Files

| Path | Purpose |
|------|---------|
| `src/App.jsx` | Root component, routing, providers, code splitting |
| `src/main.jsx` | Entry point, React.StrictMode |
| `src/api/base44Client.js` | API client, auth, localStorage persistence, super_admin config |
| `src/lib/AuthContext.jsx` | Auth state, login/register/logout |
| `src/lib/roles.js` | Role definitions and permission helpers |
| `src/lib/query-client.js` | TanStack Query configuration |
| `src/lib/seedData.js` | Initial seed data (442 kB — consider lazy loading) |
| `src/components/ErrorBoundary.jsx` | Error boundary (new) |
| `src/components/Skeletons.jsx` | Loading skeletons (new) |
| `src/components/Layout.jsx` | App shell with sidebar + topbar |
| `src/components/CommandPalette.jsx` | Ctrl+K search/navigation |
| `src/components/SitePassportGenerator.jsx` | PDF passport generation |
| `src/pages/Dashboard.jsx` | Metrics, charts, alerts |
| `src/pages/Sites.jsx` | Site list with CRUD |
| `src/pages/SiteDetail.jsx` | Single site view with cameras |
| `src/pages/Settings.jsx` | User management, profile |
| `server/index.js` | Express API endpoints |
| `server/db.js` | SQLite database layer |
| `server/seed.js` | Database seeding logic |
| `docker-compose.yml` | Backend container orchestration |

---

## 6. Environment & Configuration

### Environment Variables
| Variable | Value | Purpose |
|----------|-------|---------|
| `VITE_API_URL` | `http://localhost:5000/api` | Frontend API base URL |
| `PORT` | `5000` | Backend port |
| `NODE_ENV` | `production` | Backend environment |

### Running Locally
```bash
# Backend (Docker)
cd /home/stallion/Maintenance-Database
docker-compose up -d

# Frontend
npm install
npm run dev
# → http://localhost:5173
```

### Default Super Admin
- **Email:** slebeloane@stallion.co.za
- **Password:** Stallion_2550
- **Role:** super_admin
- **Full Name:** Sydwell Lebeloane

---

## 7. Git Status

```
Branch: main (up to date with origin/main)

Modified (not staged):
  src/App.jsx
  src/api/base44Client.js
  src/components/StatCard.jsx
  src/components/StatusBadge.jsx
  src/main.jsx

Untracked:
  .env
  src/components/ErrorBoundary.jsx
  src/components/Skeletons.jsx

Recent commits:
  ba53794 Postgres Database set up (Neon)
  43ee623 typescript error fix
  23b8410 client linkage
  60504fa channel remove
  16bad8f site details
  f056b92 delete and timestamp tracking
  e2fb9f9 devin fixture
  56aaa73 copilot attempt
  ccf6206 database upgrade
```

---

## 8. Recommended Next Steps

### Priority 1 — Security
- [ ] Add Zod validation schemas to all API endpoints
- [ ] Add rate limiting on auth endpoints (express-rate-limit)
- [ ] Replace SHA-256 with bcrypt for password hashing
- [ ] Add helmet.js for security headers
- [ ] Remove `cors({ origin: '*' })` — restrict to known origins

### Priority 2 — Testing
- [ ] Add Vitest + React Testing Library for unit tests
- [ ] Add Playwright for E2E tests (login → add site → generate passport)
- [ ] Set up GitHub Actions CI

### Priority 3 — Performance
- [ ] Lazy load seedData.js (442 kB)
- [ ] Code-split SiteDetail and Dashboard further
- [ ] Add manualChunks for vendor libraries
- [ ] Optimize images in public/

### Priority 4 — Features
- [ ] Add email notifications for overdue maintenance
- [ ] Add camera offline alerting
- [ ] Add bulk site operations
- [ ] Add dark/light theme toggle persistence

---

## 9. Antigravity Integration Notes

### How to run Antigravity for this project
```bash
# One-shot mode (no TTY needed)
agy.exe --print "Review the codebase and suggest improvements"

# Interactive TUI (needs tmux or PTY)
agy.exe

# With JSON output
agy.exe --print --output-format json "Add input validation to the API"
```

### Antigravity workspace setup
- **Workspace path:** `/home/stallion/Maintenance-Database`
- **Environment:** WSL (Ubuntu), Node v22, Docker available
- **Antigravity binary:** `agy.exe` (already installed and authenticated on this host)

### Key context for Antigravity
- The frontend uses a custom `base44Client.js` that persists to localStorage — it is NOT a real Base44 SDK
- The backend is a simple Express + SQLite API — no ORM, raw SQL via better-sqlite3
- The `seedData.js` file is auto-generated and should not be manually edited
- The super_admin user is hardcoded in `base44Client.js` — this is intentional for the local dev environment
- The Docker container name is `cctv_maintenance_api` — use `docker logs cctv_maintenance_api` to debug

---

## 10. Contact

**Original Developer:** AlphaC137  
**Current Maintainer:** Stallion Integrated (Sydwell Lebeloane)  
**Agent:** Huncho (Hermes)  
**Date:** 2026-10-02
