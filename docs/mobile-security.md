# Security of the Android app

Decisions are in ADR-030. **Status:** the server side and the app are written. Nothing here has been tested on a real phone yet.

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

## In place in the app

| Risk                               | What stops it                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Reading the token from the phone   | AES-256-GCM with a key in the Android Keystore (`SecureStore`); phone backups are off                   |
| Tokens in the phone's log          | Capacitor's logging is off (`loggingBehavior: 'none'`), as it writes what plugins are given             |
| Foreign code in the pages          | The website's CSP, in the page; only the gateways' own scripts are allowed. No remote code updates      |
| A QR code that leads somewhere     | Read as a school code only; an address is refused                                                       |
| Unencrypted connections            | `usesCleartextTraffic` false, no mixed content, the system's certificate check untouched                |
| Documents left on the phone        | Opened files sit in the app's private cache and are deleted at the next start; others get one file only |
| File links in a browser's history  | Files are fetched by the app and shown in a viewer; the link isn't passed on                            |
| The last school's data in the next | Changing school ends the session and clears storage and memory                                          |

| Details on a locked screen | Pushes say only that something is new, with the school's name; the rest is fetched after the tap, by the person signed in |
| Pushes to a phone that changed hands | One phone belongs to one sign-in; signing out, "sign out everywhere", a disabled login or an expired session stops them |

Permissions: internet, the camera when someone scans or takes a photo, and notifications when someone agrees. Firebase's server key is sealed in the platform console (`SECRETS_KEY`) and never in the app; `google-services.json` holds only public identifiers, and stays out of the repository all the same.

## To build and check

- Signing keys only in GitHub Secrets, with two backups
- Security review on real phones (Burp, MobSF, adb)
