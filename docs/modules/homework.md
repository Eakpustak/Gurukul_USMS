# Module: `homework` — Homework

- **Status:** Beta (slice 4)
- **Phase:** 5 · **Version:** 0.4.0
- **Group:** academics
- **Depends on:** `academics`, `students`, `staff`, `core.settings`, `core.files`, `core.notifications`, `core.rbac` · **Optional with:** `library` (linked material, while it is on)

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
**In (slice 3):** whoever may manage a homework reviews each hand-in with a mark (**Well done / Good / Needs work**) and an optional remark, or **sends it back** to redo with a note (a draft again for the parent); the child's parents are told in the app either way. A homework can be **closed** to new hand-ins and redos, and reopened. Teachers attach up to 5 worksheets / photos (10 MB each) that parents can open.
**In (slice 4):** while the Library module is on, whoever may manage a homework links up to 5 **published library items** of the same academic year (files or web links); parents of the homework's section open them from the homework, whoever the library item was made for. View only is kept (no download for parents). Archived items disappear for parents and show as archived to staff until unlinked. With the Library module off, links are hidden and can't be added; they come back when it is turned on again.

## 4. Screens

The page opens on the section in the address, else the one last chosen on this device (shared by Diary and Homework, `lib/section.ts`), else the first.

| Screen               | Role(s)                                   | Notes                                                                                          |
| -------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Homework `/homework` | teacher, class teacher, office, principal | Section picker (only those you can see), list by due date, Set homework                        |
| Hand-ins dialog      | teacher, class teacher, office, principal | From a homework's hand-in count: roll list with Handed in / Late / Not yet, answer and files   |
| Parent Homework card | parent                                    | On `/family`: due soon first, then the last 14 days, each with its hand-in status              |
| Review (in Hand-ins) | teacher, class teacher, office, principal | Remark box, Well done / Good / Needs work, Send back with a note                               |
| Editor extras        | teacher, class teacher, office, principal | Changing a homework: Attachments, From the library (search + Link), Close to hand-ins / Reopen |
| Parent hand-in sheet | parent                                    | Tap a homework: details, files, library items, answer box, Add photos or a PDF, Hand in        |

## 5. Data

`hw_assignments` (school_id + RLS): `academic_year_id`, `section_id`, `subject_id`, `title` (≤ 120), `details` (≤ 4000, optional), `set_on` (date, IST day it was set), `due_on` (date, ≥ `set_on`), `set_by` (user), `status` (`active` / `removed`), timestamps. Index (`section_id`, `due_on`). Removing keeps the row (`removed`), so the audit trail and later hand-ins stay explainable.

`hw_hand_ins` (slice 2, school_id + RLS): `homework_id` → `hw_assignments`, `student_id` → `students`, `text` (≤ 4000, never audited), `status` (`draft` / `handed_in`; `handed_in_at` set exactly when handed in), `handed_in_by`, `late`, `created_by`, timestamps. Unique (`homework_id`, `student_id`). `hw_hand_in_files`: `hand_in_id`, `file_id` (core.files, unique, no FK), `file_name`, `mime` (PDF / JPEG / PNG / WebP), `size` (≤ 10 MB). Files are stored with owner `homework_hand_in`; removing one from a draft retires it in core.files.

Slice 3 (migration `homework_review`): `hw_assignments` gains `closed_at`, `closed_by`. `hw_hand_ins` gains `review_mark` (`well_done` / `good` / `needs_work`), `review_remark` (≤ 500, never audited), `reviewed_at`, `reviewed_by` (set exactly when `status` = `reviewed`), and `return_note` (≤ 300, never audited), `returned_at`, `returned_by` for the last send-back. `hw_assignment_files`: `homework_id`, `file_id` (core.files, owner `homework`), `file_name`, `mime`, `size` (≤ 10 MB), `created_by`; RLS.

