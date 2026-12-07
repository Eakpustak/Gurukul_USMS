# Module: `homework` — Homework

- **Status:** Beta (slice 1)
- **Phase:** 5 · **Version:** 0.1.0
- **Group:** academics
- **Depends on:** `academics`, `students`, `staff`, `core.settings`, `core.notifications`, `core.rbac`

## 1. Purpose

Teachers set homework for a section and subject, and parents see it in the parent app the moment it is set. Later slices add handing in from the parent app (text and photos / PDF), the teacher's review with remarks, and closing a homework.

## 2. Users & stories

- As a **subject teacher**, I want to set homework for my subject in my sections, so that every parent knows what is due and when.
- As a **class teacher**, I want to set homework for any subject of my own section (for example when covering a lesson).
- As the **office / principal**, I want to see and set homework in any section.
- As a **parent**, I want to see my child's homework and when it is due, and be told when new homework is set.

## 3. Scope

**In (slice 1):** set, change and remove homework (title, details, due date) for one section and subject of the current academic year; list a section's homework by due date; tell the section's parents in the app when it is set; parent Homework card (child switcher) with what's due and recent work.
**Next slices:** (2) parents hand in text and up to 5 photos / PDFs, late ones marked Late; teacher attachments. (3) teacher review with a remark per child, close a homework to stop hand-ins. **Out (for now):** quizzes, a study material library, a student login, reminders before the due date.

## 4. Screens

| Screen               | Role(s)                                   | Notes                                                                   |
| -------------------- | ----------------------------------------- | ----------------------------------------------------------------------- |
| Homework `/homework` | teacher, class teacher, office, principal | Section picker (only those you can see), list by due date, Set homework |
| Parent Homework card | parent                                    | On `/family`: due soon first, then the last 14 days                     |

## 5. Data

`hw_assignments` (school_id + RLS): `academic_year_id`, `section_id`, `subject_id`, `title` (≤ 120), `details` (≤ 4000, optional), `set_on` (date, IST day it was set), `due_on` (date, ≥ `set_on`), `set_by` (user), `status` (`active` / `removed`), timestamps. Index (`section_id`, `due_on`). Removing keeps the row (`removed`), so the audit trail and later hand-ins stay explainable.

## 6. API

| Method | Path                                   | Permission                     | Notes                                                                  |
| ------ | -------------------------------------- | ------------------------------ | ---------------------------------------------------------------------- |
| GET    | `/api/v1/homework/options`             | `homework:homework:read`       | Sections (and subjects per section) you may see, and those you may set |
| GET    | `/api/v1/homework?sectionId=`          | `homework:homework:read`       | A section's active homework, latest due first (`from`, `to` optional)  |
| POST   | `/api/v1/homework`                     | `homework:homework:manage`     | `{ sectionId, subjectId, title, details?, dueOn }`; tells parents      |
| PATCH  | `/api/v1/homework/:id`                 | `homework:homework:manage`     | Title, details, due date; parents aren't told again                    |
| DELETE | `/api/v1/homework/:id`                 | `homework:homework:manage`     | Marks it removed                                                       |
| GET    | `/api/v1/homework/children/:studentId` | `homework:homework:child-read` | A parent's child's homework: due today or later, plus the last 14 days |

Errors: `403` outside your sections / subjects, `400` due date before today or the subject isn't taught in that class, `404` not found or removed.

## 7. Permissions

- `homework:homework:read` — see homework. Principal, Admin Staff: all. Teacher, Class Teacher: own class (sections they teach a subject in, or are class teacher of).
- `homework:homework:manage` — set, change, remove. Principal, Admin Staff: all. Teacher: own class = their own subject in their own sections. Class Teacher: own class = any subject of their own section.
- `homework:homework:child-read` — Parent: own children.

## 8. Events

**Publishes:** none. **Subscribes:** none. Parents are told with `notify(tx, …)` in the same transaction.

## 9. Flags & settings

| Flag/Setting        | Default | Meaning                            |
| ------------------- | ------- | ---------------------------------- |
| (module) `homework` | off     | The school turns it on in Modules. |

## 10. Jobs / integrations

None in slice 1.

## 11. Dashboard widgets & ⌘K commands

⌘K "Homework". Widgets later (teacher "Homework due", parent card is on `/family`).

## 12. Acceptance criteria

- [x] A subject teacher sets homework for their subject in their section; another subject or section is refused (403).
- [x] A class teacher sets homework for any subject of their own section.
- [x] Parents of that section (and nobody else) are told in the app and see it on the Homework card; a parent can't read another child's homework.
- [x] Due date can't be before today; changing or removing is audited; removed homework disappears for parents.
- [x] Toggle contract: off → `403 MODULE_DISABLED`.

## 13. Rules decided (product owner, 2026-12-07)

1. **Who sets homework:** the subject teacher, for their own subject in their own sections (as for marks entry); the class teacher, for any subject of their own section; the office and principal, anywhere.
2. **Handing in (slice 2):** students have no logins, so a parent hands in from the parent app: text and/or photos or a PDF, up to 5 files of 10 MB each. The teacher sees who handed in, reviews each and adds a remark.
3. **Late work:** handing in after the due date is allowed and shown as **Late**; the teacher can close a homework to stop further hand-ins.
4. **Telling parents:** an in-app notification to the section's parents when homework is set, and a Homework card. No reminder before the due date for now.

Open: whether a change of due date should tell parents again (slice 1: no).

## 14. Changelog

- 0.1.0 — slice 1: set / change / remove homework per section and subject, parents told and see it on a Homework card.
