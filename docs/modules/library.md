# Module: `library` — Library (digital resources)

- **Status:** Beta (slice 1)
- **Phase:** 5 · **Version:** 0.1.0
- **Group:** academics
- **Depends on:** `academics`, `students`, `staff`, `core.settings`, `core.files`, `core.rbac`

## 1. Purpose

A shelf of the school's own learning material: notes, worksheets, question papers, e-books and links to good videos or pages, put where the right classes find them. Teachers add material for the classes they teach; the office adds it for any class or the whole school. Parents see what is meant for their child's class in the parent app. The physical library (catalogue, issue / return, fines) is a separate, later part (Phase 7).

## 2. Users & stories

- As a **subject teacher**, I want to share notes and worksheets for my subject with my sections, so parents and children can find them at home.
- As a **class teacher**, I want to share material for any subject with my own section.
- As the **office / principal**, I want to share material with whole classes or the whole school (calendars, syllabus, previous papers).
- As a **parent**, I want to see and open the material for my child's class, and download it unless the teacher marked it view only.

## 3. Scope

**In (slice 1):** add a resource as a file (PDF / JPG / PNG ≤ 20 MB) or a web link; kind (notes, worksheet, question paper, e-book, video, other), optional subject, description; audience school-wide, whole classes or chosen sections of the current year; draft → published → archived (and back to published); change details, replace the file, delete a draft; staff library page with filters and search; parent **Library** card for the chosen child; view-only resources hide download for parents.
**Linked from homework** (homework slice 4): published material can be linked to a homework; that homework's parents open it from the homework (`homework.md §13` (15)–(19)). **Next slices:** (2) availability dates, file version history, view / download counts per resource (no tracking of individual children). **Out (for now):** Word / PowerPoint / Excel files, physical library, student logins, notifications on publish.

## 4. Screens

| Screen              | Role(s)                                   | Notes                                                                          |
| ------------------- | ----------------------------------------- | ------------------------------------------------------------------------------ |
| Library `/library`  | teacher, class teacher, office, principal | Filters (class, subject, kind, status), search, Add resource, row actions      |
| Resource dialog     | teacher, class teacher, office, principal | Title, kind, subject, who it's for, file or link, view only; Publish / Archive |
| Parent Library card | parent                                    | On `/family`: the child's class material, newest first; Open / Download        |

## 5. Data

`lib_resources` (school_id + RLS): `academic_year_id` → academic_years, `title` (3–150), `description` (≤ 2000), `kind` (`file` / `link`), `category` (`notes` / `worksheet` / `question_paper` / `ebook` / `video` / `other`), `subject_id` → subjects (optional), `school_wide`, `file_id` (core.files, unique, no FK) + `file_name`, `mime`, `size` for files, `url` (https, ≤ 500) for links, `view_only`, `status` (`draft` / `published` / `archived`), `published_at`, `created_by`, `updated_by`, timestamps. Checks: a file resource has a file and no url, a link has a url and no file.

`lib_resource_targets` (school_id + RLS): `resource_id` → lib_resources, `class_id` → classes, `section_id` → sections (null = the whole class). Unique per resource + class + section. A school-wide resource has no targets.

## 6. API

