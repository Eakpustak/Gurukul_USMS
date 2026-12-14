# Module: `health` — Health

- **Status:** Slice 1 done
- **Phase:** 7 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** campus
- **Depends on:** `students`, `academics`, `core.settings`, `core.rbac` · **Optional with:** —

## 1. Purpose

Each child's health record in one safe place: allergies, conditions, medicines, what to do in an emergency, and their doctor. The school nurse keeps it. Teachers and the office see only what they need in class: a short alert line and the emergency steps. Later slices add parents suggesting changes from the parent app, the sick-room (infirmary) visit log, vaccinations and yearly check-ups, and erasing the record 3 years after a child leaves.

## 2. Users & stories

- As the **school nurse**, I want to keep each child's allergies, conditions, medicines and doctor in one place, so I can act quickly and safely.
- As a **class or subject teacher**, I want to see which children in my class have a health alert and what to do in an emergency, without reading their whole medical history.
- As the **principal**, I want to see every record and know who opened which child's full record.

## 3. Scope

**In (slice 1, health profile):**

- One profile per child: **alert line** (≤ 140 characters, e.g. "Severe peanut allergy — EpiPen in school bag"), **in an emergency** (what to do, ≤ 500), allergies, conditions, regular medicines, food / diet needs, the family doctor's name and phone, and the nurse's **private notes** (≤ 1000). Blood group comes from the student record.
- The whole profile is **encrypted in the database** (AES-256-GCM with `SECRETS_KEY`, bound to the school, ADR-023). Only "has an alert" is stored in plain form, for lists.
- **Full profile:** the School nurse and the principal (`health:profile:read`); the nurse and principal edit it (`health:profile:manage`). Every opening of a full profile is written to the audit log as a sensitive access (`health.profile.view`). The change log records which fields changed, never what they say.
- **Alerts only:** the office (any child) and teachers (children in sections they teach or are class teacher of) see the alert line and the emergency steps (`health:alert:read`), never the rest.
- A **Health** panel on the student's profile (full or alerts only, as the viewer may) and a **Health alerts** page listing a section's children with alerts.
- New role **School nurse** (`school_nurse`): health records, students and classes to read, notices, events and the calendar.

**Out (later slices):** (2) parents see the profile in the parent app and suggest changes the nurse accepts; (3) sick-room visits with "Tell parents" (always when sent home); (4) daily erasure 3 years after the child leaves; (5) vaccinations and yearly check-ups. Not planned: diagnosis codes, prescriptions, a doctor's portal.

## 4. Screens

| Screen                            | Role(s)                                   | Notes                                                                                                                                               |
| --------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Health alerts (`/student-health`) | nurse, principal, office, teachers (own)  | Section picker (only the viewer's sections for teachers); children with an alert first, alert line and emergency steps; others listed as "No alert" |
| Health panel (student profile)    | nurse, principal (full); office, teachers | Full: every field, Edit (nurse, principal), last changed by / when. Alerts only: the alert line and emergency steps, or "No health alert".          |

The web path is `/student-health`, not `/health`: `/health` is the API's liveness check.

## 5. Data

`hlt_profiles`: `student_id` (unique per school), `sealed` (text: the profile as JSON sealed with `ctx.secrets`, school id as associated data), `has_alert` (boolean, for lists), `updated_by`, `created_at`, `updated_at`, `erased_at` (slice 4). `DELETE` revoked; RLS per school. The sealed JSON holds `alert`, `emergency`, `allergies`, `conditions`, `medicines`, `diet`, `doctorName`, `doctorPhone`, `notes` (each nullable).

## 6. API

| Endpoint                                 | Permission                                            | Notes                                                                                                                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/health/students/:studentId` | `health:alert:read` (full with `health:profile:read`) | `{ student, level: 'full' \| 'alert', alert, emergency, profile (full only), updatedAt, updatedBy, canEdit }`. 404 for an unknown child or one outside a teacher's sections. Full views are audited.        |
| `PUT /api/v1/health/students/:studentId` | `health:profile:manage`                               | The whole profile (blank fields cleared). Audited with the changed field names only.                                                                                                                        |
| `GET /api/v1/health/alerts?sectionId=`   | `health:alert:read`                                   | `{ sections, sectionId, students[] }` for the current year: sections the viewer may pick, then the section's children with their alert line and emergency steps. 404 for a section outside a teacher's own. |

## 7. Permissions

| Permission              | Meaning                                          | Default roles                                               |
| ----------------------- | ------------------------------------------------ | ----------------------------------------------------------- |
| `health:profile:read`   | See a child's whole health profile (audited)     | School nurse, principal                                     |
| `health:profile:manage` | Change a child's health profile                  | School nurse, principal                                     |
| `health:alert:read`     | See children's health alerts and emergency steps | School nurse, principal, office (all); teachers (own class) |

## 8. Events

**Publishes:** none. **Subscribes:** none.

## 9. Flags & settings

| Flag/Setting | Default | Meaning                                |
| ------------ | ------- | -------------------------------------- |
| module       | off     | The school turns Health on in Modules. |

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
- [x] Parents can't read any of it (yet).

## 13. Risks / open questions

Decided 2026-12-14 by the product owner:

1. **Who sees:** a new **School nurse** role and the principal see the whole profile. The office and the child's class and subject teachers see only an alert line and the emergency steps. Every full view goes in the sensitive-access (audit) log.
2. **Parents (slice 2):** parents see the profile in the parent app and suggest changes; the nurse accepts each suggestion before it changes the record (like correction requests).
3. **Sick-room visits (slice 3):** the visit log has a **Tell parents** tick; when ticked, parents get an in-app notice with the complaint and what was done. A visit that ends with the child **sent home** always tells them.
4. **Storage and retention:** conditions, medicines and notes are encrypted in the database with the secrets key; a daily job (slice 4) erases them 3 years after the child leaves, like the visitors' erasure.

## 14. Changelog

- 0.1.0 — slice 1: health profile (sealed), School nurse role, alerts for teachers and office, sensitive-access audit.
