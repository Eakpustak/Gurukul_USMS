# Module: `diary` — Class diary

- **Status:** Beta (slice 2)
- **Phase:** 5 · **Version:** 0.2.0
- **Group:** academics
- **Depends on:** `academics`, `students`, `staff`, `core.settings`, `core.notifications`, `core.rbac` · **Optional with:** `homework`

## 1. Purpose

The school diary that used to travel home in the bag, kept by the class itself: one page a day for each section, with what was done in each subject, reminders for parents and a short remark about the day. Subject teachers write their own subject's classwork; the class teacher adds reminders and remarks and publishes the day's page; parents read it in the parent app. Homework set that day appears on the page by itself. The teacher's own teaching diary and syllabus progress are a separate, later part (`timetable` v2 / teacher workspace).

## 2. Users & stories

- As a **subject teacher**, I want to note what my subject covered today in the sections I teach, so parents know what to revise.
- As a **class teacher**, I want to add reminders ("bring the art kit") and a remark about the day, check the page and publish it once, so parents get one message, not five.
- As the **office / principal**, I want to write or publish any section's diary when the class teacher is away.
- As a **parent**, I want to read my child's class diary for the last few days, with the homework set that day.
- As the **principal**, I want corrections to a published page to keep what was written before, so nothing quietly disappears.

## 3. Scope

**In (slice 1):** one page per section and day of the current academic year, up to today (no days ahead); lines of three kinds: **Classwork** (needs a subject), **Reminder** and **Remark** (with a subject, or for the whole class); up to 40 lines a page; draft → published; once published, changes and removals keep the earlier wording (staff see it, parents see the latest with an **Edited** mark); one in-app notice to the section's parents on publishing; homework set that day shown on the page (while Homework is on); staff **Class diary** page with section and day pickers; parent **Class diary** card (last 7 days).
**In (slice 2):** the class teacher (or office / principal) can **ask parents to tap Seen** on a page; on a published page the section's parents are told once, on a draft the publish notice asks them. Parents tap **Seen** on the Class diary card; it records the page version they saw, so after a later change staff see "Seen before a change" and the parent is asked to tap Seen again. Staff see **Seen by n of m** and the section list in roll order. This is a read receipt, not consent. **Next slices:** (3) attachments and publish at a set time; a reminder to parents who haven't tapped Seen (deduplicated). **Out (for now):** notes about one child (needs separate visibility rules, `USMS-V2 §12.3`), unpublishing, writing for days ahead, SMS / WhatsApp, Seen by SMS or email.

## 4. Screens

The page opens on the section in the address, else the one last chosen on this device (shared by Diary and Homework, `lib/section.ts`), else the class teacher's own section, else the first.

| Screen                  | Role(s)                                   | Notes                                                                                   |
| ----------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------- |
| Class diary `/diary`    | teacher, class teacher, office, principal | Section + day (with day before / next), status and Publish, lines by kind, Add form     |
| Parent Class diary card | parent                                    | On `/family`: latest published day, "Show the last n days", homework set that day, Seen |
| Who has seen it dialog  | teacher, class teacher, office, principal | From "Seen by n of m": the section in roll order, Seen / Seen before a change / Not yet |

## 5. Data

`dia_pages` (school_id + RLS): `academic_year_id` → academic_years, `section_id` → sections, `date`, `status` (`draft` / `published`), `published_at`, `published_by`, `created_by`, timestamps. Unique per school + section + date. Made on the first line written for the day.

`dia_lines` (school_id + RLS): `page_id` → dia_pages, `kind` (`classwork` / `reminder` / `remark`; classwork needs a subject), `subject_id` → subjects (optional), `text` (2–1000, never copied into audit or logs), `edited` (changed after publishing), `removed_at` / `removed_by` (removed after publishing; removed from a draft = deleted), `created_by`, `updated_by`, timestamps.

`dia_line_revisions` (school_id + RLS): `line_id` → dia_lines, `text` (the wording before a change, or at removal), `action` (`edited` / `removed`), `changed_by`, `created_at`. Written only for published pages; never updated.

