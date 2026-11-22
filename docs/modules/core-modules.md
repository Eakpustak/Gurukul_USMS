# Module: `core.modules` — Modules & flags

- **Status:** Beta · **Phase:** 0 · **Version:** 0.1.0
- **Group:** core 🔒 · **Depends on:** `core.rbac`, `core.audit`

## 1. Purpose

The admin on/off switchboard (MODULES.md). Turning a module off hides it everywhere — routes answer `403 MODULE_DISABLED`, nav/widgets/permissions disappear — and never deletes data.

## 3. Scope

**In:** registry sync at boot, bootstrap endpoint, list/get/toggle modules with dependency checks, flag toggles, outbox event, `LISTEN/NOTIFY` for other instances, SSE `modules.changed`. **Out (later):** setup wizard, role-restricted modules, flag rollout/schedule, module settings forms.

## 5. Data

`module_state`, `feature_flag`, `event_outbox`.

## 6. API

| Method | Path                                             | Permission                                                                                                                      |
| ------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/v1/system/bootstrap`                       | signed in                                                                                                                       |
| GET    | `/api/v1/system/modules`, `/system/modules/:key` | `system:module:read`                                                                                                            |
| PATCH  | `/api/v1/system/modules/:key` `{enabled}`        | `system:module:manage` — enables missing deps (`enabledDependencies`); `409 DEPENDENCY_ACTIVE {blockedBy}`; `409 MODULE_LOCKED` |
| PATCH  | `/api/v1/system/flags/:key` `{enabled}`          | `system:flag:manage` — `403 MODULE_DISABLED` if its module is off                                                               |
| GET    | `/api/v1/stream`                                 | signed in — SSE (`modules.changed`); web reads it with `fetch()` so the bearer header can be sent                               |

## 8. Events

**Publishes:** `system.module.toggled {key, enabled, changed[]}`, `system.flag.toggled {key, enabled}`.

## 12. Acceptance criteria

- [x] Toggle → nav changes live in every open tab (verified in browser)
- [x] Every toggle audited with before/after
- [x] Toggle contract test auto-generated for every non-locked module

## 14. Changelog

- 0.1.0 — initial (Phase 0)
