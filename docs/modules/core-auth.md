# Module: `core.auth` — Sign-in & sessions

- **Status:** Beta · **Phase:** 0 · **Version:** 0.6.0
- **Group:** core 🔒 (locked) · **Depends on:** —

## 1. Purpose

Lets staff sign in with email + password and stay signed in safely: short-lived access tokens, rotating refresh cookies, sign-out that kills the session everywhere it was copied.

## 2. Users & stories

- As **any staff member**, I want to sign in with my school email so that I reach my work.
- As **Super Admin**, I want a stolen refresh cookie to stop working the moment it's reused.

## 3. Scope

**In:** email/password login, refresh rotation + reuse detection, logout, `/me` (theme/locale), **parent sign-in, chosen per school: mobile + code, email + code, password with mobile or email** (Phase 2), **Google sign-in for staff and parents, switched per school** (ADR-021), pluggable code senders (SMTP email, generic HTTP SMS). **Out (later):** a chosen SMS provider driver (PRD §12 Q6), forgot/reset password, logout-all.

**Two-step sign-in (ADR-027):** authenticator app plus ten recovery codes; needed for Super Admin, Principal and Accountant after 14 days, a choice for other staff. Routes: `POST /auth/two-step`, `GET /me/two-step`, `POST /me/two-step/{setup,enable,recovery-codes,disable}`. `createTwoStep` is public API: staff (Super Admin resets a colleague) and the console (operator resets a Super Admin) use its `reset` and `confirm`.

## 5. Data

`users` (shared kernel: `failed_logins`, `locked_until` for lockout; `phone` for parent logins) · `sessions` (`family_id`, `refresh_hash` sha-256, `rotated_at`, `revoked_at`) · `auth_settings` (one row per school: `parent_methods` text[] ⊆ {phone_otp, email_otp, email_password}, ≥ 1, default `{phone_otp}`; `google_enabled` boolean, default false; RLS) · `otp_challenges` (`user_id`, `channel` sms | email, `code_hash` = HMAC-SHA256 of challenge id + code, `attempts` ≤ 3, `expires_at`, `consumed_at`, `ip`; RLS; migrations `parent_otp`, `parent_sign_in_methods`, `google_sign_in`).

## 6. API

| Method       | Path                       | Auth                                                                | Notes                                                                                                                                                                                                                                                                                                                     |
| ------------ | -------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST         | `/api/v1/auth/login`       | public, rate-limited (`AUTH_RATE_LIMIT_PER_MIN`, default 10/min/IP) | `{ email \| phone, password }`; sets `usms_rt` cookie (httpOnly, SameSite=Lax, path `/api/v1/auth`). `phone` finds parent logins only (staff: email); audited `{ method: 'phone_password' }`.                                                                                                                             |
| POST         | `/api/v1/auth/google`      | public, rate-limited                                                | `{ credential }` (Google ID token) → same as login. The verified email must be an active login in this school; Google never creates one. `503` when Google is off. Retires an unused temporary password. Audited `{ method: 'google' }`.                                                                                  |
| POST         | `/api/v1/auth/refresh`     | cookie + allowed `Origin`                                           | rotates cookie; reuse of a rotated token after 10 s grace → whole family revoked                                                                                                                                                                                                                                          |
| POST         | `/api/v1/auth/logout`      | cookie + allowed `Origin`                                           | revokes the family, clears cookie, audited                                                                                                                                                                                                                                                                                |
| GET          | `/api/v1/auth/methods`     | public                                                              | `{ parent: ['phone_otp' \| 'email_otp' \| 'email_password'], google: { clientId } \| null, languages: ('hi' \| 'or')[] }` for the request's school — what the sign-in page offers, including the parent app languages switched on in the console (`docs/I18N.md`).                                                                                                                                                                     |
| POST         | `/api/v1/auth/otp/request` | public, rate-limited                                                | `{ phone }` **or** `{ email }` → always `{ ok: true, expiresIn: 300 }`. Sends a code only to an **active login with the parent role**; at most 3 codes per login per 15 min (extra requests dropped silently). `503 SERVICE_UNAVAILABLE` when the school switched that method off or the deployment has no driver for it. |
| POST         | `/api/v1/auth/otp/verify`  | public, rate-limited                                                | `{ phone \| email, code }` → same as login (cookie + access token). Single use; valid only on the channel it was sent to; 3 wrong codes close it; 5-minute TTL; a new code replaces the old one. Audited `auth.login` `{ method: 'phone_otp' \| 'email_otp' }`.                                                           |
| GET / PUT    | `/api/v1/settings/sign-in` | `auth:sign-in:manage` (Super Admin)                                 | PUT `{ parentMethods, google? }` (methods: any mix, at least one); GET/PUT answer `{ parentMethods, google, googleAvailable }`. Turning Google on without `GOOGLE_CLIENT_ID` → 503. Audited `auth.sign-in.update`.                                                                                                        |
| GET/PATCH    | `/api/v1/me`               | bearer                                                              | theme `dark                                                                                                                                                                                                                                                                                                               | light | system`, locale `en | hi  | or` |
| GET / DELETE | `/me/account`              | signed in                                                           | Parents delete their own login; see **Deleting an account** below                                                                                                                                                                                                                                                         |

