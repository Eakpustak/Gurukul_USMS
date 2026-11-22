# Module: `core.audit` — Audit log

- **Status:** Beta · **Phase:** 0 · **Version:** 0.1.0
- **Group:** core 🔒 · **Depends on:** —

## 1. Purpose

Immutable record of every change: who, what, when, before/after, request ID.

## 3. Scope

**In:** `AuditWriter.record(tx, meta, input)` used inside the same DB transaction as each write; list API with keyset pagination + filters; DB trigger blocking UPDATE/DELETE/TRUNCATE. **Out (later):** alerting on sensitive actions, retention/partitioning, CSV export.

## 5. Data

`audit_log` (`at` desc index, `(entity, entity_id)`, `actor_id`). Trigger `audit_log_no_update_delete` + `audit_log_no_truncate` (migration `audit_append_only`). Production should also `REVOKE UPDATE, DELETE` from the app role.

## 6. API

`GET /api/v1/audit-logs?limit&cursor&actorId&entity&action(prefix)&from&to` — `audit:log:read`.

## 12. Acceptance criteria

- [x] Module toggles, flag changes, role grant changes, sign-in/out are audited
- [x] Rows cannot be updated or deleted (test)

## 14. Changelog

- 0.1.0 — initial (Phase 0)
