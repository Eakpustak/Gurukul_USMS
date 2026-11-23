# Module: `core.auth` — Sign-in & sessions

- **Status:** Beta · **Phase:** 0 · **Version:** 0.1.0
- **Group:** core 🔒 (locked) · **Depends on:** —

## 1. Purpose

Lets staff sign in with email + password and stay signed in safely: short-lived access tokens, rotating refresh cookies, sign-out that kills the session everywhere it was copied.

## 2. Users & stories

- As **any staff member**, I want to sign in with my school email so that I reach my work.
- As **Super Admin**, I want a stolen refresh cookie to stop working the moment it's reused.

## 3. Scope

**In:** email/password login, refresh rotation + reuse detection, logout, `/me` (theme/locale), **parent sign-in, chosen per school: mobile + code, email + code, email + password** (Phase 2). **Out (later):** real SMS provider (PRD §12 Q6), forgot/reset password, TOTP 2FA (Phase 9), logout-all.

## 5. Data

`users` (shared kernel: `failed_logins`, `locked_until` for lockout; `phone` for parent logins) · `sessions` (`family_id`, `refresh_hash` sha-256, `rotated_at`, `revoked_at`) · `auth_settings` (one row per school: `parent_methods` text[] ⊆ {phone_otp, email_otp, email_password}, ≥ 1, default `{phone_otp}`; RLS) · `otp_challenges` (`user_id`, `channel` sms | email, `code_hash` = HMAC-SHA256 of challenge id + code, `attempts` ≤ 3, `expires_at`, `consumed_at`, `ip`; RLS; migrations `parent_otp`, `parent_sign_in_methods`).

## 6. API

| Method    | Path                       | Auth                                                                | Notes                                                                                                                                                                                                                                                                                                                     |
| --------- | -------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST      | `/api/v1/auth/login`       | public, rate-limited (`AUTH_RATE_LIMIT_PER_MIN`, default 10/min/IP) | sets `usms_rt` cookie (httpOnly, SameSite=Lax, path `/api/v1/auth`)                                                                                                                                                                                                                                                       |
| POST      | `/api/v1/auth/refresh`     | cookie + allowed `Origin`                                           | rotates cookie; reuse of a rotated token after 10 s grace → whole family revoked                                                                                                                                                                                                                                          |
| POST      | `/api/v1/auth/logout`      | cookie + allowed `Origin`                                           | revokes the family, clears cookie, audited                                                                                                                                                                                                                                                                                |
| GET       | `/api/v1/auth/methods`     | public                                                              | `{ parent: ['phone_otp' \| 'email_otp' \| 'email_password'] }` for the request's school — what the sign-in page offers.                                                                                                                                                                                                   |
| POST      | `/api/v1/auth/otp/request` | public, rate-limited                                                | `{ phone }` **or** `{ email }` → always `{ ok: true, expiresIn: 300 }`. Sends a code only to an **active login with the parent role**; at most 3 codes per login per 15 min (extra requests dropped silently). `503 SERVICE_UNAVAILABLE` when the school switched that method off or the deployment has no driver for it. |
| POST      | `/api/v1/auth/otp/verify`  | public, rate-limited                                                | `{ phone \| email, code }` → same as login (cookie + access token). Single use; valid only on the channel it was sent to; 3 wrong codes close it; 5-minute TTL; a new code replaces the old one. Audited `auth.login` `{ method: 'phone_otp' \| 'email_otp' }`.                                                           |
| GET / PUT | `/api/v1/settings/sign-in` | `auth:sign-in:manage` (Super Admin)                                 | `{ parentMethods }`, any mix, at least one. Audited `auth.sign-in.update`.                                                                                                                                                                                                                                                |
| GET/PATCH | `/api/v1/me`               | bearer                                                              | theme `dark                                                                                                                                                                                                                                                                                                               | light | system`, locale `en | hi  | or` |

Errors: `401 UNAUTHENTICATED` (always the same message for unknown email / wrong password / locked account — no enumeration), `403 FORBIDDEN` (bad Origin), `429 RATE_LIMITED`.

## 7. Security notes

argon2id (m=19 MiB, t=2, p=1) · access JWT HS256 15 min (`sub`, `sid`) · 5 failures → 15 min lock · timing-equalised for unknown users · access token kept in memory only on the web; tabs share it over `BroadcastChannel` and serialise refresh with Web Locks.

**Parent sign-in (per school).** Each school picks any mix of **mobile + code**, **email + code** and **email + password** (Settings → Parent sign-in). Parent logins are created by the office from the student profile (`students` → parent app access), which is where the school vouches for the guardian; they carry the guardian's mobile and email, and a one-time password only when the school allows email + password. Password sign-in for portal-only users is refused (same message as a wrong password) when the school doesn't allow it; staff are unaffected. Staff never get codes. Codes go through a `Sender` per channel: `SMS_DRIVER` / `EMAIL_DRIVER` = `console` (dev default: code logged, address masked), `memory` (tests: `smsOutbox`, `emailOutbox`), `none` (production default; config refuses `console`/`memory` in production). Real providers plug in behind the same interface once PRD §12 Q6 is answered.

## 8. Events

**Publishes:** — (audit entries `auth.login`, `auth.logout`).

## 12. Acceptance criteria

- [x] Sign in / refresh / sign out work end-to-end (integration tests)
- [x] Reuse detection revokes the family; CSRF Origin check on cookie routes
- [x] Lockout after 5 failures; generic errors

## 14. Changelog

- 0.1.0 — initial (Phase 0)
- 0.2.0 — parent sign-in chosen per school (mobile + code, email + code, email + password): `/auth/methods`, `/auth/otp/request|verify`, `/settings/sign-in`, `otp_challenges`, `auth_settings`, `SMS_DRIVER`/`EMAIL_DRIVER`, permission `auth:sign-in:manage`, error code `SERVICE_UNAVAILABLE`
