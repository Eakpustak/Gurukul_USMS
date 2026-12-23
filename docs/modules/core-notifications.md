# Module: `core.notifications` — Notifications

- **Status:** In progress
- **Phase:** 2 · **Owner:** EakPustak · **Version:** 0.3.0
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

**In (slice 2, Android app, ADR-030 (8)):** the same notifications on the phone, with a neutral text (§10).

**Out (for now):**

- WhatsApp and web push; preferences and quiet hours. SMS and email to parents are `communication`.
- Languages for notification texts; purge job (§13).

## 4. Screens

| Screen                 | Role(s)  | Notes                                                                                                                     |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------- |
| Bell popover (top bar) | everyone | Tabs "For you" / "Activity" (auditors only). Unread dot = unread notifications. Item tap → marks read and opens its link. |

## 5. Data

**`notifications`**: `id`, `school_id`, `user_id` → users (cascade), `type` (e.g. `students.correction.requested`), `title` (≤ 120), `body` (≤ 500, optional), `link` (in-app path, optional), `data` jsonb (ids only), `text` jsonb (optional: `{ title, body }` as `{ key, vars, labels }` patterns, so the parent app can show the line in the parent's language; may hold the same names as the title), `dedupe_key` (optional), `read_at`, `created_at`.

- Unique `(user_id, dedupe_key)`.
- Index `(user_id, created_at desc)`, plus a partial index on unread rows.
- RLS (ADR-020). The service also filters by `user_id`, so nobody reads another person's inbox.
- Titles may name a student. Only people who can already see that student are notified.

**`push_devices`**: `id`, `school_id`, `user_id` → users (cascade), `family_id` (the app sign-in, unique), `token` (Firebase's address of the phone, unique across schools, never logged or returned), `created_at`, `updated_at`.

**`push_messages`**: what is still to be sent: `notification_id`, `device_id` (both cascade), `attempts`, `next_at`, `created_at`. Written in `notify()`'s transaction, deleted once sent or given up. No history is kept.

## 6. API

Sign-in only. Every route works on the caller's own inbox (`own-record` by construction).

| Method & path                            | Notes                                                           |
| ---------------------------------------- | --------------------------------------------------------------- |
| `GET /api/v1/notifications?cursor&limit` | Newest first; `{ data, page: { nextCursor, hasMore }, unread }` |
| `POST /api/v1/notifications/:id/read`    | Idempotent; 404 if not yours                                    |
| `POST /api/v1/notifications/read-all`    | Returns `{ updated }`                                           |
| `GET /api/v1/notifications/:id`          | One of mine; the app asks after a tap. 404 if not yours         |
| `PUT /api/v1/notifications/phone`        | `{ token }`; app sign-ins only, else 409                        |

SSE event `notification` `{ unread }` goes to the recipients' own connections only.

**Parents' language (`docs/I18N.md` slice 6).** A notification to parents passes `title` / `body` as `words('{name} is marked absent today', { name })` instead of finished text (public API `words`, `fillWords`). `notify()` still stores the English in `title` / `body` and keeps the pattern in `text`, which `GET /notifications` returns; the app shows it with `titleOf` / `bodyOf` (`apps/web/src/lib/notification-text.ts`). `labels` names blanks holding English labels (a status, a mark) that are translated too. Every pattern must be in both parent dictionaries; `i18n.test.ts` finds them in the API. Staff notifications stay plain English. Lines the school wrote (a notice title, a teacher's note, a reason) and dates inside a pattern stay as written. The locked-phone line of a push is in the parent's language when the school has it on (`PUSH_TRANSLATIONS` in `push-text.ts`).

## 7. Permissions

None. A notification belongs to its recipient. Who gets notified is decided by the producing module, which uses `usersWithPermission()` (core.rbac) to reach "everyone who can review corrections".

## 8. Events

**Publishes:** none (Postgres `NOTIFY usms_notifications` with `{ schoolId, userIds }` after commit, for SSE). **Subscribes:** `auth.account.deleted` (a deleted login's inbox and phones go). Absence alerts will subscribe to `attendance.marked` once parents have accounts.

## 9. Flags & settings

| Flag/Setting | Default | Meaning |
| ------------ | ------- | ------- |
| (none yet)   |         |         |

## 10. Jobs / integrations

**Phone notifications (Firebase Cloud Messaging, HTTP v1).** The service account's key is sealed in the platform console (Services → Phone notifications; one for every school). Without it, queued pushes are dropped.

- **Text:** title = the school's name; body = one fixed line per area (`push-text.ts`), or per type where an area has none. Parents' health notices (`health.visit`, `health.suggestion.accepted|declined`) say "There's a health update about your child." (decided 2026-12-21: the area only, never what happened). The nurse's health notices, privacy, hostel and any type not listed get "There's something new for you." No names, marks, amounts or links. The payload has the notification's id and the school code.
- **Sending:** after commit, the listener behind live updates wakes the queue; the scheduler picks up what a restart left. Rows are claimed with `SKIP LOCKED`, so each goes out from one instance. A push can repeat only if Firebase's answer was lost, and then replaces itself on the phone (same tag).
- **Skipped:** already read, older than a day, the school isn't active.
- **Failures:** Firebase busy or unreachable: five more tries, 30 s to about 2 h apart. A phone without the app is forgotten at once.
- **Whose phone:** the sign-in must still work when the push goes out (core.auth `liveSignIns`), so signing out, a reset password, a disabled login and an expired session all stop it. A phone that signs in as someone else, at any school, leaves the first person.

## 11. Dashboard widgets & ⌘K commands

Bell in the top bar: a short list on a wide screen with **See all notifications**; on a phone it opens `/notifications`, the whole list with each text in full. A notification opens its link as a whole address (`navigate({ href })`), so `?tab=` and `#card` survive. Parent notifications about one child link to `familyLink(card, studentId)` = `/family?child=<id>#<card>`; the parent home opens on that child and brings the card into view. No widget yet.

## 12. Acceptance criteria

- [ ] A teacher's correction request notifies every user who can review corrections (not the requester), live, with a link to the queue.
- [ ] Approve/reject notifies the requester with the outcome and note.
- [ ] A notification exists only if the producing change committed. Repeats with the same dedupe key are dropped.
- [ ] Users only ever see and mark their own notifications; schools never see each other's (ADR-020).
- [ ] Unread count is correct after mark-read and mark-all-read.

- [x] A push never carries a name or detail, and stops with the sign-in (`push.test.ts`).
- [ ] Seen on a real phone with a real Firebase project.

## 13. Risks / open questions

- **Channels to parents** (SMS/WhatsApp/email) need a provider (PRD §12 Q6) and recorded guardian consent (SECURITY.md §7, DPDP). Nothing leaves the system until both are settled.
- **Retention:** proposed 180 days, then purge. Confirm before adding the job.
- **Recipients:** when a role's permissions change, already-sent notifications stay.
