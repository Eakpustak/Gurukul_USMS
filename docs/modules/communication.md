# Module: `communication` — Communication

- **Status:** In progress
- **Phase:** 2 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** comms
- **Depends on:** `students` · **Uses:** `core.notifications` (new-notice alerts), `core.rbac` (audience by role)

## 1. Purpose

Replace the staff-room notice board and the WhatsApp forward. The office or the principal writes a notice once, chooses who it is for, and sees who has read it. Everyone else finds the notices meant for them in one place, newest and pinned first, and gets a bell alert when one is published.

## 2. Users & stories

- As **office staff / principal**, I write a notice, address it to everyone or to some roles (e.g. Teachers), publish it, and see who has read it and who hasn't.
- As **office staff**, I save a draft and publish it later; I pin an important notice and let a notice expire after the event.
- As a **teacher / accountant**, I see the notices meant for me, unread ones marked, and I'm alerted in the bell when a new one arrives.
- As a **parent / student** (later, with the portals), I see notices for my child's class or section.

## 3. Scope

**In (slice 1):**

- Notices with a title and plain-text body (line breaks kept), for **everyone** or **chosen roles** (staff roles only).
- Draft → published → archived. Pin, optional last day shown (`expiresOn`).
- Read receipts: opening a notice records it; managers see read / not read by name.
- On publish, every recipient (except the publisher) gets an in-app notification linking to the notice. Opening the notice also clears that notification.

**Out (for now):** parent/student audiences and class/section/individual targeting (need the parent portal), attachments (`core.files`), rich text, scheduled publishing, acknowledgement with versions (P1), SMS/WhatsApp/email broadcast (PRD §12 Q6), PTM, emergency alert.

**Rules:**

- The audience is evaluated **live**: recipients are active users who hold `communication:notice:read` and, for a roles notice, have one of the roles. A teacher who joins later sees the pinned notices too; "read 12 of 30" counts today's audience.
- Title and body are **locked once published**, so a read receipt always refers to what was read. To change the text, archive it and publish a new one. Pin and last day can still change.
- Drafts can be deleted; published notices can only be archived (kept with their receipts).
- `expiresOn` is the last day a notice shows in "For you" (school date, IST). It can't be in the past when publishing. An expired notice still opens from a direct link, labelled expired.

## 4. Screens

| Screen                         | Role(s)                 | Notes                                                                                                                                                  |
| ------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Notices · For you (`/notices`) | everyone with read      | Pinned first, then newest. Unread dot and count. Opening one marks it read.                                                                            |
| Notices · Manage (tab)         | office, principal       | All notices with status filter (draft / published / archived), audience, "read x of y". New notice button.                                             |
| Notice (`/notices/:id`)        | recipients and managers | Title, body, who published it and when, pinned/expired labels. Managers: read / not read lists, Pin, Last day, Archive; drafts: Edit, Publish, Delete. |
| New / edit notice (dialog)     | office, principal       | Title, body, audience (Everyone / Roles with checkboxes), pin, last day; **Save draft** or **Publish**.                                                |

Mobile-first reading, keyboard-friendly composing. Empty, loading and error states. Honours reduced motion.

## 5. Data

- **`comm_notices`**: `id`, `school_id`, `title` (1–150), `body` (1–5000, `@pii` may mention people), `audience` (enum `NoticeAudience`: all | roles), `audience_roles` (text[], role keys; empty unless roles), `status` (enum `NoticeStatus`: draft | published | archived), `pinned`, `expires_on` (date, optional), `published_at`, `published_by`, `archived_at`, `created_by`, `updated_by`, `created_at`, `updated_at`. Index `(school_id, status, published_at DESC)`. Checks: text lengths; roles audience has ≥ 1 role; published/archived rows have `published_at`.
- **`comm_notice_reads`**: `school_id`, `notice_id` → comm_notices (cascade), `user_id` → users (cascade), `read_at`. PK `(notice_id, user_id)`.
- Both tables have `school_id` + RLS (ADR-020). Role keys are stored as text (no FK): a deleted role simply matches nobody.

