# Module: `admissions` — Admissions

- **Status:** In progress (slice 1)
- **Phase:** 6 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** lifecycle
- **Depends on:** `academics`, `students`, `core.settings`, `core.notifications`, `core.rbac` · **Optional with:** `fees` (later slices)

## 1. Purpose

Run the new session's admissions inside the app instead of a register and a spreadsheet. Every enquiry and application for the coming year is recorded once, moves through the school's stages, and is visible by class. Later slices add seats per class, the public form, form and admission fees, and turning an admitted child into a student without typing them in again.

## 2. Users & stories

- As the **office**, I want to note an enquiry from a walk-in or a phone call (child, class wanted, parent's number), so that nobody is forgotten.
- As the **office**, I want to move an application along (applied, test, offered, waitlisted, rejected, withdrawn) with a note, so that everyone sees where it stands.
- As the **principal**, I want to see how many applications each class has at each stage, so that I can plan the new session.

## 3. Scope

**In (slice 1, office register):**

- **Applications** for an academic year and one of that year's classes: the child (name, date of birth, gender, previous school), one parent or guardian (name, relation, mobile, email), where it came from (walk-in, phone, online later), a note.
- Each gets a number per year, **A-0001** onwards.
- **Stages**: Enquiry → Applied → Test / interview → Offered, or Waitlisted, Rejected, Withdrawn (see §13 (5)). Each move can carry a note. Admitted comes with turning an application into a student (slice 3).
- **Register**: year picker, counts per stage, filter by stage and class, search by name, number or mobile; open one to edit it or move it.
- Office and principal only. Every create, edit and move is audited (no child or parent names in the audit detail).

**Out (for now):** seats per class and the principal's override (slice 2), turning an application into a student and Admitted (slice 3), the public form with a mobile code and consent (slice 4), the form fee and the admission fee (slice 5), the test stage switched on per class (slice 2), notifications to parents, documents and photos, interviews scheduling, reports.

## 4. Screens

| Screen                     | Role(s)                                           | Notes                                                                                                                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admissions (`/admissions`) | `admissions:application:read` (principal, office) | Year picker (current and later years). Stage tabs with counts (All, Enquiry, Applied, Test / interview, Offered, Waitlisted, Rejected, Withdrawn). Class filter, search. Table: number, child, class, parent and mobile, stage, last moved. **New enquiry** (`admissions:application:write`). |
| Application sheet          | read; edit and moves with write                   | Details form; stage buttons for the moves allowed from where it is (§13 (5)), each with an optional note; when and who last moved it.                                                                                                                                                         |

## 5. Data

- **`adm_applications`** (RLS): `id`, `school_id`, `year_id` → `academic_years`, `class_id` → `classes` (of that year), `seq` (unique per school and year), `stage` (enquiry | applied | test | offered | waitlisted | rejected | withdrawn; DB check), `source` (walk_in | phone | online), child `first_name`, `last_name`, `dob`, `gender`, `previous_school`, parent `guardian_name`, `guardian_relation`, `guardian_phone` (10 digits), `guardian_email`, `note`, `stage_note`, `stage_changed_at`, `stage_changed_by`, `created_by`, `updated_by`, timestamps. Child and parent fields are `@pii`. Indexes (school, year, stage), (school, year, class).

## 6. API

| Method & path                                                | Permission | Notes                                                                                   |
| ------------------------------------------------------------ | ---------- | --------------------------------------------------------------------------------------- |
| `GET /api/v1/admissions/options`                             | read       | Years from the current one on, each with its classes. Toggle-contract probe.            |
| `GET /api/v1/admissions/applications?yearId&stage&classId&q` | read       | `{ data: Application[], counts: { all, enquiry, … } }`; counts ignore the stage filter. |
| `POST /api/v1/admissions/applications`                       | write      | `ApplicationInput` → 201 `Application`. Starts at Enquiry or Applied.                   |
| `PATCH /api/v1/admissions/applications/:id`                  | write      | Details only (not the stage, year or number).                                           |
| `POST /api/v1/admissions/applications/:id/stage`             | write      | `{ stage, note? }`; 409 when the move isn't allowed from where it is.                   |

## 7. Permissions

`admissions:application:read` and `admissions:application:write`: principal and office (`admin_staff`). Super Admin has all. Teachers, accountants and parents have none.

## 8. Events

None yet. Slice 3 publishes `admissions.application.admitted` when a student is made from an application.

## 9. Flags & settings

The module is off until the school turns it on. No settings yet (stages and seats per class come in slice 2).

## 10. Jobs / integrations

None.

## 11. Dashboard widgets & ⌘K commands

⌘K "Admissions" opens the register (nav). Widgets later.

## 12. Acceptance criteria

- The office records an enquiry for a class of next year; it gets the next number and shows under Enquiry with the counts updated.
- Moves follow §13 (5); a move that isn't allowed is refused and changes nothing.
- A teacher or parent can't see or change applications; another school's applications are never visible.
- The audit log has each create, edit and move without names or numbers.

## 13. Rules decided (product owner, 2026-12-11)

1. **Applying:** a **public online form** per school (a link or QR code; the parent's mobile verified by a code; a consent tick) **and** the office entering walk-ins and calls. The school switches the public form on.
2. **Stages chosen by the school:** Enquiry → Applied → (Test / interview, which the school turns on per class) → Offered → Admitted, or Waitlisted, Rejected, Withdrawn.
3. **Seats per class:** an offer beyond a class's seats for the year is **blocked unless the principal approves**; the rest go on the waitlist.
4. **Fees:** an optional **form fee** paid when applying (at the counter, or online on the public form through the school's payment gateway), and the **admission fee raised as a due** when the child is admitted (the fee rules in `fees.md §13`).

Applied in slice 1 (2026-12-11):

5. Moves: Enquiry → Applied, Rejected, Withdrawn · Applied → Test / interview, Offered, Waitlisted, Rejected, Withdrawn · Test / interview → Offered, Waitlisted, Rejected, Withdrawn · Waitlisted → Offered, Rejected, Withdrawn · Offered → Waitlisted, Withdrawn · Rejected and Withdrawn → Applied (reopened, with a note). Admitted only by making the student (slice 3).
6. Applications are for a year from the current one on and a class of that year, so next year's classes must exist (year rollover) before taking applications for them.
7. Numbers run per school and year from A-0001 and never change.

## 14. Changelog

- 0.1.0 — slice 1: office register of enquiries and applications per year and class, stages with notes, counts per stage, audited.
