# SECURITY & PRIVACY

> We hold **children's data** and **money data**. Treat both as high-risk. Target: **OWASP ASVS Level 2**.

## 1. Threat model (top risks)

| Threat                 | Example                                  | Controls                                                                                                                |
| ---------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Account takeover       | Weak/stolen password, SIM-swap on OTP    | argon2id, breach-password check, rate limit + lockout, 2FA for privileged roles, OTP TTL 5 min/3 tries, session revoke  |
| Broken access control  | Parent reads another child               | Scope filters in repo layer, guardian-link validation, RBAC tests                                                       |
| Payment fraud/bugs     | Double charge, forged webhook            | Idempotency keys, signature verification, append-only ledger, reconciliation, alerts                                    |
| Data leak              | DB dump, S3 bucket public, logs with PII | Private buckets + signed URLs, log redaction, encrypted backups, least-privilege DB user                                |
| Injection / XSS / CSRF | Notice HTML, import CSV                  | Zod validation, parametrised queries (Prisma), HTML sanitiser (allow-list), CSP, SameSite cookies, CSV formula escaping |
| Insider misuse         | Staff browsing celebrity-kid records     | Audit logging, "reason for access" on sensitive views, anomaly alerts                                                   |
| Upload abuse           | Malware, huge files                      | MIME sniffing, size caps, AV hook, store outside web root, random keys                                                  |
| Supply chain           | Malicious npm package                    | Lockfile, Renovate/Dependabot, `pnpm audit`, pin actions by SHA, SBOM                                                   |
| Availability           | Bulk SMS/PDF job floods API              | Separate worker, queue limits, rate limiting                                                                            |

## 2. Authentication

- Passwords: argon2id; min 10 chars; easy-to-guess ones are refused (known words with digits or symbols, key runs, repeats, numbers only; `packages/shared/src/weak-password.ts`), checked offline. Not checked against lists of leaked passwords. No forced rotation (NIST 800-63B).
- Access token JWT **15 min**; refresh **rotating**, stored hashed, httpOnly + Secure + SameSite=Lax cookie; reuse detection → revoke family.
- Android app (ADR-030): same sign-in service, refresh token in the body instead of a cookie, sessions marked `web` or `android` and never interchangeable. Details in `mobile-security.md`.
- Two-step sign-in (TOTP, ADR-027) mandatory for Super Admin, Principal and Accountant after 14 days; other staff may turn it on. It follows the password, Google and texted codes alike. Ten one-time recovery codes, kept only as HMACs; the app's secret is sealed with `SECRETS_KEY`. Wrong codes count towards the same lockout as wrong passwords. Without `SECRETS_KEY` nobody can set it up, so the rule isn't enforced: set the key in production.
- Parent OTP: 6 digits, 5-min TTL, per-phone + per-IP throttle, generic responses (no user enumeration). A provider failure answers the same as success (logged, masked).
- Google sign-in (ADR-021): ID token checked on the API (JWKS, issuer, audience, expiry, `email_verified`); matches an existing login by email only, never creates one; per-school switch, off by default.
- Break-glass Super Admin: offline-stored credentials, usage alerts.

**Platform console (ADR-025).** EakPustak operators sign in at `/platform` with their own accounts, which are not school logins. They use a password of at least 12 characters, plus an authenticator app (TOTP) when they turn it on; turning it off needs the password. Five misses lock the account for 15 minutes. The session is an httpOnly `SameSite=Strict` cookie, path `/api/v1/platform`, lasting 8 hours, with its own JWT audience, and every call needs the `X-USMS-Platform` header. School and console sessions never work on each other's routes. Operators are created only by `pnpm platform:operator` on the server. Email, SMS and Google settings set in the console (platform default or per school) keep passwords and tokens sealed with `SECRETS_KEY`; they are write-only and never audited. Deleting a school needs the operator's password (and authenticator code) and the school's address typed in; it is erased 30 days later, including its audit rows, and the platform log keeps only its name and address. Giving a school's Super Admin a new password (ADR-025 (8)) needs the same re-check; the console lists only the school's Super Admins (name, email, status), the new password is shown once and must be changed at the next sign-in, the old one and every session stop at once, and both the platform log and the school's own audit log record it, never the password.