Slice 4 (migration `homework_library_links`): `hw_assignment_resources` (school_id + RLS): `homework_id` → `hw_assignments`, `resource_id` (library `lib_resources`, no FK: not shared kernel), `created_by`, `created_at`. Unique (`homework_id`, `resource_id`). The library item's title, file and status are read through the library public API (`linkableResource`, `linkedResources`), never its tables.

## 6. API

| Method | Path                                                 | Permission                     | Notes                                                                                             |
| ------ | ---------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------- |
| GET    | `/api/v1/homework/options`                           | `homework:homework:read`       | Sections (and subjects per section) you may see, and those you may set                            |
| GET    | `/api/v1/homework?sectionId=`                        | `homework:homework:read`       | A section's active homework, latest due first (`from`, `to` optional)                             |
| POST   | `/api/v1/homework`                                   | `homework:homework:manage`     | `{ sectionId, subjectId, title, details?, dueOn }`; tells parents                                 |
| PATCH  | `/api/v1/homework/:id`                               | `homework:homework:manage`     | Title, details, due date; parents aren't told again                                               |
| DELETE | `/api/v1/homework/:id`                               | `homework:homework:manage`     | Marks it removed                                                                                  |
| GET    | `/api/v1/homework/children/:studentId`               | `homework:homework:child-read` | A parent's child's homework: due today or later, plus the last 14 days, each with `handIn` status |
| GET    | `/api/v1/homework/:id/hand-ins`                      | `homework:homework:read`       | Slice 2. The section's roll with each child's handed-in work (drafts count as not yet) and counts |
| GET    | `/api/v1/homework/children/:studentId/:homeworkId`   | `homework:homework:child-read` | One homework with the child's hand-in so far                                                      |
| PUT    | `…/children/:studentId/:homeworkId/hand-in`          | `homework:hand-in:submit`      | `{ text }` on a draft                                                                             |
| POST   | `…/hand-in/files`                                    | `homework:hand-in:submit`      | `{ fileName, file }` base64, PDF / JPG / PNG ≤ 10 MB, up to 5                                     |
| DELETE | `…/hand-in/files/:fileId`                            | `homework:hand-in:submit`      | From a draft only                                                                                 |
| POST   | `…/hand-in/submit`                                   | `homework:hand-in:submit`      | Needs text or a file; final; `late` when the IST day is after the due date                        |
| PUT    | `/api/v1/homework/:id/hand-ins/:studentId/review`    | `homework:homework:manage`     | Slice 3. `{ mark, remark? }` on handed-in or reviewed work; tells the child's parents             |
| POST   | `/api/v1/homework/:id/hand-ins/:studentId/send-back` | `homework:homework:manage`     | `{ note }` (3–300); back to a draft, review cleared; refused while closed; tells parents          |
| POST   | `/api/v1/homework/:id/close` · `/reopen`             | `homework:homework:manage`     | Closed: parents can't save, add files or hand in (409)                                            |
| POST   | `/api/v1/homework/:id/files`                         | `homework:homework:manage`     | `{ fileName, file }` base64, PDF / JPG / PNG ≤ 10 MB, up to 5                                     |
| DELETE | `/api/v1/homework/:id/files/:fileId`                 | `homework:homework:manage`     | Retires the file's links                                                                          |
| POST   | `/api/v1/homework/:id/resources`                     | `homework:homework:manage`     | Slice 4. `{ resourceId }`: published, same year, up to 5; linking twice is a no-op; Library on    |
| DELETE | `/api/v1/homework/:id/resources/:resourceId`         | `homework:homework:manage`     | Unlinks (the library keeps the item); works with Library off                                      |

Errors: `403` outside your sections / subjects, `400` due date before today or the subject isn't taught in that class, `404` not found or removed (also a child not in the homework's section now, or not your child). Hand-ins: `409` already handed in or homework closed, `400` nothing to hand in, a sixth file, or not a photo / PDF. Review / send back: `404` the child hasn't handed in (or the homework isn't yours to manage), `409` send back on a closed homework. Library links: `400` not published, another year's or a sixth item, `404` unlinking something not linked, `409` Library module off.

