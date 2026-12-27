# ADR 001: Redis Notification Queue with Backoff and DLQ

- Status: Accepted
- Context: Incident escalations and webhook alerts should not block API requests or vanish on transient delivery failures.
- Decision: Use a Redis-backed queue (`opsflow:notifications:queue`), exponential backoff (`2 ** attempt`) inside `run_notification_worker`, and a Dead-Letter Queue (`opsflow:notifications:dlq`) with `last_error` metadata. When `REDIS_URL` is unset, degrade safely.
- Consequences: Lightweight operations without heavy broker overhead; requires future DLQ replay tooling and queue isolation under noisy bursts.