`dia_pages` slice 2 columns: `ack_requested` (parents asked to tap Seen), `version` (0 while a draft, 1 when published, +1 for every line added, changed or removed after that; checked: 0 exactly for drafts).

`dia_acks` (school_id + RLS): `page_id` → dia_pages, `student_id` → students, `user_id` (the guardian's login), `version` (≥ 1, the page version seen), `channel` (`app`), `seen_at`. Unique per page + child + parent; tapping Seen again moves `version` and `seen_at` up.

## 6. API

| Method | Path                                                   | Permission                | Notes                                                                                    |
| ------ | ------------------------------------------------------ | ------------------------- | ---------------------------------------------------------------------------------------- |
| GET    | `/api/v1/diary/options`                                | `diary:entry:read`        | This year's sections you may see, which subjects / general lines you may write           |
| GET    | `/api/v1/diary/page`                                   | `diary:entry:read`        | `sectionId`, `date`; `status: empty` when nothing is written yet                         |
| POST   | `/api/v1/diary/lines`                                  | `diary:entry:write`       | `{ sectionId, date, kind, subjectId?, text }`; makes the draft page if needed → page     |
| PATCH  | `/api/v1/diary/lines/:id`                              | `diary:entry:write`       | `{ text }`; on a published page the old text becomes a revision → page                   |
| DELETE | `/api/v1/diary/lines/:id`                              | `diary:entry:write`       | Draft: deleted. Published: kept as removed with its text → page                          |
| POST   | `/api/v1/diary/pages/:id/publish`                      | `diary:entry:publish`     | Draft with at least one line; tells the section's parents once → page                    |
| GET    | `/api/v1/diary/children/:studentId`                    | `diary:entry:child-read`  | Published pages of the child's current section, last 7 days, newest first                |
| POST   | `/api/v1/diary/pages/:id/ack`                          | `diary:entry:publish`     | `{ ask }`; asking on a published page tells its parents once → page                      |
| GET    | `/api/v1/diary/pages/:id/acks`                         | `diary:entry:read`        | The section in roll order with each child's latest Seen (any parent) and if it's current |
| POST   | `/api/v1/diary/children/:studentId/pages/:pageId/seen` | `diary:entry:acknowledge` | A published page of the child's current section that asks; → `{ at, current }`           |

Errors: `403` outside your sections / subjects, a general line by a subject teacher, publishing by someone who isn't the class teacher; `400` a day ahead or outside this year, classwork without a subject, a subject the class doesn't take, over 40 lines; `409` no academic year today, a page of a past year, publishing an empty or already published page, Seen on a page that doesn't ask; `404` a removed line, or a parent's other child.

## 7. Permissions

- `diary:entry:read` — Principal, Admin Staff: all. Teacher / Class Teacher: own class = sections they teach a subject in or are class teacher of.
- `diary:entry:write` — Principal, Admin Staff: all. Teacher / Class Teacher: own class = their own subject in the sections they teach it in; any line (any subject or the whole class) in sections they are class teacher of.
- `diary:entry:publish` — Principal, Admin Staff: all. Teacher / Class Teacher: own class = sections they are class teacher of.
- `diary:entry:child-read` — Parent: own children.
- `diary:entry:acknowledge` — Parent: own children (tap Seen). Asking uses `diary:entry:publish`.

## 8. Events

**Publishes:** none (in-app notification `diary.page.published` through core.notifications). **Subscribes:** none.

**Uses** homework's public API `homeworkSetOn(db, sectionId, dates)` only while the Homework module is on (`optionalWith`).

## 9. Flags & settings

| Flag/Setting     | Default | Meaning                            |
| ---------------- | ------- | ---------------------------------- |
| (module) `diary` | off     | The school turns it on in Modules. |

## 10. Jobs / integrations

None.

## 11. Dashboard widgets & ⌘K commands

⌘K "Class diary". Widgets later (a "Diary not published today" tile for class teachers is a candidate).

## 12. Acceptance criteria

- [x] A subject teacher writes classwork, reminders and remarks for their own subject in their own sections only; lines for the whole class, other subjects and other sections are refused (403).
- [x] The class teacher writes any line in their section and publishes it; a subject teacher can't publish; the office writes and publishes anywhere.
- [x] No days ahead or outside the year; classwork needs a subject the class takes; at most 40 lines.
- [x] Parents see nothing until publishing; then the section's parents are told once and see the page; other sections' parents aren't told; a parent can't read another child's diary.
- [x] Changes and removals before publishing leave no history; after publishing the earlier wording is kept and shown to staff, parents see the latest marked Edited; lines added later show at once without a second notice.
- [x] Homework set that day shows on the page while Homework is on, and disappears when it's off.
- [x] Slice 2: only the class teacher / office asks; parents are told once (on asking a published page, or in the publish notice); a parent confirms for their own child on their child's section page only; staff see Seen by n of m; a later change marks earlier Seens as before a change until the parent taps Seen again; stopping asking refuses Seen (409).
- [x] Every change is audited without the text; toggle contract: off → `403 MODULE_DISABLED`.

## 13. Rules decided (product owner, 2026-12-09)

1. **Who writes:** the subject teacher writes their own subject's lines in the sections they teach it in; the class teacher writes any line in their own section; the office and principal anywhere (same reach as homework).
2. **What a page is:** one page per section per school day, made of lines: Classwork (per subject), Reminder and Remark. Homework set that day shows on the page by itself from the Homework module.
3. **Publishing and corrections:** draft → Publish. Parents see published pages and get one in-app notice per page. After publishing, lines can still be changed or removed, but the earlier wording is kept as a revision: staff can see the history, parents see the latest.
4. **Acknowledgement:** "Seen by parent" where the teacher asks for it comes in a later slice, kept apart from consent.

Slice 1 choices (change if the product owner prefers otherwise):

5. Only the class teacher (or office / principal) publishes; subject teachers' lines wait for that. Lines added to a published page show at once; parents aren't told again.
6. Lines without a subject (reminders and remarks for the whole class) are the class teacher's; a subject teacher can add a reminder or remark tagged with their own subject.
7. Pages are for days of the current academic year up to today; past days can still be written and published; pages of past years are read only. No unpublishing.
8. The diary is for the whole section: the form reminds teachers not to write about one child (notes about one child: (14)). Parents see the last 7 days.

Slice 2 choices, "Seen by parent" (rule 4; change if the product owner prefers otherwise):

9. **Per page:** the class teacher (or office / principal) asks on a whole day's page, before or after publishing; not per line. Asking on a published page tells its parents once; a draft's publish notice asks them.
10. **Per child:** Seen counts for a child when any of their parents taps it. Each parent's Seen is kept (with time, page version and channel `app`).
11. **Changes:** a change after a Seen (line added, changed or removed) makes it "Seen before a change" for staff; the parent sees "Changed since you confirmed" and can tap Seen again. Parents aren't told again about the change.
12. **Not consent:** Seen only records that a parent read the page in the app (`USMS-V2 §12.1`). Stopping asking keeps the Seens already given.
13. No reminders to parents who haven't tapped Seen yet (a later slice, deduplicated).

Notes about chosen children (issue #41, 2026-12-19):

14. **Separate from the page.** A note about one or more children is stored per child (`dia_notes`), never on the class page, and goes to that child's parents at once.
15. **Who writes:** office and principal anywhere, the class teacher in their section, a subject teacher for their own subject. Class teacher and office see all notes of the section; others only their own.
16. **Private:** the text isn't in the audit log or the notification. Notes are part of the child's data copy and are erased with it.
17. **Taking back** a note hides it from the parents; it can't be edited. The parent app shows Diary and Homework as two tabs of one card, so homework isn't listed twice.

## 14. Changelog

- 0.3.0 — notes about chosen children; Diary and Homework share one card in the parent app.
- 0.2.0 — slice 2: ask parents to tap Seen on a page; Seen per child and parent with the page version; "Seen by n of m" and the section list for staff.
- 0.1.0 — slice 1: a page per section and day with classwork, reminders and remarks; draft → published with one notice to parents; corrections keep the earlier wording; homework set that day on the page; staff Class diary page and parent Class diary card.