Homework (`GET /homework`, staff) and the parent hand-in sheet carry `resources`: `{ id, title, category, kind, fileName, mime, viewUrl, downloadUrl, url, viewOnly, available }` (signed 5-minute file links; parents' `downloadUrl` is null when view only; parents only get published items, staff get archived ones with `available: false`).

## 7. Permissions

- `homework:homework:read` — see homework. Principal, Admin Staff: all. Teacher, Class Teacher: own class (sections they teach a subject in, or are class teacher of).
- `homework:homework:manage` — set, change, remove. Principal, Admin Staff: all. Teacher: own class = their own subject in their own sections. Class Teacher: own class = any subject of their own section.
- `homework:homework:child-read` — Parent: own children.
- `homework:hand-in:submit` — Parent: own children (slice 2). Staff see hand-ins with `homework:homework:read` for the sections they can see.

## 8. Events

**Publishes:** none. **Subscribes:** none. Parents are told with `notify(tx, …)` in the same transaction.

**Public API** (`index.ts`): `homeworkSetOn(db, sectionId, dates)` — active homework set for a section on some days (subject, title, due date), by day. Used by the class diary (optional with homework).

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
- [x] Slice 3: the teacher reviews with a mark and remark; parents are told and see it; another section's teacher can't (404).
- [x] Send back with a note makes it a draft again with the note shown to the parent; handing in again works; remarks and notes are never audited.
- [x] Closing stops saving and handing in (409) and send-back, not review; reopening allows hand-ins again.
- [x] Teachers attach up to 5 files that parents open; removing one retires its link.
- [x] Slice 4: whoever may manage a homework links published library items (not drafts, up to 5); another section's teacher can't (404); parents of the section open them, even an item made for another section, and view only hides their download; archiving hides it from parents and shows it archived to staff; unlinking keeps it in the library; links and unlinks are audited; with the Library module off links are hidden and refused (409) and come back when it is on.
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

Decided by the product owner 2026-12-07 for slice 3:

10. **Review:** a remark plus a simple mark, **Well done / Good / Needs work** (no marks or grades). The teacher can change the review later.
11. **Send back:** the teacher can send handed-in work back to redo, with a reason; it becomes a draft for the parent, who changes it and hands in again. Late is judged on the new hand-in.
12. **Telling parents:** the child's parents get an in-app notification when work is reviewed or sent back, and see the mark and remark on the Homework card.
13. **Closing:** stops new hand-ins and redos only; drafts stay unsent. The teacher can reopen it. Reviewing still works on a closed homework; sending back doesn't (reopen first).
14. Whoever may manage the homework (rule 1) reviews, sends back, closes and attaches files. Teacher attachments: up to 5, 10 MB each.

Decided by the product owner 2026-12-07 for slice 4 (library links):

15. **Linking shares:** a library item linked to a homework can be opened by that homework's parents, even if the item was made for other classes or sections. Only **published** items can be linked; **view only** still hides the download for parents; an **archived** item disappears from the homework for parents.

Slice 4 choices (change if the product owner prefers otherwise):

16. Up to **5** library items per homework (on top of the 5 attachments), from the homework's own academic year.
17. Whoever may manage the homework (rule 1) links and unlinks; any published item can be linked, not only the teacher's own (staff can already see all published material).
18. Parents aren't told again when an item is linked later.
19. The links belong to homework (`hw_assignment_resources`); the Library module is optional for homework (`optionalWith`): while it is off, links are hidden and can't be added, and nothing is lost.

## 14. Changelog

- 0.4.0 — slice 4: link published library items to a homework; parents open them from the homework (view only kept, archived hidden).

- 0.3.0 — slice 3: review with Well done / Good / Needs work and a remark, send back to redo, close / reopen, teacher attachments; parents told.
- 0.2.0 — slice 2: parents hand in an answer and up to 5 photos / PDFs (draft → Hand in, Late after the due date); staff hand-in list with counts.
- 0.1.0 — slice 1: set / change / remove homework per section and subject, parents told and see it on a Homework card.
