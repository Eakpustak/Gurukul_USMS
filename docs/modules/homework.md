# Module: `homework` — Homework

- **Status:** Beta (slice 2)
- **Phase:** 5 · **Version:** 0.2.0
- **Group:** academics
- **Depends on:** `academics`, `students`, `staff`, `core.settings`, `core.files`, `core.notifications`, `core.rbac`

## 1. Purpose

Teachers set homework for a section and subject, and parents see it in the parent app the moment it is set. Later slices add handing in from the parent app (text and photos / PDF), the teacher's review with remarks, and closing a homework.

## 2. Users & stories

- As a **subject teacher**, I want to set homework for my subject in my sections, so that every parent knows what is due and when.
- As a **class teacher**, I want to set homework for any subject of my own section (for example when covering a lesson).
- As the **office / principal**, I want to see and set homework in any section.
- As a **parent**, I want to see my child's homework and when it is due, and be told when new homework is set.
- As a **parent**, I want to hand in my child's work from my phone (a written answer and photos of the notebook), so the teacher has it even when the notebook stays at home.
- As a **teacher**, I want to see who in the section has handed in, and who handed in late.

## 3. Scope

**In (slice 1):** set, change and remove homework (title, details, due date) for one section and subject of the current academic year; list a section's homework by due date; tell the section's parents in the app when it is set; parent Homework card (child switcher) with what's due and recent work.
**In (slice 2):** a parent hands in for their child: a written answer and up to 5 photos / PDFs (10 MB each), kept as a draft until **Hand in**; then it is final for the parent and **Late** when handed in on a day after the due date. Staff see each homework's hand-ins (handed in, late, not yet) with the work; each homework shows how many have handed in.
**Next slice:** (3) teacher review with a remark per child (and sending work back to redo), close a homework to stop hand-ins, teacher attachments on homework. **Out (for now):** quizzes, a study material library, a student login, reminders before the due date.

## 4. Screens

| Screen               | Role(s)                                   | Notes                                                                                          |
| -------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Homework `/homework` | teacher, class teacher, office, principal | Section picker (only those you can see), list by due date, Set homework                        |
| Hand-ins dialog      | teacher, class teacher, office, principal | From a homework's hand-in count: roll list with Handed in / Late / Not yet, answer and files   |
| Parent Homework card | parent                                    | On `/family`: due soon first, then the last 14 days, each with its hand-in status              |
| Parent hand-in sheet | parent                                    | Tap a homework: details, answer box, Add photos or a PDF (photos shrunk on the phone), Hand in |

## 5. Data

`hw_assignments` (school_id + RLS): `academic_year_id`, `section_id`, `subject_id`, `title` (≤ 120), `details` (≤ 4000, optional), `set_on` (date, IST day it was set), `due_on` (date, ≥ `set_on`), `set_by` (user), `status` (`active` / `removed`), timestamps. Index (`section_id`, `due_on`). Removing keeps the row (`removed`), so the audit trail and later hand-ins stay explainable.

`hw_hand_ins` (slice 2, school_id + RLS): `homework_id` → `hw_assignments`, `student_id` → `students`, `text` (≤ 4000, never audited), `status` (`draft` / `handed_in`; `handed_in_at` set exactly when handed in), `handed_in_by`, `late`, `created_by`, timestamps. Unique (`homework_id`, `student_id`). `hw_hand_in_files`: `hand_in_id`, `file_id` (core.files, unique, no FK), `file_name`, `mime` (PDF / JPEG / PNG / WebP), `size` (≤ 10 MB). Files are stored with owner `homework_hand_in`; removing one from a draft retires it in core.files.

## 6. API

| Method | Path                                               | Permission                     | Notes                                                                                             |
| ------ | -------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------- |
| GET    | `/api/v1/homework/options`                         | `homework:homework:read`       | Sections (and subjects per section) you may see, and those you may set                            |
| GET    | `/api/v1/homework?sectionId=`                      | `homework:homework:read`       | A section's active homework, latest due first (`from`, `to` optional)                             |
| POST   | `/api/v1/homework`                                 | `homework:homework:manage`     | `{ sectionId, subjectId, title, details?, dueOn }`; tells parents                                 |
| PATCH  | `/api/v1/homework/:id`                             | `homework:homework:manage`     | Title, details, due date; parents aren't told again                                               |
| DELETE | `/api/v1/homework/:id`                             | `homework:homework:manage`     | Marks it removed                                                                                  |
| GET    | `/api/v1/homework/children/:studentId`             | `homework:homework:child-read` | A parent's child's homework: due today or later, plus the last 14 days, each with `handIn` status |
| GET    | `/api/v1/homework/:id/hand-ins`                    | `homework:homework:read`       | Slice 2. The section's roll with each child's handed-in work (drafts count as not yet) and counts |
| GET    | `/api/v1/homework/children/:studentId/:homeworkId` | `homework:homework:child-read` | One homework with the child's hand-in so far                                                      |
| PUT    | `…/children/:studentId/:homeworkId/hand-in`        | `homework:hand-in:submit`      | `{ text }` on a draft                                                                             |
| POST   | `…/hand-in/files`                                  | `homework:hand-in:submit`      | `{ fileName, file }` base64, PDF / JPG / PNG ≤ 10 MB, up to 5                                     |
| DELETE | `…/hand-in/files/:fileId`                          | `homework:hand-in:submit`      | From a draft only                                                                                 |
| POST   | `…/hand-in/submit`                                 | `homework:hand-in:submit`      | Needs text or a file; final; `late` when the IST day is after the due date                        |

