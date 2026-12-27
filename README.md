![CI](https://github.com/Yashavant08/OpsFlow/actions/workflows/ci.yml/badge.svg)

# OpsFlow â€” Incident Command Center

Production-oriented full-stack incident management platform built with **Django/DRF**, **React (Vite)**, **PostgreSQL**, and **Redis**.

## Key Engineering Highlights
- **Multi-Workspace RBAC:** Scoped permissions across workspaces and incident workflows.
- **Optimistic Locking (`409 Conflict`):** Version-checked updates to prevent lost writes during concurrent edits.
- **Immutable Audit Trail:** Tracks incident status changes and operational events.
- **HMAC-SHA256 GitHub Webhooks:** Signature verification (`GITHUB_WEBHOOK_SECRET`), `BILL-9`-style key matching, and `X-GitHub-Delivery` deduplication.
- **Containerization Ready:** `docker-compose.yml` with `db` (Postgres), `redis`, `api` (Django/DRF), and `web` (Vite) plus `.env.example`.

## Architecture Flow
```text
GitHub Webhook â”€â”€(HMAC-SHA256 + X-GitHub-Delivery)â”€â”€â–¶ Django/DRF API
                                                         â”‚
                         â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                         â–¼                               â–¼                               â–¼
                 PostgreSQL (State,              Redis (Idempotency              IncidentAuditLog
                 Version / 409 Lock)             & Queue Layer)                 (History)

## Async Notification Queue & Dead-Letter Queue (DLQ)

- **Commit-safe enqueueing:** Escalations and alerts are dispatched via `transaction.on_commit`, preventing phantom notifications on rolled-back database transactions.
- **Redis-backed queue & DLQ:** Jobs are pushed to `opsflow:notifications:queue` and moved to `opsflow:notifications:dlq` with `last_error` metadata once retries are exhausted.
- **Worker with exponential backoff:** Run `py manage.py run_notification_worker` to consume jobs with automatic retries (`2 ** attempt` backoff).
- **Graceful fallback:** When `REDIS_URL` is unset, enqueuing degrades safely without crashing API requests or test runs.

## OpsFlow vs. Basic Issue Trackers

| Capability | Basic CRUD Tracker | OpsFlow |
| --- | --- | --- |
| Multi-workspace isolation | Single shared board | Scoped workspaces (`Billing Ops`, `Core Ops`) with RBAC |
| Concurrent edit safety | Last write wins (silent overwrite) | Optimistic locking (`409 Conflict`) |
| Webhook reliability | Duplicate events create noise | HMAC-verified deduplication (`duplicate_ignored`) |
| Auditability | Basic timestamps | Immutable event/audit trail |
| Async notifications | Blocking inline calls | `transaction.on_commit` + Redis Queue + DLQ |
