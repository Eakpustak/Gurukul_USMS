# Module: `core.notifications` — Notifications

- **Status:** In progress
- **Phase:** 2 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** core (locked: always on)
- **Depends on:** `core.auth`, `core.rbac` · **Used by:** `students` (correction requests); later attendance, communication, fees

## 1. Purpose

One inbox per person for things that need their attention ("a correction request is waiting", "your request was approved"). It's delivered live and kept until read. Modules don't build their own alerting: they call `notify()` inside their own transaction, and the notification exists only if that change commits.

## 2. Users & stories

- As **office staff / principal**, I see a badge on the bell when a teacher asks for a student-detail correction, and one tap takes me to it.
- As a **teacher**, I'm told when my correction request is approved or rejected, with the reviewer's note.
- As **anyone**, I can mark one or all notifications read; the unread count is the same on all my devices.
- Later, as a **parent**, I get my child's absence alert in-app and by SMS/WhatsApp/email (P1, see §13).

## 3. Scope

**In (slice 1):**

- `notifications` table with RLS and a per-user inbox API: list, unread count, mark read, mark all read.
- Live push over SSE after commit (Postgres `NOTIFY`, so it works with several API instances).
- `notify()` public API with de-duplication.
- `recipientsOf(db, dedupeKey)`: who already got a notification (e.g. send a follow-up only to them).
- Bell UI: "For you" for everyone, plus "Activity" (audit feed) for people with `audit:log:read`.
- First producer: correction requests.

**Out (for now):**

- Email, SMS, WhatsApp and web push channels (adapter interface only, §10); preferences and quiet hours.
- Templates and languages, delivery log and retries.
- Parent recipients (no parent logins yet); purge job (§13).

## 4. Screens

| Screen                 | Role(s)  | Notes                                                                                                                     |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------- |
| Bell popover (top bar) | everyone | Tabs "For you" / "Activity" (auditors only). Unread dot = unread notifications. Item tap → marks read and opens its link. |

## 5. Data

**`notifications`**: `id`, `school_id`, `user_id` → users (cascade), `type` (e.g. `students.correction.requested`), `title` (≤ 120), `body` (≤ 500, optional), `link` (in-app path, optional), `data` jsonb (ids only), `dedupe_key` (optional), `read_at`, `created_at`.

- Unique `(user_id, dedupe_key)`.
- Index `(user_id, created_at desc)`, plus a partial index on unread rows.
- RLS (ADR-020). The service also filters by `user_id`, so nobody reads another person's inbox.
- Titles may name a student. Only people who can already see that student are notified.

## 6. API

Sign-in only. Every route works on the caller's own inbox (`own-record` by construction).

| Method & path                            | Notes                                                           |
| ---------------------------------------- | --------------------------------------------------------------- |
| `GET /api/v1/notifications?cursor&limit` | Newest first; `{ data, page: { nextCursor, hasMore }, unread }` |
| `POST /api/v1/notifications/:id/read`    | Idempotent; 404 if not yours                                    |
| `POST /api/v1/notifications/read-all`    | Returns `{ updated }`                                           |

SSE event `notification` `{ unread }` goes to the recipients' own connections only.

## 7. Permissions

None. A notification belongs to its recipient. Who gets notified is decided by the producing module, which uses `usersWithPermission()` (core.rbac) to reach "everyone who can review corrections".

## 8. Events

**Publishes:** none (Postgres `NOTIFY usms_notifications` with `{ schoolId, userIds }` after commit, for SSE). **Subscribes:** none in slice 1. Absence alerts will subscribe to `attendance.marked` once parents have accounts.

## 9. Flags & settings

| Flag/Setting | Default | Meaning |
| ------------ | ------- | ------- |
| (none yet)   |         |         |

## 10. Jobs / integrations

None in slice 1. Channels (P1) will plug in behind a `ChannelAdapter { send(recipient, message) }` interface: email (SMTP / provider), SMS (DLT-registered templates), WhatsApp (BSP). The provider choice is PRD §12 Q6.

## 11. Dashboard widgets & ⌘K commands

Bell in the top bar. No widget yet.

## 12. Acceptance criteria

- [ ] A teacher's correction request notifies every user who can review corrections (not the requester), live, with a link to the queue.
- [ ] Approve/reject notifies the requester with the outcome and note.
- [ ] A notification exists only if the producing change committed. Repeats with the same dedupe key are dropped.
- [ ] Users only ever see and mark their own notifications; schools never see each other's (ADR-020).
- [ ] Unread count is correct after mark-read and mark-all-read.

## 13. Risks / open questions

- **Channels to parents** (SMS/WhatsApp/email) need a provider (PRD §12 Q6) and recorded guardian consent (SECURITY.md §7, DPDP). Nothing leaves the system until both are settled.
- **Retention:** proposed 180 days, then purge. Confirm before adding the job.
- **Recipients:** when a role's permissions change, already-sent notifications stay.