## 3. Authorization

See `RBAC.md`. Deny by default. Every route declares permission or is explicitly `public`.

**School isolation (ADR-020).** Many schools share one deployment and database, and Postgres enforces the boundary. Every request runs in a tenant scope. Its school comes from the access token's `sch` claim, or for sign-in from `X-School`, the subdomain or `DEFAULT_SCHOOL`. Each query runs as role `usms_app` with `app.school_id` set locally to that transaction, and row-level security hides every other school. An unknown school matches no rows. A token used at another school's address gets 401. Suspended schools can't sign in or use tokens. Signed file links include the school in their HMAC. SSE events reach only the school's own clients. Accounts are per school: the same email at two schools is two accounts. Operators manage schools (add, rename, suspend) and see only per-school counts, never data inside a school; the request role has no access to the operator tables. Foreign-key checks bypass RLS, so services must load a referenced row through the scoped client (404 if it isn't theirs) before linking to it.

## 4. Data protection

- TLS 1.2+ everywhere (HSTS). DB & backups encrypted at rest (disk/provider-level + `pgcrypto` for chosen columns).
- Secrets via env/secret manager; never in git (`.env` ignored; `.env.example` only).
- Field-level encryption for: guardian income, health notes, ID-number columns (app-level AES-GCM, key in secret store, rotation plan).
- **Logs**: pino redaction (`password`, `token`, `authorization`, phone, DOB, Aadhaar). No PII in error trackers.
- Backups: nightly, 30-day retention (+ monthly 12), **restore drill each term**, stored off-host.

## 5. Application hardening

- Helmet headers; strict **CSP** (no inline scripts), `Referrer-Policy`, `Permissions-Policy`. Web headers live in `apps/web/security-headers.conf` and are included in every nginx `location` that adds headers (nginx drops server-level `add_header` there). The only third-party origin is `accounts.google.com/gsi/*` for Google sign-in. `Permissions-Policy` allows the camera to our own pages only (library barcode scanning). The API also asks `openlibrary.org` for book details and covers: only an ISBN is sent.
- CORS allow-list only (`CORS_ORIGINS` with cookies; `APP_ORIGINS`, the phone app, with tokens only); CSRF protection for cookie-auth routes (double-submit/Origin check).
- Rate limits: auth 10/min per address (`AUTH_RATE_LIMIT_PER_MIN`), OTP also per phone, everything else 3,000/min per address (`API_RATE_LIMIT_PER_MIN`; high because a school often shares one address). Counts are per API instance. The outer nginx overwrites `X-Forwarded-For`, so an address can't be faked: keep that line.
- The caller's address comes from our own proxies only (`trustProxy` takes private addresses); nginx on the server also replaces `X-Forwarded-For`.
- Answers carry `Cache-Control: no-store` unless a route sets its own.
- Input limits: body size, array sizes, pagination caps, regex-safe validators.
- Output: HTML notices sanitised server-side **and** client-side; PDFs generated from trusted templates only.
- File downloads: `Content-Disposition`, `X-Content-Type-Options: nosniff`, signed URL TTL ≤ 5 min.

## 6. Audit & monitoring

- Immutable `audit_log` (no UPDATE/DELETE grants to app role).
- Alert on: failed-login bursts, role changes, receipt cancels, bulk exports, module toggles, off-hours admin activity.
- Sentry for errors (PII scrubbed), uptime ping on `/ready`, DB/disk alerts.

## 7. Privacy & compliance (India)

- **DPDP Act 2023** principles: lawful purpose, **verifiable parental consent for minors' data**, data minimisation, accuracy, storage limitation, breach notification, grievance contact.
- Consent records (`prv_consents`: what, who, when, version; add-only); privacy notice on the parent app's home (`modules/privacy.md`).
- No behavioural tracking/advertising on children; no third-party analytics that fingerprint students.
- Photo/gallery use requires consent flag; default = not public.
- Data-principal rights: export a student's data (`data-tools`), correction requests, erasure after leaving, approved by the principal (receipts, marks and certificates kept; `modules/privacy.md §13`).
- Retention schedule documented and enforced by jobs.
- ⚠️ _This is an engineering checklist, not legal advice — get a lawyer's review before go-live._

## 7a. Alerts on unusual activity

Decided 2026-12-19. In-app notifications, raised inside the audited change (`core-audit/services/alerts.ts`):

| What                                                                                                            | Told                   | When                                                                                                            |
| --------------------------------------------------------------------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------- |
| A staff login locks after 5 wrong passwords or codes                                                            | Super Admin, Principal | Once a day per login. Parent locks are only in the audit log                                                    |
| One person opens many sensitive records                                                                         | Super Admin, Principal | Once a day, at the 50th opening (`SENSITIVE_VIEWS_PER_DAY`) of health records, data copies or salary bank files |
| Someone is given Super Admin, Principal or Accountant; what a role can do is changed; two-step sign-in is reset | Super Admin, Principal | Each time                                                                                                       |
| Sign-in from a new device                                                                                       | Only the person        | Each time, except their first ever                                                                              |

A device is a browser with our random `usms_dv` cookie (only its hash is kept, `auth_devices`; forgotten after 400 unused days). Clearing cookies or a private window counts as new. The cookie signs nobody in. The limit of 50 is our starting point; tune it after the pilot.

Also decided 2026-12-19: the authenticator app stays optional for EakPustak operators, and operators get no access to a school's data (no support sessions).

## 8. Secure SDLC

- PR checklist includes security items; CODEOWNERS on `core-auth`, `core-rbac`, `fees`.
- CI: lint, typecheck, tests, `pnpm audit`, secret scan (gitleaks), SAST (CodeQL/Semgrep), container scan (Trivy).
- Dependency updates weekly; critical CVEs patched ≤ 72 h.
- Pen-test before launch and after major payment changes.
- Incident response: runbook in `DEVOPS.md §8`; 72-h breach assessment clock.

## 9. Payments (PCI scope minimisation)

Card data **never touches our servers** — hosted gateway checkout/UPI intents only (SAQ-A-like). Store gateway refs + last4 only. Webhooks verified (HMAC), replay-protected, processed idempotently. Daily reconciliation job compares gateway settlement vs ledger (planned).

**Built (fees slice 11, ADR-023):** Razorpay Standard Checkout only. A payment counts after the server verifies the checkout signature and fetches the payment from the gateway, or on an HMAC-verified webhook (stored once per event id, payer email/phone/VPA stripped). Amounts come from the server's order, never the browser. Per-school gateway secrets are sealed with AES-256-GCM (`SECRETS_KEY`, school id as associated data), write-only in the API and never audited or logged. CSP allows only Razorpay's checkout script and frames.

## 10. Operational privacy controls for school workflows

- Keep a versioned guardian consent register: purpose, notice version, verified guardian, collection channel, timestamp, evidence and withdrawal.
- Separate circular acknowledgement from affirmative consent; do not infer consent from opening a notice or receiving a message.
- Parent access is always resolved through verified guardian-student links. Pickup authorisations are time-bound, revocable and checked at the gate.
- Contact correction, data export, correction and erasure/anonymisation requests use identity verification, review, retention checks and an auditable completion record.
- Do not collect full Aadhaar by default. The database baseline remains `aadhaar_last4` only unless a documented legal requirement and security review approve otherwise.
- Health, discipline, family-court restrictions and pickup records require least-privilege access and sensitive-access audit events.
- CSV/XLSX exports must neutralize spreadsheet formulas; export files use expiring links and are re-authorized at download.
- Backup success means restore has been verified. Run periodic restore drills and record results; a successful backup job alone is insufficient.
- Treat DPDP and other regulatory requirements as legal/compliance work requiring qualified review; product controls do not by themselves certify compliance.