Errors: `401 UNAUTHENTICATED` (always the same message for unknown email / wrong password / locked account — no enumeration), `403 FORBIDDEN` (bad Origin), `429 RATE_LIMITED`.

**Deleting an account (ADR-030 (9)).** The page is `/delete-account`, open without signing in because Google Play links to it.

- Parents only, at any time. A staff login is ended by the school, also when the person is a parent too.
- They must have signed in within the last 15 minutes; refreshing doesn't count. That proves who they are whichever way they sign in, and needs no second SMS template.
- Gone at once: name, mobile, email, password, sessions, devices, codes. The event `auth.account.deleted` then removes their notifications and phones (core.notifications) and unlinks the guardian (students), so the office can turn the parent app on again as a new account.
- Kept: the child's record with the school's contact details for the parent, receipts and consents (`privacy.md §13`), and an audit entry without personal details.

## 7. Security notes

argon2id (m=19 MiB, t=2, p=1) · access JWT HS256 15 min (`sub`, `sid`) · 5 failures → 15 min lock · timing-equalised for unknown users · access token kept in memory only on the web; tabs share it over `BroadcastChannel` and serialise refresh with Web Locks.

**Parent sign-in (per school).** Each school picks any mix of **mobile + code**, **email + code** and **password** (Settings → Sign-in). The password works with the guardian's mobile number or email, so guardians without an email can have one. Parent logins are created by the office from the student profile (`students` → parent app access), which is where the school vouches for the guardian; they carry the guardian's mobile and email, and a one-time password only when the school allows email + password. Password sign-in for portal-only users is refused (same message as a wrong password) when the school doesn't allow it; staff are unaffected. Staff never get codes. Codes go through a `Sender` per channel (`services/senders/`): `SMS_DRIVER` = `console` (dev default: code logged, address masked) · `memory` (tests: `smsOutbox`) · `none` (production default) · `http` (`POST SMS_HTTP_URL` with JSON `{ to, text }`, plus `templateId`, `senderId`, `ref`, `callbackUrl` for communication messages, optional `Authorization: Bearer SMS_HTTP_TOKEN`; 10 s timeout; delivery reports go to `callbackUrl`, see `communication.md`). `EMAIL_DRIVER` = `console` · `memory` (`emailOutbox`) · `none` · `smtp` (`SMTP_HOST`, `SMTP_PORT` default 465, `SMTP_SECURE` default true on 465, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`; Zoho India: `smtp.zoho.in:465` with an app password). Config refuses `console`/`memory` in production and checks each driver's settings at boot. A provider error is logged (address masked, never the code), and the request still answers `{ ok: true }`, so failures can't reveal who is registered. A new gateway is one driver file plus a case in `senders/index.ts`.

**Google sign-in (ADR-021).** Set `GOOGLE_CLIENT_ID` (OAuth client of type _Web application_; every web origin under _Authorised JavaScript origins_), then each school's Super Admin turns on **Google (staff and parents)** in Settings → Sign-in. The sign-in page shows Google's button on both tabs. The API checks the ID token against Google's keys (issuer, audience, expiry, `email_verified`) and signs in the active login with that email. Lockout counters don't apply (no password is tried). Disabled logins and unknown emails get 401.

## 8. Events

**Publishes:** — (audit entries `auth.login`, `auth.logout`).

## 12. Acceptance criteria

- [x] Sign in / refresh / sign out work end-to-end (integration tests)
- [x] Reuse detection revokes the family; CSRF Origin check on cookie routes
- [x] Lockout after 5 failures; generic errors

## 14. Changelog

- 0.1.0 — initial (Phase 0)
- 0.5.0 — sign-in for the Android app (ADR-030): `/auth/mobile/*`, `sessions.client`
- 0.4.0 — two-step sign-in (ADR-027)
- 0.3.0 — Google sign-in for staff and parents (`POST /auth/google`, `auth_settings.google_enabled`, `GOOGLE_CLIENT_ID`); parent password with mobile or email (`/auth/login` takes `{ phone }`); `smtp` email and `http` SMS drivers
- 0.2.0 — parent sign-in chosen per school (mobile + code, email + code, email + password): `/auth/methods`, `/auth/otp/request|verify`, `/settings/sign-in`, `otp_challenges`, `auth_settings`, `SMS_DRIVER`/`EMAIL_DRIVER`, permission `auth:sign-in:manage`, error code `SERVICE_UNAVAILABLE`
