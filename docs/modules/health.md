# Module: `health` — Health

- **Status:** Slices 1–2 done
- **Phase:** 7 · **Owner:** EakPustak · **Version:** 0.2.0
- **Group:** campus
- **Depends on:** `students`, `academics`, `core.settings`, `core.rbac`, `core.notifications` · **Optional with:** —

## 1. Purpose

Each child's health record in one safe place: allergies, conditions, medicines, what to do in an emergency, and their doctor. The school nurse keeps it. Teachers and the office see only what they need in class: a short alert line and the emergency steps. Later slices add parents suggesting changes from the parent app, the sick-room (infirmary) visit log, vaccinations and yearly check-ups, and erasing the record 3 years after a child leaves.

## 2. Users & stories

- As the **school nurse**, I want to keep each child's allergies, conditions, medicines and doctor in one place, so I can act quickly and safely.
- As a **class or subject teacher**, I want to see which children in my class have a health alert and what to do in an emergency, without reading their whole medical history.
- As the **principal**, I want to see every record and know who opened which child's full record.
- As a **parent**, I want to see what the school knows about my child's health and tell the nurse when something changes, so the school acts on the right information.

## 3. Scope

**In (slice 1, health profile):**

- One profile per child: **alert line** (≤ 140 characters, e.g. "Severe peanut allergy — EpiPen in school bag"), **in an emergency** (what to do, ≤ 500), allergies, conditions, regular medicines, food / diet needs, the family doctor's name and phone, and the nurse's **private notes** (≤ 1000). Blood group comes from the student record.
- The whole profile is **encrypted in the database** (AES-256-GCM with `SECRETS_KEY`, bound to the school, ADR-023). Only "has an alert" is stored in plain form, for lists.
- **Full profile:** the School nurse and the principal (`health:profile:read`); the nurse and principal edit it (`health:profile:manage`). Every opening of a full profile is written to the audit log as a sensitive access (`health.profile.view`). The change log records which fields changed, never what they say.
- **Alerts only:** the office (any child) and teachers (children in sections they teach or are class teacher of) see the alert line and the emergency steps (`health:alert:read`), never the rest.
- A **Health** panel on the student's profile (full or alerts only, as the viewer may) and a **Health alerts** page listing a section's children with alerts.
- New role **School nurse** (`school_nurse`): health records, students and classes to read, notices, events and the calendar.

**In (slice 2, parents suggest changes; flag `health.parent_view`, off by default):**

