# Docker Production Deployment & VMS Control Room Architecture

This document describes the 24/7 containerized Docker deployment for the **Stallion Control Room Platform** and **CCTV Maintenance Database**.

---

## 🐳 Architecture Overview

The platform runs as a resilient, multi-container Docker Compose stack configured with `restart: always`:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ Docker Host: Local Workstation (Port 5173 / 5000)                           │
│                                                                             │
│  ┌──────────────────────────────┐        ┌──────────────────────────────┐  │
│  │ cctv_maintenance_frontend    │        │ cctv_maintenance_api         │  │
│  │ (Nginx :80 -> Host 5173)     │        │ (Node.js + Python :5000)     │  │
│  │                              │        │                              │  │
│  │ • SPA Static Assets          │        │ • Express.js REST API        │  │
│  │ • Reverse Proxy /api/* ─────┼───────>│ • DSS VMS Bridge Engine      │  │
│  │ • Control Room UI            │        │ • Neon PostgreSQL Database   │  │
│  └──────────────────────────────┘        └──────────────┬───────────────┘  │
└─────────────────────────────────────────────────────────┼───────────────────┘
                                                          │ LAN HTTPS (:443)
                                                          ▼
                                             ┌───────────────────────────┐
                                             │ Dahua DSS Professional    │
                                             │ VMS Server (192.168.20.31)│
                                             │ 200 Sites / 467 Plans     │
                                             └───────────────────────────┘
```

---

## 🚀 Quick Start: Starting & Managing Containers

### 1. Start the Complete Stack
```bash
cd "C:\Users\Stallion\Downloads\Maintenance-Database"
docker-compose up -d --build
```

### 2. Check Container Health & Status
```bash
docker ps --filter "name=cctv"
```

Expected output:
```
NAMES                       STATUS                    PORTS
cctv_maintenance_frontend   Up (healthy)              0.0.0.0:5173->80/tcp
cctv_maintenance_api        Up (healthy)              0.0.0.0:5000->5000/tcp
```

### 3. Service URLs
- **Central Control Room Web Portal**: [http://localhost:5173/control-room](http://localhost:5173/control-room)
- **Local Network Web Portal**: `http://192.168.20.35:5173/control-room`
- **Backend API & Health**: `http://localhost:5000/api/health`
- **DSS VMS Integration Health**: `http://localhost:5000/api/dss/health`

---

## ⚙️ Container Configuration

### `cctv_maintenance_api` (Backend)
- **Base Image**: `node:20-alpine` with `python3`, `py3-requests`, and `py3-urllib3`.
- **Port**: `5000:5000`
- **Healthcheck**: Evaluates `http://localhost:5000/api/health` every 10 seconds.
- **Environment**:
  - `DATABASE_URL`: Cloud Neon PostgreSQL connection pool.
  - `DSS_HOST`: `192.168.20.31`
  - `DSS_PORT`: `443`
  - `DSS_USERNAME`: `Charles`
  - `DSS_CLIENT_TYPE`: `WINPC_V2`
  - `PYTHON_BIN`: `python3`

### `cctv_maintenance_frontend` (Web UI & Nginx Gateway)
- **Base Image**: Multi-stage build (`node:20-alpine` -> `nginx:alpine`).
- **Port**: `5173:80`
- **Reverse Proxy**: Automatically routes all `/api/*` requests internally to `http://cctv_backend:5000/api/`.
- **Gzip & SPA Support**: Fallback routing ensures direct URL reloads (like `/control-room`) never return 404s.

---

## 🔄 Stop or Restart
```bash
# Restart both containers
docker-compose restart

# Stop all containers
docker-compose down
```
