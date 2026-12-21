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

| Risk                                 | What stops it                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Reading the token from the phone     | AES-256-GCM with a key in the Android Keystore (`SecureStore`); phone backups are off                                     |
| Tokens in the phone's log            | Capacitor's logging is off (`loggingBehavior: 'none'`), as it writes what plugins are given                               |
| Foreign code in the pages            | The website's CSP, in the page; only the gateways' own scripts are allowed. No remote code updates                        |
| A QR code that leads somewhere       | Read as a school code only; an address is refused                                                                         |
| Unencrypted connections              | `usesCleartextTraffic` false, no mixed content, the system's certificate check untouched                                  |
| Documents left on the phone          | Opened files sit in the app's private cache and are deleted at the next start; others get one file only                   |
| File links in a browser's history    | Files are fetched by the app and shown in a viewer; the link isn't passed on                                              |
| The last school's data in the next   | Changing school ends the session and clears storage and memory                                                            |
| Details on a locked screen           | Pushes say only that something is new, with the school's name; the rest is fetched after the tap, by the person signed in |
| Pushes to a phone that changed hands | One phone belongs to one sign-in; signing out, "sign out everywhere", a disabled login or an expired session stops them   |

Permissions: internet, the camera when someone scans or takes a photo, and notifications when someone agrees. Firebase's server key is sealed in the platform console (`SECRETS_KEY`) and never in the app; `google-services.json` holds only public identifiers, and stays out of the repository all the same.

## Review of 2026-12-19

Our own review, not a penetration test: the code, Capacitor's code under it, and the test app GitHub built for pull request 53 (its final manifest and every file in it). No phone, Burp or MobSF was used.

**Found and fixed**

| What                                                                                                         | How bad | Fix                                                                  |
| ------------------------------------------------------------------------------------------------------------ | ------- | -------------------------------------------------------------------- |
| The API believed any `X-Forwarded-For`. Only the server's nginx kept callers from dodging the sign-in limits | Medium  | `trustProxy` takes private addresses only (`request-safety.test.ts`) |
| Answers with personal data didn't forbid keeping them in a browser's or phone's cache                        | Medium  | `Cache-Control: no-store` unless a route says otherwise              |
| Photos taken in the app stayed on the phone, readable by apps with storage access on Android 8 and 9         | Medium  | Deleted at the next start and at sign-out                            |
| Opened documents stayed until the next start, also after signing out                                         | Low     | Signing out deletes them and the page cache (`Phone.forget`)         |
| On Android 8 to 10 another app could put a false page into our task                                          | Low     | Empty `taskAffinity`                                                 |
| The list of recent apps showed the last page                                                                 | Low     | Hidden on Android 13 and newer                                       |

**Looked at, nothing to fix:** no keys, tokens, demo logins or source maps in the app; no other app can start anything but the app itself; no unencrypted addresses; no other site runs inside the app, as payments open in the phone's browser with a link that works once (ADR-031); camera refused to other sites; web debugging only in the test app.

**Accepted**

- Screenshots are allowed: parents keep receipts and results that way.
- No certificate pinning. A renewed certificate could lock every phone out, and Android already refuses certificates a person adds.
- A rooted phone can read what its owner sees. The app doesn't check for root.
- The QR scanner (Google ML Kit) and Firebase send Google technical data about the app and phone, not what was scanned. Declare it in Google Play's Data safety form.

## Still to check on a real phone

Use the test app with a test school, never a real one.

1. **Traffic (Burp):** with Burp's certificate added to the phone, the app must refuse to connect. That is the pass.
2. **MobSF:** upload the bundle from the release workflow, or the test app until there is one. Compare its findings with the tables above.
3. **Storage (adb, test app):** `adb shell run-as com.eakpustak.gurukul ls -R` after signing out: nothing in `cache/documents`; `shared_prefs/gurukul.secure.xml` holds sealed text only.
4. **Log:** `adb logcat` while signing in and refreshing: no token, name or number.
5. **Shared phone:** sign out, sign in as another parent: nothing of the first one, no push for them.
6. **Lock screen:** a push shows the school's name and a fixed line only (for parents' health notices, "There's a health update about your child.": the area, never what happened).
7. **Recent apps:** blank preview on Android 13 and newer.
8. **An old phone (Android 8 or 9):** take a homework photo, hand it in, sign out; `Android/data/com.eakpustak.gurukul/files/Pictures` is empty.
9. **Payment page:** opens over the app without the link's secret in the address bar; the same link opened a second time says it can't be used; closing it returns to the app, also after a UPI app.

Signing keys stay only in GitHub Secrets, with two backups (`android-release.md`).