- A **Health** card for each child in the parent app: the alert line, emergency steps, allergies, conditions, medicines, diet and family doctor. Never the nurse's notes.
- **Suggest a change:** the parent edits those fields and adds a note for the nurse (≤ 300). Only the fields they changed are kept, sealed like the profile. A child has at most one waiting suggestion (from any guardian); the parent who sent it can withdraw it while it waits.
- The nurse and principal (`health:suggestion:review`) are told in the app. **Parent suggestions** lists waiting ones (and the last 30 days' decisions); opening one shows **now** and **suggested** for each changed field, and is logged like opening a whole profile.
- **Accept** writes only the changed fields into the profile (the nurse's notes and other fields stay); **Decline** needs a reason (3–200) the parents see, e.g. "Please send the doctor's letter". The child's parents with the app are told either way. The Health panel shows "Parents suggested changes" with a link while one waits.

**Out (later slices):** (3) sick-room visits with "Tell parents" (always when sent home); (4) daily erasure 3 years after the child leaves; (5) vaccinations and yearly check-ups. Not planned: diagnosis codes, prescriptions, a doctor's portal.

## 4. Screens

| Screen                                             | Role(s)                                   | Notes                                                                                                                                               |
| -------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Health alerts (`/student-health`)                  | nurse, principal, office, teachers (own)  | Section picker (only the viewer's sections for teachers); children with an alert first, alert line and emergency steps; others listed as "No alert" |
| Health panel (student profile)                     | nurse, principal (full); office, teachers | Full: every field, Edit (nurse, principal), last changed by / when. Alerts only: the alert line and emergency steps, or "No health alert".          |
| Parent suggestions (`/student-health/suggestions`) | nurse, principal                          | Waiting first, then decided in the last 30 days; Review dialog with now / suggested per field, Accept, Decline with a reason                        |
| Health card (parent app)                           | parents (own children, flag)              | The profile without nurse's notes; Suggest a change; waiting / accepted / declined with the reason; Withdraw                                        |

The web path is `/student-health`, not `/health`: `/health` is the API's liveness check.

## 5. Data

`hlt_profiles`: `student_id` (unique per school), `sealed` (text: the profile as JSON sealed with `ctx.secrets`, school id as associated data), `has_alert` (boolean, for lists), `updated_by`, `created_at`, `updated_at`, `erased_at` (slice 4). `DELETE` revoked; RLS per school. The sealed JSON holds `alert`, `emergency`, `allergies`, `conditions`, `medicines`, `diet`, `doctorName`, `doctorPhone`, `notes` (each nullable).

`hlt_suggestions` (slice 2): `student_id`, `sealed` (JSON: only the fields the parent changed, and their `note`), `fields` (text[] of the changed field names, plain, for lists), `status` (`pending` | `accepted` | `declined` | `withdrawn`), `asked_by`, `decided_by`, `decided_at` (set unless pending), `decline_reason` (3–200, needed when declined), timestamps. One pending per school + student (partial unique). `DELETE` revoked; RLS.

## 6. API

| Endpoint                                                                 | Permission                                                     | Notes                                                                                                                                                                                                       |
| ------------------------------------------------------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/health/students/:studentId`                                 | `health:alert:read` (full with `health:profile:read`)          | `{ student, level: 'full' \| 'alert', alert, emergency, profile (full only), updatedAt, updatedBy, canEdit }`. 404 for an unknown child or one outside a teacher's sections. Full views are audited.        |
| `PUT /api/v1/health/students/:studentId`                                 | `health:profile:manage`                                        | The whole profile (blank fields cleared). Audited with the changed field names only.                                                                                                                        |
| `GET /api/v1/health/children/:studentId`                                 | `health:child:read` (own children, flag)                       | `{ student, profile (no notes), suggestion }`: the latest suggestion (any status) or null. 403 while the flag is off; 404 not their child.                                                                  |
| `POST /api/v1/health/children/:studentId/suggestions`                    | `health:suggestion:create` (own children, flag)                | The parent's version of the fields + `note`; 409 `pending` while one waits, 409 `unchanged` when nothing differs. Reviewers told. 201.                                                                      |
| `POST /api/v1/health/children/:studentId/suggestions/:id/withdraw`       | `health:suggestion:create`                                     | Only the parent who sent it, while pending.                                                                                                                                                                 |
| `GET /api/v1/health/suggestions`                                         | `health:suggestion:review`                                     | `{ pending[], decided[] }` (decided in the last 30 days): child, class, changed field names, asked by / at, status, reason. No content.                                                                     |
| `GET /api/v1/health/suggestions/:id`                                     | `health:suggestion:review`                                     | Per changed field `{ field, now, suggested }` and the note. Audited as `health.profile.view`.                                                                                                               |
| `POST /api/v1/health/suggestions/:id/accept` · `/decline` (`{ reason }`) | `health:suggestion:review` + `health:profile:manage` to accept | 409 once decided. Accept writes the changed fields (audited with field names); parents told.                                                                                                                |
| `GET /api/v1/health/alerts?sectionId=`                                   | `health:alert:read`                                            | `{ sections, sectionId, students[] }` for the current year: sections the viewer may pick, then the section's children with their alert line and emergency steps. 404 for a section outside a teacher's own. |

## 7. Permissions

| Permission                 | Meaning                                          | Default roles                                               |
| -------------------------- | ------------------------------------------------ | ----------------------------------------------------------- |
| `health:profile:read`      | See a child's whole health profile (audited)     | School nurse, principal                                     |
| `health:profile:manage`    | Change a child's health profile                  | School nurse, principal                                     |
| `health:alert:read`        | See children's health alerts and emergency steps | School nurse, principal, office (all); teachers (own class) |
| `health:suggestion:review` | See and decide parents' suggested changes        | School nurse, principal                                     |
| `health:child:read`        | See their child's health card (no nurse's notes) | Parent (own children)                                       |
| `health:suggestion:create` | Suggest changes to their child's health record   | Parent (own children)                                       |

## 8. Events

**Publishes:** none. In-app notices: `health.suggestion.asked` (reviewers), `health.suggestion.accepted|declined` (the child's parents). **Subscribes:** none.

## 9. Flags & settings

| Flag/Setting         | Default | Meaning                                                                 |
| -------------------- | ------- | ----------------------------------------------------------------------- |
| module               | off     | The school turns Health on in Modules.                                  |
| `health.parent_view` | off     | Parents see their children's health card and suggest changes (slice 2). |

Needs `SECRETS_KEY` in production; without it saving a profile answers 503.

## 10. Jobs / integrations

None yet (erasure in slice 4).

## 11. Dashboard widgets & ⌘K commands

⌘K: **Health alerts**.

## 12. Acceptance criteria

- [x] The nurse saves a profile; the database holds it only in sealed form.
- [x] The nurse and principal see the whole profile, and each view is in the audit log; the office and teachers see only the alert line and emergency steps.
- [x] A teacher sees alerts only for children in their own sections; others are 404.
- [x] The alerts page lists a section's children with alerts first.
- [x] Parents can't read any of it while `health.parent_view` is off; with it on they see their own children's card without the nurse's notes.
- [x] A parent suggests a change; the nurse sees now / suggested, accepts (only those fields change) or declines with a reason; parents are told; one waiting suggestion per child.

## 13. Risks / open questions

Decided 2026-12-14 by the product owner:

1. **Who sees:** a new **School nurse** role and the principal see the whole profile. The office and the child's class and subject teachers see only an alert line and the emergency steps. Every full view goes in the sensitive-access (audit) log.
2. **Parents (slice 2):** parents see the profile in the parent app and suggest changes; the nurse accepts each suggestion before it changes the record (like correction requests).
3. **Sick-room visits (slice 3):** the visit log has a **Tell parents** tick; when ticked, parents get an in-app notice with the complaint and what was done. A visit that ends with the child **sent home** always tells them.
4. **Storage and retention:** conditions, medicines and notes are encrypted in the database with the secrets key; a daily job (slice 4) erases them 3 years after the child leaves, like the visitors' erasure.

Chosen with slice 2 (2026-12-14), within (2):

5. Parents see everything except the nurse's notes, behind the school's switch `health.parent_view` (off until the school is ready).
6. A suggestion keeps only the fields the parent changed, so accepting never undoes the nurse's later edits; one waiting suggestion per child; the sender can withdraw it.
7. Opening a suggestion shows the current values, so it is logged like opening the whole profile. Accepting needs `health:profile:manage` too.
8. A decline needs a reason the parents see.

## 14. Changelog

- 0.2.0 — slice 2: parents' Health card and suggested changes the nurse accepts or declines (flag `health.parent_view`).
- 0.1.0 — slice 1: health profile (sealed), School nurse role, alerts for teachers and office, sensitive-access audit.
