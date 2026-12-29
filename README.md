![CI](https://github.com/Yashavant08/OpsFlow/actions/workflows/ci.yml/badge.svg)

# OpsFlow — Incident Command Center

A lightweight, production-oriented incident management web app built with **Django / Django REST Framework**, **React (Vite)**, **PostgreSQL**, and **Redis**. Designed for fast incident triage with workspace isolation, concurrent-edit safety, reliable webhooks, async notifications, and deterministic zero-cost AI helpers.

---

## Key Engineering Highlights

- **Multi-Workspace RBAC:** Scoped permissions and data isolation across workspaces (e.g., `core-ops`, `billing-ops`).
- **Optimistic Locking (`409 Conflict`):** Version-checked updates prevent silent overwrites during concurrent edits.
- **Immutable Audit Trail:** Tracks incident status changes, assignments, and operational events in `IncidentAuditLog`.
- **HMAC-SHA256 GitHub Webhooks:** Signature verification (`GITHUB_WEBHOOK_SECRET`), issue-key matching (e.g., `BILL-9`), and `X-GitHub-Delivery` deduplication.
- **Deterministic AI Triage:** Built-in token-overlap duplicate detection and extractive thread summarization with zero external LLM API dependency.
- **Session + CSRF Security:** Cookie-based session authentication with CSRF validation on all state-changing API endpoints.
- **Containerization Ready:** `docker-compose.yml` configured for `db` (PostgreSQL), `redis`, `api` (Django/DRF), and `web` (Vite) with `.env.example`.

---

## Architecture Flow

```text
GitHub Webhook ──(HMAC-SHA256 + X-GitHub-Delivery)──► Django / DRF API
                                                            │
                ┌───────────────────────────────────────────┼───────────────────────────────────────────┐
                ▼                                           ▼                                           ▼
     PostgreSQL (State,                      Redis (Idempotency                           IncidentAuditLog
     Version / 409 Lock)                     & Queue Layer)                               (Immutable History)
```

---

## AI Triage Features (Deterministic & Zero-Cost)

To ensure predictable latency, data privacy, and zero external API cost, OpsFlow implements lightweight deterministic AI helpers directly in the backend:

- **Duplicate Incident Detector** (`POST /workspaces/<slug>/incidents/similar/`): Uses token-overlap matching across existing incidents in the same workspace to flag potential duplicates before creation.
- **Thread Summarizer** (`POST /incidents/<id>/summarize/`): Generates an extractive summary of incident comment threads with clean fallback handling for empty or short threads.

---

## Async Notification Queue & Dead-Letter Queue (DLQ)

- **Commit-safe enqueueing:** Escalations and alerts are dispatched via `transaction.on_commit`, preventing phantom notifications on rolled-back database transactions.
- **Redis-backed queue & DLQ:** Jobs are pushed to `opsflow:notifications:queue` and moved to `opsflow:notifications:dlq` with `last_error` metadata once retries are exhausted.
- **Worker with exponential backoff:** Run `py manage.py run_notification_worker` to consume jobs with automatic retries (`2 ** attempt` backoff).
- **Graceful fallback:** When `REDIS_URL` is unset, enqueuing degrades safely without crashing API requests or test runs.

---

## OpsFlow vs. Basic Issue Trackers

| Capability | Basic CRUD Tracker | OpsFlow |
| --- | --- | --- |
| **Multi-workspace isolation** | Single shared board | Scoped workspaces (`Billing Ops`, `Core Ops`) with RBAC |
| **Concurrent edit safety** | Last write wins (silent overwrite) | Optimistic locking (`409 Conflict`) |
| **Webhook reliability** | Duplicate events create noise | HMAC-verified deduplication (`duplicate_ignored`) |
| **Auditability** | Basic timestamps | Immutable event/audit trail |
| **Async notifications** | Blocking inline calls | `transaction.on_commit` + Redis Queue + DLQ |
| **AI Triage** | None or paid external APIs | Built-in deterministic duplicate detection & summarization |

---

## Local Development Setup

### Backend (Django / DRF)
```powershell
cd backend
py manage.py migrate
py manage.py runserver 8000
```

### Frontend (React / Vite)
```powershell
cd frontend
npm install
npm run dev
```

---

## Testing & Verification

### End-to-End API Smoke Test
Verify CSRF, session login, duplicate incident detection, and thread summarization against your running local server:

```powershell
\$env:OPSFLOW_USER="<username>"
\$env:OPSFLOW_PASS="<password>"
\$env:OPSFLOW_WS_SLUG="core-ops"
\$env:OPSFLOW_INCIDENT_ID="14"
py .\smoke_test_opsflow.py
```

### Sanity & Build Checks
```powershell
py .\backend\manage.py check
cd .\frontend && npm run build
```

---

## License

MIT — built by [Yashavant Kalsariya](https://github.com/Yashavant08).