Errors: `403` outside your sections / subjects, `400` due date before today or the subject isn't taught in that class, `404` not found or removed (also a child not in the homework's section now, or not your child). Hand-ins: `409` already handed in, `400` nothing to hand in, a sixth file, or not a photo / PDF.

## 7. Permissions

- `homework:homework:read` — see homework. Principal, Admin Staff: all. Teacher, Class Teacher: own class (sections they teach a subject in, or are class teacher of).
- `homework:homework:manage` — set, change, remove. Principal, Admin Staff: all. Teacher: own class = their own subject in their own sections. Class Teacher: own class = any subject of their own section.
- `homework:homework:child-read` — Parent: own children.
- `homework:hand-in:submit` — Parent: own children (slice 2). Staff see hand-ins with `homework:homework:read` for the sections they can see.

## 8. Events

**Publishes:** none. **Subscribes:** none. Parents are told with `notify(tx, …)` in the same transaction.

## 9. Flags & settings

| Flag/Setting        | Default | Meaning                            |
| ------------------- | ------- | ---------------------------------- |
| (module) `homework` | off     | The school turns it on in Modules. |

## 10. Jobs / integrations

None. Hand-in files go through core.files (sniffed type, size cap raised to 10 MB for this use only, signed 5-minute links).

## 11. Dashboard widgets & ⌘K commands

⌘K "Homework". Widgets later (teacher "Homework due", parent card is on `/family`).

## 12. Acceptance criteria

- [x] A subject teacher sets homework for their subject in their section; another subject or section is refused (403).
- [x] A class teacher sets homework for any subject of their own section.
- [x] Parents of that section (and nobody else) are told in the app and see it on the Homework card; a parent can't read another child's homework.
- [x] Due date can't be before today; changing or removing is audited; removed homework disappears for parents.
- [x] Toggle contract: off → `403 MODULE_DISABLED`.
- [x] Slice 2: a parent drafts an answer and up to 5 photos / PDFs for their own child only; other files and a sixth are refused; drafts aren't shown to staff.
- [x] Handing in is final (409 after); after the due date it is Late; the teacher of that section sees it with counts, another section's class teacher can't; the answer text is never audited.

## 13. Rules decided (product owner, 2026-12-07)

1. **Who sets homework:** the subject teacher, for their own subject in their own sections (as for marks entry); the class teacher, for any subject of their own section; the office and principal, anywhere.
2. **Handing in (slice 2):** students have no logins, so a parent hands in from the parent app: text and/or photos or a PDF, up to 5 files of 10 MB each. The teacher sees who handed in, reviews each and adds a remark.
3. **Late work:** handing in after the due date is allowed and shown as **Late**; the teacher can close a homework to stop further hand-ins.
4. **Telling parents:** an in-app notification to the section's parents when homework is set, and a Homework card. No reminder before the due date for now.

Open: whether a change of due date should tell parents again (slice 1: no).

Slice 2 choices (within the rules above; change if the product owner prefers otherwise):

5. A hand-in is a **draft** until the parent presses **Hand in**; drafts aren't shown to teachers. After handing in it can't be changed by the parent (slice 3 lets the teacher send it back to redo).
6. **Late** = handed in on an IST day after the due date. Due today and handed in today is on time.
7. Only the child's **current section** can hand in (a child who moved sections sees the new section's homework). Work already handed in stays on the old homework's list.
8. Photos are shrunk on the phone to 2000 px and re-encoded as JPEG (removes camera location data); PDFs go as they are. Teachers aren't notified per hand-in.
9. Teacher attachments on homework moved to slice 3.

## 14. Changelog

- 0.2.0 — slice 2: parents hand in an answer and up to 5 photos / PDFs (draft → Hand in, Late after the due date); staff hand-in list with counts.
- 0.1.0 — slice 1: set / change / remove homework per section and subject, parents told and see it on a Homework card.
