# Module: `staff` — Staff

- **Status:** In progress (Phase 1, slice 7)
- **Phase:** 1 · **Version:** 0.1.0
- **Group:** people · **On by default**
- **Depends on:** `academics`, `core.settings`, `core.auth`, `core.rbac` · **Used by (planned):** teacher scoping (`own-class`), timetable, attendance, payroll

## 1. Purpose

The staff register, who is class teacher of which section, and the bridge from a staff member to an app login with roles. Teacher access to "their own class" (next) builds on the class-teacher link.

## 2. Users & stories

- As **Admin Staff**, I add teachers and office staff with an employee code in our own pattern (EMP-007 → EMP-008), and set class teachers.
- As **Super Admin**, I give a teacher a login: they get a one-time temporary password and choose their own at first sign-in.
- As **Super Admin**, when someone leaves, their login is switched off automatically; I can also switch a login off or reset it at any time.
- As a **staff member**, I change my password from the account menu; my other devices are signed out.

## 3. Scope

**In (0.1.0):** staff profile, search/filter (name, code, designation, phone; designation, status), employee-code suggestion, class teacher per section (current year), app access (grant / roles / reset / switch off), mark left / rejoin. Core additions: `users.must_change_password`, `POST /me/password`, `PASSWORD_CHANGE_REQUIRED` guard.
**Done since:** own-class scoping (0.2), subject teachers (0.3).
**Done since:** staff import (Staff → Import, matched by employee code; audit `staff.import`), ⌘K search (staff need `staff:staff:read`).
**Next:** staff documents.

## 4. Screens

| Screen                            | Role(s)                                           | Notes                                                                                                                 |
| --------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Staff (`/staff`)                  | Read: Principal, Admin Staff · Add: Admin Staff   | Search, designation/status filters, class-teacher column, login icon. "Add staff" dialog.                             |
| Staff profile (`/staff/:id`)      | Same; App access card needs `staff:access:manage` | Details, class teacher picker, App access (one-time password with copy, roles, reset, switch off), edit, left/rejoin. |
| Set your password (after sign-in) | Anyone with a temporary password                  | Replaces the app until a new password is set.                                                                         |
| Account menu → Change password    | Everyone                                          |                                                                                                                       |

## 5. Data

- `staff` (shared kernel) — `employee_code` (unique), names, `gender`, `dob`, `phone`, `email`, `designation` (free text), `department`, `qualification`, `address`, `joined_on`, `status` (`active`/`left`), `left_on`, `user_id` (unique, FK `users`, SET NULL). PII tagged.
- `staff_assignments` — `staff_id`, `section_id` (cascade), `role` (`class_teacher` | `subject_teacher`), `subject_id` (subject teachers only, DB check). **One class teacher per section** and **one teacher per subject per section** (partial unique indexes).
- **Own-class** (RBAC) = sections where the signed-in user is class teacher _or_ teaches a subject this year, while they are current staff.
- `users.must_change_password` (core.auth).

## 6. API (prefix `/api/v1/staff`)

| Method      | Path                  | Permission            | Notes                                                                                                   |
| ----------- | --------------------- | --------------------- | ------------------------------------------------------------------------------------------------------- |
| GET         | ``                    | `staff:staff:read`    | `q, designation, status, page, pageSize` → data, total, designations.                                   |
| POST        | ``                    | `staff:staff:manage`  | Blank `employeeCode` → next in the latest code's pattern.                                               |
| GET         | `/next-employee-code` | manage                |                                                                                                         |
| GET / PATCH | `/:id`                | read / manage         | `status: left` sets `left_on` and **switches off their login**; name changes sync to the login.         |
| PUT         | `/:id/class-teacher`  | manage                | `{sectionIds}` for the current year. 409 if a section already has a class teacher.                      |
| GET         | `/roles`              | `staff:access:manage` | Roles that can be given (never Super Admin, Parent, Student).                                           |
| POST        | `/:id/access`         | access                | `{email, roles}` → `{temporaryPassword, staff}` (201). Password returned once, never stored or audited. |
| PUT         | `/:id/access/roles`   | access                |                                                                                                         |
| POST        | `/:id/access/reset`   | access                | New temporary password; re-enables; signs out everywhere.                                               |
| POST        | `/:id/access/revoke`  | access                | Disables the login; signs out everywhere.                                                               |

Core: `POST /api/v1/me/password {currentPassword, newPassword}` (rate-limited; signs out other devices). While `mustChangePassword` is true every other endpoint answers **403 `PASSWORD_CHANGE_REQUIRED`** except `/me`, `/me/password`, `/system/bootstrap` and `/stream`.

## 7. Permissions

| Permission            | Default roles (new installs) |
| --------------------- | ---------------------------- |
| `staff:staff:read`    | Principal, Admin Staff       |
| `staff:staff:manage`  | Admin Staff                  |
| `staff:access:manage` | Super Admin only             |

## 8. Security notes

- Temporary passwords: 12 random characters from an unambiguous alphabet (~60 bits), argon2id-hashed, shown once.
- Roles given from here can never include Super Admin or portal roles.
- Audit records roles and user ids, never emails, phones or passwords.
- Permission checks now run **before** body validation (`preValidation`), so callers without access get 403, not field errors about an endpoint they can't use.

## 12. Acceptance criteria

- [x] Employee codes follow the school's own pattern; duplicates rejected.
- [x] One class teacher per section; clash names the current teacher.
- [x] Grant → temporary password → forced change at first sign-in → old password stops working.
- [x] Reset signs out every session; leaving switches the login off.
- [x] Only `staff:access:manage` can give logins; god/portal roles refused.

## 14. Changelog

- 0.1.0 — staff register, class teachers, app access, first-sign-in password change.
- 0.3.0 — subject teachers (Teaches card, Teaching column); own-class covers them.
- 0.4.0 — staff import, global search provider.
- 0.4.1 — designation and department or subject are searchable lists that also take typed text (issue #35).
