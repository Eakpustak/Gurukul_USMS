# Module: `core.auth` — Sign-in & sessions

- **Status:** Beta · **Phase:** 0 · **Version:** 0.1.0
- **Group:** core 🔒 (locked) · **Depends on:** —

## 1. Purpose

Lets staff sign in with email + password and stay signed in safely: short-lived access tokens, rotating refresh cookies, sign-out that kills the session everywhere it was copied.

## 2. Users & stories

- As **any staff member**, I want to sign in with my school email so that I reach my work.
- As **Super Admin**, I want a stolen refresh cookie to stop working the moment it's reused.

## 3. Scope

**In:** email/password login, refresh rotation + reuse detection, logout, `/me` (theme/locale). **Out (later):** parent phone OTP (Phase 2), forgot/reset password, TOTP 2FA (Phase 9), logout-all.

## 5. Data

`users` (shared kernel: `failed_logins`, `locked_until` for lockout) · `sessions` (`family_id`, `refresh_hash` sha-256, `rotated_at`, `revoked_at`).

## 6. API

| Method    | Path                   | Auth                                                                | Notes                                                                            |
| --------- | ---------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| POST      | `/api/v1/auth/login`   | public, rate-limited (`AUTH_RATE_LIMIT_PER_MIN`, default 10/min/IP) | sets `usms_rt` cookie (httpOnly, SameSite=Lax, path `/api/v1/auth`)              |
| POST      | `/api/v1/auth/refresh` | cookie + allowed `Origin`                                           | rotates cookie; reuse of a rotated token after 10 s grace → whole family revoked |
| POST      | `/api/v1/auth/logout`  | cookie + allowed `Origin`                                           | revokes the family, clears cookie, audited                                       |
| GET/PATCH | `/api/v1/me`           | bearer                                                              | theme `dark                                                                      | light | system`, locale `en | hi  | or` |

Errors: `401 UNAUTHENTICATED` (always the same message for unknown email / wrong password / locked account — no enumeration), `403 FORBIDDEN` (bad Origin), `429 RATE_LIMITED`.

## 7. Security notes

argon2id (m=19 MiB, t=2, p=1) · access JWT HS256 15 min (`sub`, `sid`) · 5 failures → 15 min lock · timing-equalised for unknown users · access token kept in memory only on the web; tabs share it over `BroadcastChannel` and serialise refresh with Web Locks.

## 8. Events

**Publishes:** — (audit entries `auth.login`, `auth.logout`).

## 12. Acceptance criteria

- [x] Sign in / refresh / sign out work end-to-end (integration tests)
- [x] Reuse detection revokes the family; CSRF Origin check on cookie routes
- [x] Lockout after 5 failures; generic errors

## 14. Changelog

- 0.1.0 — initial (Phase 0)