| Method | Path                                    | Permission                | Notes                                                                                          |
| ------ | --------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------- |
| GET    | `/api/v1/library/options`               | `library:resource:read`   | This year's classes, sections and subjects, and where you may add                              |
| GET    | `/api/v1/library/resources`             | `library:resource:read`   | `classId`, `subjectId`, `category`, `status`, `q`; drafts / archived only where you may manage |
| POST   | `/api/v1/library/resources`             | `library:resource:manage` | Draft; `file: { fileName, data }` (base64) or `url`                                            |
| GET    | `/api/v1/library/resources/:id`         | `library:resource:read`   |                                                                                                |
| PATCH  | `/api/v1/library/resources/:id`         | `library:resource:manage` | Title, description, kind, subject, audience, url, view only                                    |
| PUT    | `/api/v1/library/resources/:id/file`    | `library:resource:manage` | Replace the file (old one's links stop working)                                                |
| POST   | `/api/v1/library/resources/:id/publish` | `library:resource:manage` | From draft or archived                                                                         |
| POST   | `/api/v1/library/resources/:id/archive` | `library:resource:manage` | From published; parents stop seeing it                                                         |
| DELETE | `/api/v1/library/resources/:id`         | `library:resource:manage` | Drafts only                                                                                    |
| GET    | `/api/v1/library/children/:studentId`   | `library:child:read`      | Published material for the child's class and section and the whole school                      |

Errors: `403` outside your classes / subjects, `400` a file that isn't a PDF / JPG / PNG or is over 20 MB, a link that isn't https, sections of another year, `409` deleting a published resource, `404` not found (or a parent's other child).

## 7. Permissions

- `library:resource:read` — see published material (and drafts you may manage). Principal, Admin Staff, Teacher, Class Teacher: all.
- `library:resource:manage` — add, change, publish, archive. Principal, Admin Staff: all (any class, whole classes, school-wide). Teacher / Class Teacher: own class = chosen sections only, where they teach the resource's subject, or any subject in sections they are class teacher of.
- `library:child:read` — Parent: own children.

## 8. Events

**Publishes:** none. **Subscribes:** none.

**Public API** (`index.ts`): `linkableResource(db, id)` — a published resource (id, year, title) or null; `linkedResources(db, files, ids, forParent)` — cards with signed links in the given order: parents get published ones only and no download when view only, staff also get archived ones marked unavailable, drafts never. Used by homework (optional with library).

## 9. Flags & settings

| Flag/Setting       | Default | Meaning                            |
| ------------------ | ------- | ---------------------------------- |
| (module) `library` | off     | The school turns it on in Modules. |

## 10. Jobs / integrations

None. Files go through core.files (type sniffed from the bytes, size cap raised to 20 MB for this use, signed 5-minute links; view-only links have no download disposition).

## 11. Dashboard widgets & ⌘K commands

⌘K "Library". Widgets later.

## 12. Acceptance criteria

- [x] A subject teacher adds material for their subject in their sections; other subjects, other sections, whole classes and school-wide are refused (403). A class teacher adds any subject for their section.
- [x] The office adds school-wide and whole-class material; files are sniffed (PDF / JPG / PNG), links must be https.
- [x] Drafts aren't shown to other teachers or parents; publishing shows it to staff and to parents of the targeted classes / sections only; archiving hides it from parents.
- [x] A parent sees school-wide material and their child's class / section material, never another child's; view-only hides the download link.
- [x] Every change is audited; deleting is for drafts only; replacing a file retires the old one.
- [x] Toggle contract: off → `403 MODULE_DISABLED`.

## 13. Rules decided (product owner, 2026-12-07)

1. **Who adds:** teachers for the classes and subjects they teach (subject teacher: own subject in own sections; class teacher: any subject in their own section); office and principal for any class, whole classes or the whole school. No approval step.
2. **Who sees:** staff see all published material; parents see what is published for their child's class or section and school-wide material, in the parent app. (Students have no logins yet.)
3. **What a resource is:** a PDF or JPG / PNG image up to 20 MB, or a web link (for example a video or an NCERT page). No Word / PowerPoint / Excel files, because they can't be previewed safely.
4. **Download:** parents can open and download; the uploader can mark a resource **view only** to hide the download button (it can't stop screenshots).

Slice 1 choices: resources belong to the academic year they were added in (their classes and sections are that year's); one subject at most per resource; no notification on publish (open question for the product owner).

Shown as **Study material** since 2026-12-19 (issue #42): "Library" was confused with Library books. The module key, API and tables keep the name `library`.

## 14. Changelog

- 0.1.1 — renamed on screen to Study material, smaller buttons and rows.
- 0.1.0 — slice 1: files and links for school-wide, whole classes or sections; draft / published / archived; staff library page and parent Library card.