## 6. API

All routes need sign-in; module off → `403 MODULE_DISABLED`.

| Method & path                      | Permission                    | Notes                                                                                                           |
| ---------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/notices`              | `communication:notice:read`   | "For you": published, not expired, addressed to me. `{ data: [{ …, readAt }], unread }`. Pinned first, max 100. |
| `GET /api/v1/notices/manage`       | `communication:notice:manage` | All notices, `?status=` filter, cursor paging (`cursor`, `limit`), each with `reads { read, total }`.           |
| `GET /api/v1/notices/audiences`    | `communication:notice:manage` | Roles a notice can be addressed to: `[{ key, name }]` (no parent/student until the portals).                    |
| `GET /api/v1/notices/:id`          | read                          | Recipients: published notices only. Managers: any, plus `receipts { total, read, readers, unread }`.            |
| `POST /api/v1/notices`             | manage                        | `{ title, body, audience, audienceRoles?, pinned?, expiresOn?, publish? }` → 201. `publish: true` sends it now. |
| `PATCH /api/v1/notices/:id`        | manage                        | Drafts: any field. Published: `pinned`, `expiresOn` only. Archived: refused.                                    |
| `POST /api/v1/notices/:id/publish` | manage                        | Draft → published; notifies recipients.                                                                         |
| `POST /api/v1/notices/:id/archive` | manage                        | Published → archived (hidden from "For you", receipts kept).                                                    |
| `DELETE /api/v1/notices/:id`       | manage                        | Drafts only.                                                                                                    |
| `POST /api/v1/notices/:id/read`    | read                          | Records my read receipt (idempotent) and marks the matching notification read.                                  |

Errors: `404 NOT_FOUND` (unknown, or not addressed to me — no leaking), `409 CONFLICT` (wrong status for the action, editing a published notice's text), `400 VALIDATION_ERROR` (unknown or portal role, no roles chosen, last day in the past).

SSE `communication.changed` after every write (managers' lists, receipts).

## 7. Permissions

| Key                           | Meaning                                        | Defaults                                                        |
| ----------------------------- | ---------------------------------------------- | --------------------------------------------------------------- |
| `communication:notice:read`   | See notices addressed to you                   | principal, admin_staff, accountant, teacher, class_teacher: all |
| `communication:notice:manage` | Write, publish, archive notices; read receipts | principal, admin_staff: all                                     |

Super Admin has everything. Existing roles receive the defaults once at boot. Teachers writing to their own class (RBAC §3 "own") comes with class/section audiences.

## 8. Events

**Publishes:** `communication.notice.published` `{ noticeId, audience, audienceRoles }`. **Subscribes:** none.

## 9. Flags & settings

| Flag/Setting | Default | Meaning |
| ------------ | ------- | ------- |
| —            |         |         |

## 10. Jobs / integrations

None yet. Broadcast over SMS/WhatsApp/email waits on a provider (PRD §12 Q6).

## 11. Dashboard widgets & ⌘K commands

⌘K: "Notices", "New notice" (manage). Shortcut `g n`. Widget later.

## 12. Acceptance criteria

- [x] Office publishes a notice to Teachers; a teacher sees it in For you with an unread mark and gets a notification; an accountant doesn't see it (404 by id).
- [x] Opening marks it read; the manager sees the teacher under Read and others under Not read.
- [x] Drafts are invisible to recipients; text is locked after publish; archive hides it; only drafts delete.
- [x] Expired notices leave For you; pinned ones come first.
- [x] Every write audited without title/body text; school isolation; toggle contract.

## 13. Risks / open questions

- Parent audiences need verified guardian logins (Phase 2 portal). Acknowledgement ("I have read and agree") with versioning is P1 and must never count as consent (RBAC.md §8).
- Live audience means "not read" can include people who joined after publishing; that's intended.

## 14. Changelog

- 0.1.0 — staff notices: draft/publish/archive, audience all or roles, pin, last day, read receipts, notification on publish.
