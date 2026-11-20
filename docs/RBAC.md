# RBAC — Roles, Permissions & Data Scopes

## 1. Model
```
User ──< UserRole >── Role ──< RolePermission(permission, scope) >── Permission(module:resource:action)
```
- **Permission key:** `module:resource:action` — e.g. `fees:receipt:cancel`, `attendance:session:write`, `students:profile:read`.
- **Scope** (per role-permission): `all` · `own-class` (sections the user teaches/leads) · `own-children` (guardian's linked students) · `own-record` (self).
- **Effective permissions** = union of the user's roles, **minus** permissions of disabled modules, **minus** flag-gated actions that are off.
- Super Admin has everything *including* module management; cannot be locked out (break-glass account documented in `SECURITY.md`).
- System roles are editable only by Super Admin; custom roles unlimited.

## 2. Default roles
| Role | Intent |
|---|---|
| **Super Admin** | Platform owner: modules, roles, settings, audit, backups |
| **Principal** | Read everything, approve, dashboards; no destructive config |
| **Admin Staff** | Students, admissions, certificates, notices, events |
| **Accountant** | Fees, payments, payroll, expenses, finance reports |
| **Teacher** | Own classes: attendance, marks, homework, timetable, notices to own class |
| **Class Teacher** | Teacher + class-wide view: all subjects' marks, parent contacts, leave approval |
| **Librarian / Transport Mgr / Warden / Storekeeper / Receptionist** | Own module only |
| **Parent** | `own-children`: attendance, fees (pay), notices, results, homework, leave apply |
| **Student** | `own-record`: timetable, homework, results, notices, library |

## 3. Starter matrix (✓ = yes · own = scoped · — = no) — *seed defaults; editable*
| Capability | SA | Principal | Admin | Acct | Teacher | CT | Parent | Student |
|---|---|---|---|---|---|---|---|---|
| Manage modules/flags | ✓ | — | — | — | — | — | — | — |
| Manage roles/users | ✓ | — | — | — | — | — | — | — |
| View audit log | ✓ | ✓ | — | — | — | — | — | — |
| Students: read | ✓ | ✓ | ✓ | ✓ | own | own | own | own |
| Students: create/edit | ✓ | — | ✓ | — | — | — | — | — |
| Students: promote | ✓ | ✓ | ✓ | — | — | — | — | — |
| Attendance: mark | ✓ | — | ✓ | — | own | own | — | — |
| Attendance: view | ✓ | ✓ | ✓ | — | own | own | own | own |
| Exams: enter marks | ✓ | — | — | — | own | own | — | — |
| Exams: approve/publish | ✓ | ✓ | ✓ | — | — | — | — | — |
| Results: view | ✓ | ✓ | ✓ | — | own | own | own | own |
| Fees: structure edit | ✓ | — | — | ✓ | — | — | — | — |
| Fees: collect | ✓ | — | ✓ | ✓ | — | — | pay | — |
| Fees: cancel receipt | ✓ | ✓ | — | ✓* | — | — | — | — |
| Fees: view dues | ✓ | ✓ | ✓ | ✓ | — | own | own | — |
| Notices: publish | ✓ | ✓ | ✓ | — | own | own | — | — |
| Notices: read | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Certificates: issue | ✓ | approve | ✓ | — | — | — | — | — |
| Reports: finance | ✓ | ✓ | — | ✓ | — | — | — | — |
| Data import/export | ✓ | — | ✓ | — | — | — | — | — |

\* needs reason + second-person approval above a threshold (configurable).

## 4. Enforcement
1. **API**: `requirePermission('fees:receipt:cancel')` + scope resolver injects a `where` filter (`classIds`, `studentIds`) into repo queries — *scope is applied in the repo layer, not just the route*.
2. **UI**: `<Can>` hides actions; never the only guard.
3. **Sensitive fields** (health, discipline, guardian income, Aadhaar-last4) need explicit `…:sensitive:read`.
4. **Approvals**: two-person rules for refunds, receipt cancel, marks unlock, role change (configurable).
5. **Tests**: matrix is machine-readable (`packages/shared/permissions`); a test iterates role × endpoint and asserts allow/deny.

## 5. Parent/guardian specifics
- One guardian user ↔ many students (siblings). `GuardianSwitcher` in UI; API param `studentId` always validated against `student_guardians`.
- Flags per link: `can_pay`, `can_pickup`, `receives_sms`.
- Separated/divorced families: admin can restrict a guardian's visibility/pickup with a court-order note.

## 6. Change management
Every role/permission change → audit log + notification to Super Admins; effective-permission cache invalidated immediately; sessions keep working (permissions are loaded per request, not baked into long-lived tokens).
