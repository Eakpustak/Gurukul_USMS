# Module: `communication` — Communication

- **Status:** In progress
- **Phase:** 2 (messages: 5) · **Owner:** EakPustak · **Version:** 0.6.0
- **Group:** comms
- **Depends on:** `academics` (sections), `students` (who's in a section, guardians' contacts), `core.settings` (current year, school name) · **Uses:** `core.notifications` (new-notice alerts), `core.rbac` (audience by role), `core.auth` (SMS / email senders), platform services (the school's own accounts, ADR-025)

## 1. Purpose

Replace the staff-room notice board and the WhatsApp forward. The office or the principal writes a notice once, chooses who it is for, and sees who has read it. Everyone else finds the notices meant for them in one place, newest and pinned first, and gets a bell alert when one is published.

## 2. Users & stories

- As **office staff / principal**, I write a notice, address it to everyone or to some roles (e.g. Teachers), publish it, and see who has read it and who hasn't.
- As **office staff**, I save a draft and publish it later; I pin an important notice and let a notice expire after the event.
- As a **teacher / accountant**, I see the notices meant for me, unread ones marked, and I'm alerted in the bell when a new one arrives.
- As a **parent**, I see school notices and my child's class notices on my home screen and in the bell.
- As **office staff**, I send a notice to all parents or to the parents of chosen classes/sections, and see who has read it.
- As a **student** (later, with the student portal), I see notices for my class.
- As **office staff / principal**, I send a notice (or any message) to parents by **SMS or email** on the school's own account, so parents without the app hear too, and I see which messages went out and which failed.
- As **office staff**, I enter our DLT-approved SMS templates once, and fill their slots per send (fixed text, or each child's name / class).

## 3. Scope

**In (slice 1):**

- Notices with a title and plain-text body (line breaks kept), for **everyone** or **chosen roles** (staff roles only).
- Draft → published → archived. Pin, optional last day shown (`expiresOn`).
- Read receipts: opening a notice records it; managers see read / not read by name.
- On publish, every recipient (except the publisher) gets an in-app notification linking to the notice. Opening the notice also clears that notification.

**In (slice 2, parents):**

- Two parent audiences: **All parents** (`parents`) and **Parents of chosen classes** (`sections`, any sections of the current academic year; ticking a class ticks all its sections).
- Parents get `communication:notice:read` (own-children). Their "For you" shows parent notices plus notices for sections their children are in now; the parent home has a **Notices** card (latest three, unread count).
- Staff audiences (**All staff**, **Chosen roles**) never reach parent-only logins; a parent who is also staff sees both.

**In (slice 3, messages by SMS / email, flag `communication.messages`, default off):**

- **Channels the school has set up**: SMS and email, each on the school's **own provider account** entered by EakPustak in the platform console (ADR-025). WhatsApp comes later as another channel.
- **SMS templates (DLT)**: the school enters each approved template: name, DLT template id, sender id (header) and the exact text with `{#var#}` slots. Only templates can be sent by SMS.
- **New message**: channel, audience (**All parents** / **Parents of chosen classes**), **Primary guardian** (default) or **All guardians**; SMS: template + a fill per slot (fixed text ≤ 30 characters, child's first name, class and section, school name); email: subject + plain-text body. **Check who gets it** previews the count, guardians without a number / email, SMS parts and the first message; **Send** queues them.
- From a published parent notice: **Send** under _SMS & email_ opens the same form, email prefilled with the notice, and the notice lists what was sent about it.
- **Delivery log**: every send with Sent _n_ of _m_, going out, failed; per person the number / email, the child(ren) it was about, status, provider error; **Send failed again**.

**In (slice 4, messages on EakPustak's account):**

- EakPustak's operator gives a school a **messaging plan** in the console (school → Services): **billed monthly** (₹ per SMS part and per email, before GST) or **credit packs** (1 credit per SMS part, credits per email set per school), and records each **pack** bought (credits, amount paid, reference) or a **correction** with a reason.
- A school without its own account then sends on EakPustak's (the platform default). Its own account always comes first.
- The office sees **credits left** or **this month's cost** on the SMS & email tab, and in **Check who gets it** the cost (about ₹X before GST) or the credits it uses of those left.

**In (slice 5, monthly usage invoice):**

- From the 2nd of each month (IST), every school on a **billed** plan with something to pay gets a **GST invoice for last month's messages**: one line per month, channel and price (SMS parts, emails), in the same invoice series and payments flow as the yearly app invoice (console Billing → Invoices). It carries the **messaging SAC** set in Invoice details; the yearly invoice keeps its own SAC.
- Nothing is raised for a month with nothing to pay, and nothing while the messaging SAC or the school's bill-to (its billing plan) is missing: the console lists those schools and the reason.

**In (slice 6, SMS delivery reports):**

- The delivery log shows **Delivered** or **Not delivered** (with the provider's reason) for each SMS once the provider reports back, and the message shows _n_ delivered / _m_ not delivered; the log can be filtered by them. The message page shows an SMS's text with fixed slots filled in and per-child slots by name (for example `[Child's first name]`), never `{#var#}`; long logs show a part at a time.
- Works with any gateway: each SMS is sent with a `ref` and a signed `callbackUrl`, and the gateway (or a small relay in front of the provider) posts the provider's report there. Needs `PUBLIC_API_URL` on the server; without it messages show only Sent, as before.

**Out (for now):** schools buying packs online, invoices for credit packs (recorded only), email delivery reports, sending undelivered ones again, student audiences and individual targeting, attachments (`core.files`), rich text, scheduled publishing, acknowledgement with versions (P1), WhatsApp, staff messages, PTM, emergency alert.

**Rules:**

- The audience is evaluated **live**: recipients are active users who hold `communication:notice:read` and match it: a staff role (all), one of the roles (roles), the Parent role (parents), or the Parent role with a child actively enrolled in one of the sections (sections). A teacher who joins later sees the pinned notices too; "read 12 of 30" counts today's audience.
- Title and body are **locked once published**, so a read receipt always refers to what was read. To change the text, archive it and publish a new one. Pin and last day can still change.
- Drafts can be deleted; published notices can only be archived (kept with their receipts).
- `expiresOn` is the last day a notice shows in "For you" (school date, IST). It can't be in the past when publishing. An expired notice still opens from a direct link, labelled expired.

**Rules for messages (slice 3, §13 (12)–(18)):**

- **Whose account.** A channel is usable only when the school has its **own** account for it in the platform console. If only EakPustak's platform default exists (or nothing, in production), it is refused with the reason shown; messages on EakPustak's account need a messaging plan (next slice). The server's `.env` account is used only outside production (development, tests), labelled _development account_. The account is checked again for each message when it is sent: if the school's own account was removed meanwhile, the message fails instead of going out on someone else's.
- **Recipients** are guardians of children **actively enrolled now** in the chosen sections (all of this year's sections for All parents), whether or not they use the parent app. Primary = the guardian marked primary, else the first one. A number / email gets **one copy per distinct text**: siblings share one SMS unless a slot is per child (then one per child), and one email per address. Guardians without a 10-digit mobile / an email are counted and skipped.
- **The audience is fixed when sending**: one delivery row per message; the log never changes afterwards except statuses.
- **Templates** must match the DLT registration; each slot is filled with at most 30 characters (longer values are cut). A template used by any message keeps its DLT id, sender id and text; it can be renamed or switched off but not deleted.
- **Delivery** runs in the background right after sending, 25 at a time. "Sent" means the provider accepted it. A send stuck for 10 minutes (e.g. a restart) goes back in the queue, and fails after 3 tries. **Send failed again** queues only the failed ones of that message.
- The audit log records each send (channel, audience, recipients choice, template, slot kinds, count, account) and template changes, never the text, numbers or names.

**Rules for EakPustak's account (slice 4, §13 (19)–(25)):**

- Units: an SMS costs one unit per **part** (160 plain characters, 153 per part when longer; 70 / 67 with Hindi, Odia or emoji); an email one unit. Each delivery keeps its parts.
- **Credits** are held for every unit when sending (under a lock per school); a send needing more than is left is refused before anything is queued. When the message finishes, its credits are settled to the units actually **sent**: failed ones come back. **Send failed again** holds credits for them again.
- **Billed**: when a message finishes, its sent units × the plan's price are recorded as that month's usage (IST month of sending), for the monthly invoice.
- A message is marked done only after its usage is settled; if settling fails it stays sending and the scheduler tries again.
- The account is fixed per message: if it changes before a delivery goes out (own account added or removed, plan taken away), that delivery fails instead of moving to another account.
- Removing a plan keeps the credits for later. The credit ledger is append-only; usage and credits are kept after a school is erased.

**Rules for the monthly usage invoice (slice 5, §13 (26)–(30)):**

- Raised by a platform job on every scheduler tick from the 2nd of the month for the month before (a send on the last day has settled by then); one invoice per school and month billed (unique key), safe on many instances.
- It holds every billed unit not on an invoice yet from that month or earlier, each month named on its line: failed sends sent again after their month was invoiced, or months the server missed. Each usage row records `invoiced_units`, set in the same transaction as the invoice, so a unit is invoiced once.
- A message's mode and price are **fixed when it is first settled**; settling again (Send failed again) only adds units at that price. Messages priced at ₹0 never go on an invoice.
- GST, rounding to the rupee, the 30 days to pay, numbering, append-only rows and payments are the yearly invoice's (ADR-026 (6)–(12)). `students` is 0 and `count_date` is the first day of the month billed.

**Rules for SMS delivery reports (slice 6, §13 (31)–(34)):**

- The gateway gets `ref` (the delivery id) and `callbackUrl` = `PUBLIC_API_URL` + `/api/v1/notices/messages/reports/<school>/<delivery>/<sig>`, where `sig` is an HMAC of school and delivery with a key derived from the server secret for this purpose. It reports with `POST <callbackUrl>` and JSON `{ "status": "delivered" | "undelivered", "error"?: "short reason" }`; no session or token. A wrong signature or school is a 404; another body is a 400.
- **Delivered is final**; Not delivered can still become Delivered (providers retry). Reports arriving late, even after the message finished, are recorded. The status stays **Sent**: a report is an extra column, not a new status.
- Reports change nothing about money or retries: EakPustak's account bills and holds credits on what the provider **accepted** (§13 (17), (23)), and **Send failed again** is still for failed ones only.
- Reports aren't audited (like delivery statuses); the log keeps the time of the latest report.

## 4. Screens

| Screen                                 | Role(s)                 | Notes                                                                                                                                                                     |
| -------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Notices · For you (`/notices`)         | everyone with read      | Pinned first, then newest. Unread dot and count. Opening one marks it read.                                                                                               |
| Notices · Manage (tab)                 | office, principal       | All notices with status filter (draft / published / archived), audience, "read x of y". New notice button.                                                                |
| Notice (`/notices/:id`)                | recipients and managers | Title, body, who published it and when, pinned/expired labels. Managers: read / not read lists, Pin, Last day, Archive; drafts: Edit, Publish, Delete.                    |
| New / edit notice (dialog)             | office, principal       | Title, body, audience (All staff / Chosen roles / All parents / Parents of chosen classes with class + section checkboxes), pin, last day; **Save draft** or **Publish**. |
| Parent home · Notices card (`/family`) | parent                  | Latest three notices for the parent, unread marks, "See all" → `/notices`. Via the client `childCards` slot.                                                              |
| Notices · SMS & email (tab)            | office, principal       | Flag on: channel status (ready on the school's account / why not), **New message**, SMS templates (add / edit / switch off / delete unused), the log of sends.            |
| New message (dialog)                   | office, principal       | Channel, audience, guardians, template + slots or subject + body; **Check who gets it** (count, no contact, SMS parts, sample) then **Send n SMS / emails**.              |
| Message (`/notices/messages/:id`)      | office, principal       | Text, audience, account; Sent n of m, failed; per delivery name, number / email, about, status, error; filter by status; **Send failed again**.                           |
| Notice · SMS & email (side card)       | office, principal       | Published parent notices: **Send** (prefilled), messages sent about this notice.                                                                                          |

Mobile-first reading, keyboard-friendly composing. Empty, loading and error states. Honours reduced motion.

## 5. Data

- **`comm_notices`**: `id`, `school_id`, `title` (1–150), `body` (1–5000, `@pii` may mention people), `audience` (enum `NoticeAudience`: all | roles | parents | sections), `audience_roles` (text[], role keys; empty unless roles), `audience_sections` (uuid[], section ids; empty unless sections; no FK, a removed section matches nobody), `status` (enum `NoticeStatus`: draft | published | archived), `pinned`, `expires_on` (date, optional), `published_at`, `published_by`, `archived_at`, `created_by`, `updated_by`, `created_at`, `updated_at`. Index `(school_id, status, published_at DESC)`. Checks: text lengths; roles audience has ≥ 1 role; sections audience has ≥ 1 section; published/archived rows have `published_at`.
- **`comm_notice_reads`**: `school_id`, `notice_id` → comm_notices (cascade), `user_id` → users (cascade), `read_at`. PK `(notice_id, user_id)`.
- Both tables have `school_id` + RLS (ADR-020). Role keys are stored as text (no FK): a deleted role simply matches nobody.
- **`comm_sms_templates`** (slice 3): `id`, `school_id`, `name` (1–60), `dlt_template_id` (10–30 digits, unique per school), `sender_id` (6 upper-case letters / digits), `body` (1–1000, `{#var#}` slots, ≤ 10), `active`, `created_by`, `updated_by`, timestamps.
- **`comm_messages`**: `id`, `school_id`, `channel` (enum `MessageChannel` sms | email), `notice_id` → comm_notices (set null), `template_id` → comm_sms_templates (restrict), `slots` (jsonb fills as sent), `subject` (email), `body` (`@pii`; SMS template text / email body), `audience` (parents | sections), `audience_sections` uuid[], `recipients` (primary | all), `account` (school | env), `total` (> 0), `status` (enum `MessageStatus` sending | done), `created_by`, `created_at`, `finished_at`. Checks: SMS has a template, email a subject; sections audience has sections. Index `(school_id, created_at DESC)`, `(notice_id)`.
- **`comm_message_deliveries`**: `id`, `school_id`, `message_id` → comm_messages (cascade), `guardian_id` (no FK across modules), `to` (`@pii` number / email), `name` (`@pii`), `about` (`@pii` "Asha (Class 5 A)"), `text` (`@pii` filled SMS; null for email), `status` (enum `DeliveryStatus` queued | sending | sent | failed), `error` (≤ 200), `attempts`, `sent_at`, `updated_at`. Index `(message_id, status)`, `(school_id, status)`.
- All three have `school_id` + RLS (ADR-020). Slice 4 adds `comm_message_deliveries.parts` (1–20) and `account` eakpustak.
- Platform tables (slice 4, no RLS, `usms_app` has no access): **`platform_messaging_plans`** (`school_id` PK → schools cascade, `mode` billed | credits, `sms_part_paise`, `email_paise`, `email_credits`, `note`), **`platform_messaging_credits`** (append-only ledger: `kind` pack | adjust | hold | release with signed `credits`, `message_id` for holds / releases, `price_paise` and `reference` for packs, `note` required on corrections; no FK to schools), **`platform_messaging_usage`** (one row per message on EakPustak's account: `channel`, `mode`, `units` sent, `unit_price`, `amount_paise`, `credits`, `month`, `invoiced_units` (slice 5); no FK to schools). Monthly usage invoices are rows of `platform_billing_invoices` with `kind` = messaging (slice 5).

## 6. API

All routes need sign-in; module off → `403 MODULE_DISABLED`.

| Method & path                      | Permission                    | Notes                                                                                                                              |
| ---------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/notices`              | `communication:notice:read`   | "For you": published, not expired, addressed to me. `{ data: [{ …, readAt }], unread }`. Pinned first, max 100.                    |
| `GET /api/v1/notices/manage`       | `communication:notice:manage` | All notices, `?status=` filter, cursor paging (`cursor`, `limit`), each with `reads { read, total }`.                              |
| `GET /api/v1/notices/audiences`    | `communication:notice:manage` | `{ roles: [{ key, name }], classes: [{ classLabel, sections: [{ id, name }] }] }`: staff roles and this year's sections.           |
| `GET /api/v1/notices/:id`          | read                          | Recipients: published notices only. Managers: any, plus `receipts { total, read, readers, unread }`.                               |
| `POST /api/v1/notices`             | manage                        | `{ title, body, audience, audienceRoles?, audienceSections?, pinned?, expiresOn?, publish? }` → 201. `publish: true` sends it now. |
| `PATCH /api/v1/notices/:id`        | manage                        | Drafts: any field. Published: `pinned`, `expiresOn` only. Archived: refused.                                                       |
| `POST /api/v1/notices/:id/publish` | manage                        | Draft → published; notifies recipients.                                                                                            |
| `POST /api/v1/notices/:id/archive` | manage                        | Published → archived (hidden from "For you", receipts kept).                                                                       |
| `DELETE /api/v1/notices/:id`       | manage                        | Drafts only.                                                                                                                       |
| `POST /api/v1/notices/:id/read`    | read                          | Records my read receipt (idempotent) and marks the matching notification read.                                                     |

Slice 4 adds `plan` to `GET …/channels` (`{ mode, smsPartPaise, emailPaise, emailCredits, creditsLeft, month }` or null) and `cost` to the preview (`{ units, amountPaise, credits, creditsLeft }` on EakPustak's account, else null); a send without enough credits is `409`. Console (operators, ADR-025): `GET|PUT|DELETE /api/v1/platform/schools/:id/messaging` (plan, credits left, this month, packs), `POST /api/v1/platform/schools/:id/messaging/credits` (`{ kind: pack|adjust, credits, pricePaise?, reference?, note? }`; a correction needs a note and can't go below zero).

**Messages (slice 3)**, all `communication:message:send`; with the flag off `403 FLAG_DISABLED` (except `channels`, which reports `enabled: false`):

| Method & path                                   | Notes                                                                                                                                                                                                                                                                       |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/notices/messages/channels`         | `{ enabled, sms: { available, account, reason }, email: { … } }`.                                                                                                                                                                                                           |
| `GET /api/v1/notices/messages/templates`        | `{ data: [{ id, name, dltTemplateId, senderId, body, slots, active, used, createdAt }] }`.                                                                                                                                                                                  |
| `POST /api/v1/notices/messages/templates`       | `{ name, dltTemplateId, senderId, body }` → 201. Duplicate DLT id → 400.                                                                                                                                                                                                    |
| `PATCH /api/v1/notices/messages/templates/:id`  | Any field before first use; once used only `name`, `active` (else 409).                                                                                                                                                                                                     |
| `DELETE /api/v1/notices/messages/templates/:id` | Never-used templates only (else 409).                                                                                                                                                                                                                                       |
| `GET /api/v1/notices/messages`                  | Newest first, `?noticeId=`, cursor paging; each with `counts { total, queued, sent, failed }`.                                                                                                                                                                              |
| `POST /api/v1/notices/messages`                 | `{ channel, audience, audienceSections?, recipients?, noticeId?, templateId?, slots?, subject?, body?, preview? }` → `{ preview, message }`. `preview: true` sends nothing. 409 when the channel isn't usable or nobody has a contact; 400 wrong slots / inactive template. |
| `GET /api/v1/notices/messages/:id`              | The message with its deliveries.                                                                                                                                                                                                                                            |
| `POST /api/v1/notices/messages/:id/retry`       | Failed deliveries back in the queue (409 when none failed).                                                                                                                                                                                                                 |

Errors: `404 NOT_FOUND` (unknown, or not addressed to me — no leaking), `409 CONFLICT` (wrong status for the action, editing a published notice's text), `400 VALIDATION_ERROR` (unknown or portal role, no roles chosen, last day in the past).

SSE `communication.changed` after every write (managers' lists, receipts).

## 7. Permissions

| Key                           | Meaning                                         | Defaults                                                                               |
| ----------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------- |
| `communication:notice:read`   | See notices addressed to you                    | principal, admin_staff, accountant, teacher, class_teacher: all · parent: own-children |
| `communication:notice:manage` | Write, publish, archive notices; read receipts  | principal, admin_staff: all                                                            |
| `communication:message:send`  | SMS / email to parents, templates, delivery log | principal, admin_staff: all                                                            |

Super Admin has everything. Existing roles receive the defaults once at boot. Teachers writing to their own class (RBAC §3 "own") comes with class/section audiences.

## 8. Events

**Publishes:** `communication.notice.published` `{ noticeId, audience, audienceRoles, audienceSections }`. **Subscribes:** none.

## 9. Flags & settings

| Flag/Setting             | Default | Meaning                                                                                                |
| ------------------------ | ------- | ------------------------------------------------------------------------------------------------------ |
| `communication.messages` | off     | SMS and email messages to parents on the school's own accounts, with DLT templates and a delivery log. |

## 10. Jobs / integrations

- **Delivery loop** (slice 3): after a send commits, the API instance sends that school's queued deliveries in batches of 25 through `core.auth`'s senders (SMS gateway `POST { to, text, templateId, senderId, ref?, callbackUrl? }`, SMTP with the subject).
- **Scheduler tick** `communication.messages` (every tick, every school with the module on): stuck sends (> 10 min) back in the queue or failed after 3 tries; leftover queues picked up after a restart.
- Providers: the generic HTTPS SMS gateway and SMTP (ADR-025 services). SMS delivery reports through the gateway's signed callback (slice 6); WhatsApp later.

## 11. Dashboard widgets & ⌘K commands

⌘K: "Notices", "New notice" (manage). Shortcut `g n`. Widget later.

## 12. Acceptance criteria

- [x] Office publishes a notice to Teachers; a teacher sees it in For you with an unread mark and gets a notification; an accountant doesn't see it (404 by id).
- [x] Opening marks it read; the manager sees the teacher under Read and others under Not read.
- [x] Drafts are invisible to recipients; text is locked after publish; archive hides it; only drafts delete.
- [x] Expired notices leave For you; pinned ones come first.
- [x] Every write audited without title/body text; school isolation; toggle contract.
- [x] All parents reaches every parent and no staff; a class notice reaches only parents of children in those sections (others get 404 by id); staff notices never reach parents; sections must be of the current year.
- [x] Messages: flag off refuses; teachers can't send; templates validated, duplicate DLT id refused, used templates keep their text and can't be deleted, switched-off ones can't be sent.
- [x] EakPustak's platform default account is refused (409); the school's own account sends, with the DLT template / sender id passed to the gateway.
- [x] Preview counts without sending; per-child slots give one SMS per child to the primary guardian; All guardians reaches the second guardian; a refused number is logged as failed and **Send failed again** delivers it.
- [x] Email goes to guardians with an address, the rest counted; linked to its notice; sends audited without text or numbers (`test/communication-messages.test.ts`).

## 13. Risks / open questions

- Parent audiences reach guardians the office has turned the parent app on for (that is the verification step). Acknowledgement ("I have read and agree") with versioning is P1 and must never count as consent (RBAC.md §8).
- Live audience means "not read" can include people who joined after publishing; that's intended.

Messaging rules (product owner, 2026-12-10; PRD §12 Q6):

12. **Channels: whatever the school has set up.** SMS, email and (later) WhatsApp are each used when the school has that account configured; nothing is hard-wired to one provider.
13. **Whose account and who pays.** A school may use its **own** provider account (it pays the provider). Or it may send on **EakPustak's** account, then either **billed** for what it sends or on **prepaid credit packs**, as EakPustak's operator sets per school following what sales agreed. Slice 3 sends only on the school's own account; EakPustak's account waits for that per-school messaging plan in the console (next slice).
14. **DLT templates: the school registers them** on its DLT portal and enters the template id, sender id and approved text; senders can only pick a template and fill its slots.
15. **Recipients: the primary guardian by default** (one per child: the primary, else the first), with **All guardians** as a choice per send. One copy per number / email per distinct text.
16. **Slots may be per child**: fixed text, the child's first name, class and section, or the school name. Siblings sharing a number then get one SMS per child.

Applied in slice 3 (2026-12-10):

17. "Sent" = accepted by the provider; delivery reports wait for provider callbacks. A send stuck 10 minutes is retried, failed after 3 tries; failed ones can be sent again by hand.
18. Parent notices aren't sent automatically: the office chooses to send a notice by SMS / email from the notice (email prefilled), so every send is a deliberate, counted choice.

EakPustak's account (product owner, 2026-12-10; slice 4, invoice in slice 5):

19. **Own account first.** EakPustak's account is used only when the school has no own account for that channel and EakPustak has given it a messaging plan.
20. **Billed:** priced per SMS part and per email (paise, before GST, the school's own prices); usage is invoiced **monthly** as a GST invoice in the same series and payments flow as the yearly invoice (slice 5).
21. **Credit packs:** EakPustak's operator records the packs a school buys; a send needing more credits than are left is **blocked** before anything goes out.
22. **The office sees the cost:** credits left or this month's amount on the tab, and the cost or credits a message uses in the preview.

Applied in slice 4 (2026-12-10):

23. Credits: 1 per SMS part; credits per email set per school (0 = free). Held at sending, settled to what was sent; failed ones come back; send failed again holds again.
24. Operator corrections need a reason and can't take the balance below zero; the ledger is append-only. Removing a plan keeps the credits.
25. The account is fixed per message; a delivery whose account changed before it went out fails rather than move to another account. Usage counts in the IST month the message was sent.

SMS delivery reports (slice 6, 2026-12-11; provider-neutral, as rule (12)):

31. Delivery reports come through the generic gateway's signed callback, so any provider works behind a relay; provider-specific adapters can be added later.
32. A report is shown next to Sent and never changes billing, credits or what Send failed again sends.
33. Delivered is final; Not delivered may turn into Delivered.
34. Without `PUBLIC_API_URL` no report is asked for and nothing changes.

Monthly usage invoice (product owner, 2026-12-11; slice 5):

26. **Its own SAC.** The usage invoice carries a messaging SAC set in the console's Invoice details (same GST rate); none is raised until it is set.
27. **From the 2nd, no ₹0 invoices.** Last month is invoiced from the 2nd of the month (IST); a school with nothing to pay gets no invoice. 30 days to pay, as the yearly invoice.

Applied in slice 5 (2026-12-11):

28. One invoice per school per month billed, one line per month × channel × price; units missed earlier (sent again later, or a missed month) go on the next invoice under their own month.
29. A message's mode and price are fixed at its first settlement, so units already invoiced are never repriced.
30. Blocked while invoice details, the messaging SAC or the school's billing plan bill-to is missing; schools being deleted aren't invoiced. Credit packs aren't invoiced here (recorded with the amount paid only).

## 14. Changelog

- 0.6.0 — slice 6: SMS delivery reports through a signed callback on the generic gateway (`ref`, `callbackUrl`, `PUBLIC_API_URL`), Delivered / Not delivered in the delivery log and counts.

- 0.5.0 — slice 5: monthly GST invoice for billed messages on EakPustak's account (messaging SAC, from the 2nd, no ₹0 invoices), in the yearly invoice series with the same payments; a message's price fixed at its first settlement.

- 0.4.0 — slice 4: messages on EakPustak's account on a per-school plan (billed per SMS part / email, or credit packs), credits held and settled per message, cost and credits in the preview and on the tab; console Messaging card.
- 0.3.0 — slice 3: SMS (DLT templates) and email messages to parents on the school's own accounts, preview, delivery log, send failed again (flag `communication.messages`).

- 0.2.0 — parent audiences: all parents, parents of chosen classes/sections; parent home Notices card.
- 0.1.0 — staff notices: draft/publish/archive, audience all or roles, pin, last day, read receipts, notification on publish.
