# Module: `core.rbac` — Roles & permissions

- **Status:** Beta · **Phase:** 0 · **Version:** 0.1.0
- **Group:** core 🔒 · **Depends on:** —

## 1. Purpose

Decides who can do what. Deny-by-default; permissions are loaded on every request so changes apply instantly (RBAC.md §6).

## 3. Scope

**In:** system roles seeded from `packages/shared/src/permissions.ts` (`SYSTEM_ROLES`), permission catalogue synced from module manifests at boot, role → permission grants with scope, effective permissions = roles ∩ enabled modules. **Out (later):** custom roles CRUD, user ↔ role assignment UI, repo-layer scope filters (arrive with the first scoped module, `students`), two-person approval.

## 5. Data

`roles` (`all_permissions` = Super Admin wildcard), `permissions` (key PK, `module_key`), `role_permissions` (`scope`), `user_roles`.

## 6. API

| Method | Path                            | Permission                                                                                   |
| ------ | ------------------------------- | -------------------------------------------------------------------------------------------- |
| GET    | `/api/v1/roles`                 | `rbac:role:read`                                                                             |
| GET    | `/api/v1/permissions`           | `rbac:role:read` (only enabled modules' permissions)                                         |
| PUT    | `/api/v1/roles/:id/permissions` | `rbac:role:manage` — replaces grants; audited; `409` for Super Admin, `400` for unknown keys |

## 7. Permissions

`rbac:role:read`, `rbac:role:manage`, `rbac:user:read`. Seed: Principal gets read access; Super Admin gets everything via wildcard.

## 12. Acceptance criteria

- [x] Granting a permission takes effect on the next request (test)
- [x] Disabled modules' permissions vanish from effective permissions (test)
- [x] Super Admin cannot be edited (no lock-out)

## 14. Changelog

- 0.1.0 — initial (Phase 0)
