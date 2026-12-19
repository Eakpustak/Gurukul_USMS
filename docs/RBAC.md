# RBAC — Roles, Permissions & Data Scopes

## 1. Model

```
User ──< UserRole >── Role ──< RolePermission(permission, scope) >── Permission(module:resource:action)
```

- **Permission key:** `module:resource:action` — e.g. `fees:receipt:cancel`, `attendance:session:write`, `students:profile:read`.
- **Scope** (per role-permission): `all` · `own-class` (sections the user teaches/leads) · `own-children` (guardian's linked students) · `own-record` (self).
  - **How `own-class` is enforced (implemented):** the platform context has `scopes.ownSections(userId, yearId)`. The `staff` module provides it (sections where the signed-in user's _current_ staff record is class teacher **or teaches a subject** this year). Modules holding class data ask it: `students` limits lists to those sections and answers **404** for anyone else (no leaking who studies at the school). `scopes.classSections(userId, yearId)` is the narrower list of sections they are **class teacher** of (used by the class-teacher view, `GET /attendance/my-class`, and for taking attendance and asking for corrections: subject teachers only view). No provider, staff module off, or staff marked left → no sections. `own-children` / `own-record` currently grant nothing until the parent/student portals exist.
- **Effective permissions** = union of the user's roles, **minus** permissions of disabled modules, **minus** flag-gated actions that are off.
- Super Admin has everything _including_ module management; cannot be locked out (break-glass account documented in `SECURITY.md`).
- System roles are editable only by Super Admin; custom roles unlimited.

## 2. Default roles

| Role                                                | Intent                                                                          |
| --------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Super Admin**                                     | Platform owner: modules, roles, settings, audit, backups                        |
| **Principal**                                       | Read everything, approve, dashboards; no destructive config                     |
| **Admin Staff**                                     | Students, admissions, certificates, notices, events                             |
| **Accountant**                                      | Fees, payments, payroll, expenses, finance reports                              |
| **Teacher**                                         | Own classes: attendance, marks, homework, timetable, notices to own class       |
| **Class Teacher**                                   | Teacher + class-wide view: all subjects' marks, parent contacts, leave approval |
| **Transport in-charge** (`transport_incharge`)      | Routes, stops, vehicles and the students who ride                               |
| **Gate security** (`gate_security`)                 | The visitor register at the gate                                                |
| **School nurse** (`school_nurse`)                   | Children's health records and alerts                                            |
| **Librarian** (`librarian`)                         | The school library's books, copies, issue and return                            |
| **Librarian / Warden / Storekeeper / Receptionist** | Own module only                                                                 |
| **Parent**                                          | `own-children`: attendance, fees (pay), notices, results, homework, leave apply |
| **Student**                                         | `own-record`: timetable, homework, results, notices, library                    |

**New permissions on existing installations.** System roles carry `defaults_applied_at`. On boot, `seedSystemRoles` gives each system role the default grants (from `SYSTEM_ROLES`) of permissions **created after** that time — i.e. new in this release — then moves the time forward. Older permissions are never re-granted, so an admin's removals stand; a grant removed after it was auto-added also stays removed. Each automatic grant is audited as `rbac.role.defaults` (actor: System). Migration `role_default_grants` set the time to "now" for existing roles.

## 3. Starter matrix (✓ = yes · own = scoped · — = no) — _seed defaults; editable_

| Capability                                 | SA  | Principal | Admin | Acct | Teacher | CT  | Parent | Student |
| ------------------------------------------ | --- | --------- | ----- | ---- | ------- | --- | ------ | ------- |
| Manage modules/flags                       | ✓   | —         | —     | —    | —       | —   | —      | —       |
| Manage roles/users                         | ✓   | —         | —     | —    | —       | —   | —      | —       |
| View audit log                             | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Students: read                             | ✓   | ✓         | ✓     | ✓    | own     | own | own    | own     |
| Students: create/edit                      | ✓   | —         | ✓     | —    | —       | —   | —      | —       |
| Students: promote                          | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Attendance: mark                           | ✓   | —         | ✓     | —    | own     | own | —      | —       |
| Attendance: view                           | ✓   | ✓         | ✓     | —    | own     | own | own    | own     |
| Exams: date sheets view                    | ✓   | ✓         | ✓     | —    | ✓       | ✓   | —      | —       |
| Exams: add exams, date sheets              | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Exams: enter marks²                        | ✓   | ✓         | ✓     | —    | own     | own | —      | —       |
| Exams: check marks³                        | ✓   | ✓         | —     | —    | own     | own | —      | —       |
| Exams: lock / unlock marks                 | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Exams: publish results                     | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Results: view⁴                             | ✓   | ✓         | ✓     | —    | own     | own | own    | own     |
| Timetable: bell schedules view             | ✓   | ✓         | ✓     | —    | ✓       | ✓   | —      | —       |
| Timetable: bell schedules edit             | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Timetable: weekly grid view                | ✓   | ✓         | ✓     | —    | ✓       | ✓   | —      | —       |
| Timetable: weekly grid and versions edit   | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Timetable: substitutes                     | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Library: view                              | ✓   | ✓         | ✓     | —    | ✓       | ✓   | own    | —       |
| Library: add, publish⁶                     | ✓   | ✓         | ✓     | —    | own     | own | —      | —       |
| Homework: view, set⁵                       | ✓   | ✓         | ✓     | —    | own     | own | own    | —       |
| Class diary: view, write, publish⁷         | ✓   | ✓         | ✓     | —    | own     | own | own    | —       |
| Staff leave: view, ask⁸                    | ✓   | ✓         | ✓     | own  | own     | own | —      | —       |
| Staff leave: approve, decline              | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Staff leave: leave types                   | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Fees: structure view                       | ✓   | ✓         | ✓     | ✓    | —       | —   | —      | —       |
| Fees: structure edit                       | ✓   | —         | —     | ✓    | —       | —   | —      | —       |
| Fees: concessions view                     | ✓   | ✓         | ✓     | ✓    | —       | —   | —      | —       |
| Fees: concession add                       | ✓   | —         | —     | ✓    | —       | —   | —      | —       |
| Fees: concession approve, rules            | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Fees: dues view                            | ✓   | ✓         | ✓     | ✓    | —       | —   | —      | —       |
| Fees: raise dues                           | ✓   | —         | —     | ✓    | —       | —   | —      | —       |
| Fees: collect                              | ✓   | —         | ✓     | ✓    | —       | —   | pay    | —       |
| Fees: close own day                        | ✓   | —         | ✓     | ✓    | —       | —   | —      | —       |
| Fees: all counters, reopen/approve         | ✓   | ✓         | —     | view | —       | —   | —      | —       |
| Fees: late fine rule, waive fines          | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Fees: reports, defaulters                  | ✓   | ✓         | —     | ✓    | —       | —   | —      | —       |
| Fees: send reminders                       | ✓   | —         | —     | ✓    | —       | —   | —      | —       |
| Fees: cancel receipt                       | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Fees: view dues                            | ✓   | ✓         | ✓     | ✓    | —       | own | own    | —       |
| Notices: publish                           | ✓   | ✓         | ✓     | —    | own     | own | —      | —       |
| Notices: read                              | ✓   | ✓         | ✓     | ✓    | ✓       | ✓   | ✓      | ✓       |
| Events: add/change                         | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Events: view                               | ✓   | ✓         | ✓     | ✓    | ✓       | ✓   | own¹   | —       |
| Certificates: view, prepare                | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Certificates: issue, decline, cancel, copy | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| RTE register: view                         | ✓   | ✓         | ✓     | ✓    | —       | —   | —      | —       |
| RTE: mark / end, ask concession            | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| RTE: covered fee heads, state's rate       | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| RTE claims: view, prepare, record payments | ✓   | ✓         | ✓     | ✓    | —       | —   | —      | —       |
| RTE claims: close short                    | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Scholarships: view, record money received  | ✓   | ✓         | ✓     | ✓    | —       | —   | —      | —       |
| Scholarships: schemes, add, move           | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Transport: routes, vehicles, fares: view ⁹ | ✓   | ✓         | ✓     | ✓    | —       | —   | —      | —       |
| Transport: keep routes, stops, vehicles ⁹  | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Transport: fare rule and fares             | ✓   | ✓         | —     | ✓    | —       | —   | —      | —       |
| Transport: add riders beyond the seats     | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Transport: own child's bus (parent card)   | —   | —         | —     | —    | —       | —   | own    | —       |
| Visitors: register, check in / out ¹⁰      | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Health: whole profile, edit ¹¹             | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Health: alert line, emergency steps ¹¹     | ✓   | ✓         | ✓     | —    | own     | own | —      | —       |
| Health: parents' suggestions, review ¹¹    | ✓   | ✓         | —     | —    | —       | —   | own    | —       |
| Health: sick-room register ¹¹              | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Library books: search the catalogue ¹²     | ✓   | ✓         | ✓     | —    | ✓       | ✓   | —      | —       |
| Library books: keep books and copies ¹²    | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Library books: who has a book, overdue ¹²  | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Library books: issue, return, renew ¹²     | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Library books: loan rules ¹²               | ✓   | ✓         | —     | —    | —       | —   | —      | —       |
| Visitors: pickup lists: view ¹⁰            | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Visitors: pickup lists: add, remove        | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Visitors: gate passes: view, ask ¹⁰        | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Visitors: gate passes: approve, refuse     | ✓   | ✓         | ✓     | —    | —       | —   | —      | —       |
| Reports: finance                           | ✓   | ✓         | —     | ✓    | —       | —   | —      | —       |
| Data import/export                         | ✓   | —         | ✓     | —    | —       | —   | —      | —       |

\* needs reason + second-person approval above a threshold (configurable). ¹ events for everyone only (not staff-only ones). ² `exams:marks:enter`: own = subjects a teacher teaches in a section, plus every subject of a class teacher's own section (decided 2026-12-02, `exams.md §13`). ³ `exams:marks:check`: own = sections the user is class teacher of. ⁴ `exams:results:read` (result sheets, slice 5): own = sections the user is class teacher of; parents (`exams:child:read`, own children) see published results only, behind flag `exams.parent_results`. `exams:reportcard:print` (slice 7): principal and office all, teachers own-class (class teacher's sections); `exams:remarks:write` (remarks and co-scholastic grades, slices 7–8): principal all, teachers own-class; `exams:hallticket:print` (slice 9): principal and office all, teachers own-class (class teacher's sections); `exams:reportcard:manage`: principal. `exams:results:publish`: principal (`exams.md §13` (8)). ⁵ `homework:homework:read|manage`: own for a teacher = their own subject in sections they teach it in; for a class teacher also any subject of their own section. Parents: `homework:homework:child-read` and `homework:hand-in:submit` (hand in, slice 2), own children (`homework.md §13`). ⁶ `library:resource:manage`: own for teachers = chosen sections only, where they teach the material's subject, or any subject in sections they are class teacher of; principal and office all (whole classes, whole school). Parents read with `library:child:read`, own children (`library.md §13`). ⁷ `diary:entry:read|write|publish`: read own = sections a teacher teaches in or is class teacher of; write own = their own subject in sections they teach it in, and any line (also lines for the whole class) in their own class teacher section; publish own = their class teacher section only. Parents: `diary:entry:child-read`, own children, published pages only, and `diary:entry:acknowledge` (tap Seen), own children; asking parents to tap Seen uses `diary:entry:publish` (`diary.md §13`). ⁸ `leave:request:read|apply`: own = the user's own staff record (`own-record`); principal and office all (the office asks for staff without a login). Nobody approves their own leave (`leave.md §13`). ⁹ The **Transport in-charge** system role (`transport_incharge`, added with transport slice 1) has `transport:route:read` and `transport:route:manage` (routes, vehicles and riders), plus calendar, classes, notices and events to read; not fares (`transport.md §13` (4)). ¹⁰ `visitors:visit:read|record`: principal, office and the **Gate security** system role (`gate_security`, added with visitors slice 1), which also reads calendar, notices and events and nothing else (`visitors.md §13` (1)). Pickup lists (slice 2): `visitors:pickup:read` principal, office and gate security; `visitors:pickup:manage` principal and office only (`visitors.md §13` (5)). Gate passes (slice 3): `visitors:pass:read|request` principal, office and gate security; `visitors:pass:approve` principal and office (`visitors.md §13` (6)). ¹¹ `health:profile:read|manage`: principal and the **School nurse** system role (`school_nurse`, added with health slice 1), which also reads students, classes, calendar, notices and events and asks for its own leave; every whole-profile view is audited as `health.profile.view`. `health:alert:read` (alert line and emergency steps only): nurse, principal, office all; teachers own-class (sections they teach or are class teacher of) (`health.md §13` (1)). Slice 2: `health:suggestion:review` nurse and principal (accepting also needs `health:profile:manage`); parents `health:child:read` and `health:suggestion:create`, own children, behind flag `health.parent_view` (`health.md §13` (2), (5)–(8)). Slice 3: `health:visit:read|record` (sick-room register) nurse and principal; opening a day is audited as `health.visits.view`. Slice 5: vaccinations and check-ups use `health:profile:manage` (`health.md §13` (9)–(11)). ¹² `library-books:catalog:read`: principal, office, teachers and the **Librarian** system role (`librarian`, added with library-books slice 1), which also reads students, classes, calendar, notices and events and asks for its own leave; `library-books:catalog:manage`: librarian and principal (`library-books.md §13` (1), (8)). Slice 2: `library-books:loan:read` librarian, principal, office; `library-books:loan:manage` librarian and principal; `library-books:settings:manage` principal (`library-books.md §13` (9)–(13)). Slices 3–5: `library-books:fine:waive` librarian and principal; `library-books:charge:waive` principal; parents `library-books:child:read`, own children; the Librarian also has Data tools import (`data-tools:import:create|commit`, `data-tools:job:read`) for the book register. ¹³ Hostel: the **Warden** system role (`warden`) has `hostel:setup:read|manage`, `hostel:stay:read|manage`, `hostel:rollcall:read|take`, `hostel:outing:read|approve|gate`, plus calendar, classes, students, notices and events to read and its own leave; principal has setup, fee, stay, roll-call read + alert, outing read + approve; office reads setup, stays and outings; accountant reads setup and stays and sets fees (`hostel:fee:manage`); gate security `hostel:outing:read|gate`; parents `hostel:child:read` and `hostel:outing:request`, own children (`hostel.md §13`).

## 4. Enforcement

1. **API**: `requirePermission('fees:receipt:cancel')` + scope resolver injects a `where` filter (`classIds`, `studentIds`) into repo queries — _scope is applied in the repo layer, not just the route_.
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

## 7. Digital library and data-tools permissions

| Permission                       | Default access                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `library:resource:read`          | Teachers for assigned classes; students for assigned resources; Librarian/Admin/Principal as configured |
| `library:resource:create`        | Teacher, Librarian, Admin Staff                                                                         |
| `library:resource:update`        | Creator, Librarian or Admin Staff; Super Admin                                                          |
| `library:resource:publish`       | Librarian, Principal or delegated publisher                                                             |
| `library:resource:delete`        | Librarian/Admin Staff; soft-delete only, audited                                                        |
| `library:resource:assign`        | Teacher for own classes; Librarian/Admin Staff for broader scope                                        |
| `library:activity:read`          | Librarian/Principal/Admin Staff; aggregate activity by default                                          |
| `data-tools:import:create`       | Super Admin and authorized Admin Staff                                                                  |
| `data-tools:import:commit`       | Super Admin and authorized Admin Staff; separate from preview                                           |
| `data-tools:export:create`       | Role- and field-scoped; sensitive fields excluded by default                                            |
| `data-tools:job:read`            | Creator plus authorized administrators                                                                  |
| `data-tools:bulk-action:execute` | Explicit permission per action (e.g. student promotion)                                                 |

Class and section assignment is an authorization boundary, not merely a display filter. Students can only retrieve resources assigned to their current academic-year class/section or explicitly shared school-wide. Teachers can assign resources only within their effective `own-class` scope unless separately granted broader scope.

Bulk exports must apply the same row-level scopes as list APIs. Sensitive fields (Aadhaar, health, guardian details and internal remarks) are excluded unless the caller has the matching sensitive-read permission. Every import commit, export generation, bulk action, resource publish/archive and assignment change is audited.

## 8. Additional operations, privacy and academic permissions

| Permission family                                                      | Default scope / rule                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `diary:entry:read/write/publish`, `diary:entry:child-read/acknowledge` | Teacher `own-class`; parents `own-children` read only after publish                                                                                                                                                                                    |
| `communication:message:send`                                           | Principal and office (all): SMS / email messages to parents on the school's own accounts, DLT templates, delivery log (flag `communication.messages`)                                                                                                  |
| `communication:acknowledgement:record`                                 | Verified guardian for linked child; one acknowledgement per circular version/child                                                                                                                                                                     |
| `guardian:contact-correction:create`                                   | Verified guardian for linked child; approval required before master record changes                                                                                                                                                                     |
| `guardian:contact-correction:approve`                                  | Authorized Admin Staff / Principal; audited                                                                                                                                                                                                            |
| `guardian:pickup:manage`                                               | Verified guardian may request; school staff approves/validates; time-bound                                                                                                                                                                             |
| `exams:question:manage`, `exams:paper:build`                           | Teacher own subject/class; exam coordinator broader scope                                                                                                                                                                                              |
| `fees:cashbook:read/close/reopen`                                      | Read: principal, accountant. Close: each collector closes their own day (accountant, admin staff). Reopen and approve a cash difference: principal, reason required (built, fees slice 6)                                                              |
| `fees:adjustment:write`, `fees:adjustment:approve`                     | Accountant asks for one-off charges, reductions of raised dues and credit refunds; principal approves (not their own) (built, fees slices 13, 15 and 16: opening balance batches too; the accountant also gets Data tools import permissions for them) |
| `fees:child:pay`, `fees:gateway:manage`                                | Parent pays own children's fees online (own-children). Principal sets the school's gateway keys and convenience fee (built, fees slice 11)                                                                                                             |
| `fees:reconciliation:read/resolve`                                     | Read: principal, accountant. Resolve (upload statements, match, explain): accountant; audited, never changes what students owe (built, fees slice 17)                                                                                                  |
| `fees:waiver:approve`, `fees:dispute:manage`                           | Threshold-based approval; maker/checker where configured                                                                                                                                                                                               |
| `privacy:consent:read/record/withdraw`                                 | Authorized privacy/admin roles; guardian identity and child link verified                                                                                                                                                                              |
| `privacy:request:create/review/complete`                               | Guardian may request for linked child; designated privacy/admin role reviews and completes                                                                                                                                                             |
| `privacy:sensitive-access:read`                                        | Principal / designated privacy officer; audit of audit-log access                                                                                                                                                                                      |
| `visitors:gate-pass:read/create/approve`, `visitors:pickup:verify`     | Reception/security staff only; no broad teacher access by default                                                                                                                                                                                      |

Health, discipline, family restrictions and pickup authorisations require field-level checks, not merely access to the student profile. A circular read/acknowledgement must never be treated as consent for optional processing or public photography.
