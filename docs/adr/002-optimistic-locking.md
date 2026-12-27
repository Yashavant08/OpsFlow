# ADR 002: Optimistic Locking (409 Conflict) for Concurrent Edits

- Status: Accepted
- Context: Multiple responders in a workspace can update the same incident simultaneously.
- Decision: Enforce version checks on updates and return `409 Conflict` on stale writes instead of holding long-lived pessimistic database locks or silently overwriting changes.
- Consequences: Higher read/write throughput and explicit conflict UX; clients must handle `409` responses and refresh/merge state.
