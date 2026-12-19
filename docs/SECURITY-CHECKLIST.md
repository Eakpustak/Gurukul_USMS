# Security checklist (self-review against OWASP ASVS level 2)

Reviewed by reading the code on 2026-12-19. This is our own review, not a penetration test. **Met** says where; **Open** says what is missing.

| Area                                                 | State | Where / what is missing                                                        |
| ---------------------------------------------------- | ----- | ------------------------------------------------------------------------------ |
| Passwords: length, hashing, easy ones refused        | Met   | argon2id; `PasswordSchema`, `weak-password.ts`                                 |
| Passwords: checked against leaked lists              | Open  | Needs an outside service or a large list; decide before launch                 |
| Lockout and sign-in rate limits                      | Met   | 5 misses lock for 15 min, codes included; 10/min per address                   |
| Second factor for powerful roles                     | Met   | ADR-027; needs `SECRETS_KEY` on the server                                     |
| Second factor for EakPustak operators                | Open  | Optional by decision, 2026-12-19 (ADR-025)                                     |
| Sessions: short, rotating, revocable                 | Met   | 15-min token, rotating httpOnly cookie, reuse ends the session                 |
| Forgot password by email                             | Open  | The office or Super Admin resets it by hand                                    |
| Every route needs sign-in and a permission           | Met   | `guards`, module toggle contract test                                          |
| One school can't read another's data                 | Met   | Row-level security, `tenancy.test.ts`                                          |
| Parents reach only their own children                | Met   | `own-children` checks and tests in each module                                 |
| Input checked on every route                         | Met   | Zod schemas; 1 MB default body limit                                           |
| SQL injection                                        | Met   | Prisma; raw SQL is parameterised                                               |
| XSS                                                  | Met   | React escaping, CSP without inline scripts                                     |
| CSRF                                                 | Met   | SameSite cookies and Origin check; console needs its own header                |
| Uploads: type by content, size limits, private links | Met   | `core.files`; links expire                                                     |
| Uploads scanned for viruses                          | Open  | No scanner connected                                                           |
| Secrets sealed at rest                               | Met   | AES-256-GCM, `SECRETS_KEY` (ADR-023)                                           |
| Audit on changes, can't be edited                    | Met   | `audit_logs` is append-only for the app                                        |
| Views of sensitive records logged                    | Met   | Health records, data copies, salary bank file; Audit log filter                |
| No personal details in logs                          | Met   | pino redaction                                                                 |
| Payment webhooks signed, orders confirmed            | Met   | Each `PaymentGateway` adapter                                                  |
| Dependencies and secrets scanned                     | Met   | `pnpm audit` and gitleaks in CI                                                |
| Static analysis                                      | Met   | Semgrep in CI, blocks on findings                                              |
| Image scan                                           | Open  | Trivy reports on pull requests; make it block once its first findings are read |
| Alerts on unusual activity                           | Met   | In-app alerts, `SECURITY.md §7a`                                               |
| Encrypted backups, restore proven                    | Open  | Scripts are ready; the drill hasn't been run on the server                     |
| Penetration test                                     | Open  | Needs an outside tester                                                        |
