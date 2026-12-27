# ADR 003: Dispatch Notifications via `transaction.on_commit`

- Status: Accepted
- Context: Enqueueing notifications inside an open database transaction risks sending alerts for work that later rolls back.
- Decision: Defer queue pushes until `transaction.on_commit` succeeds.
- Consequences: Eliminates phantom notifications on rollback; requires integration tests that exercise committed vs. rolled-back transactions.
