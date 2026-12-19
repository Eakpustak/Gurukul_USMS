# Security of the Android app

Decisions are in ADR-030. **Status:** the server side is built. The app isn't, so nothing here has been tested on a phone yet.

## In place on the server

| Risk                                       | What stops it                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| An app token used as a web cookie, or back | `sessions.client`; each kind works only on its own endpoints                                      |
| A stolen refresh token                     | Rotated on every use, stored only as a hash. Reuse with another next token ends the whole sign-in |
| A retry mistaken for theft                 | The app names its next token first. Only the holder of both tokens can repeat the request         |
| A session used at another school           | Row-level security, the session's school, and the token's school against `X-School`               |
| Landing in the wrong school                | The app's sign-in endpoints refuse a request that names no school                                 |
| Another site using the app's origin        | `APP_ORIGINS` never gets cookies, and the cookie endpoints refuse it                              |
| Guessing passwords or codes                | The same limits and lockout as the website, counted together                                      |
| Guessing school codes                      | A rate limit, and one answer for unknown and paused schools                                       |
| Tokens in logs                             | Bodies aren't logged; the audit log keeps only that the app was used                              |

Whoever knows a school's code can see its name, logo and colours, as on its sign-in page.

## To build and check with the app

- Refresh token in Keystore-backed storage, left out of phone backups
- A content security policy inside the app
- QR codes read as a school code only, never as an address
- Changing school clears the session, caches and push registration
- Signing keys only in GitHub Secrets, with two backups
- Security review on real phones (Burp, MobSF, adb)
