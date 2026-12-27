# OpsFlow — Incident Command Center

Production-oriented full-stack incident management platform built with **Django/DRF**, **React (Vite)**, **PostgreSQL**, and **Redis**.

## Key Engineering Highlights
- **Multi-Workspace RBAC:** Scoped permissions across workspaces and incident workflows.
- **Optimistic Locking (`409 Conflict`):** Version-checked updates to prevent lost writes during concurrent edits.
- **Immutable Audit Trail:** Tracks incident status changes and operational events.
- **HMAC-SHA256 GitHub Webhooks:** Signature verification (`GITHUB_WEBHOOK_SECRET`), `BILL-9`-style key matching, and `X-GitHub-Delivery` deduplication.
- **Containerization Ready:** `docker-compose.yml` with `db` (Postgres), `redis`, `api` (Django/DRF), and `web` (Vite) plus `.env.example`.

## Architecture Flow
```text
GitHub Webhook ──(HMAC-SHA256 + X-GitHub-Delivery)──▶ Django/DRF API
                                                         │
                         ┌───────────────────────────────┼───────────────────────────────┐
                         ▼                               ▼                               ▼
                 PostgreSQL (State,              Redis (Idempotency              IncidentAuditLog
                 Version / 409 Lock)             & Queue Layer)                 (History)