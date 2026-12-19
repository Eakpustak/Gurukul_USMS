# API for the Android app

Decisions are in ADR-030 (`DECISIONS.md`). The exact shapes are in `packages/shared/src/schemas/mobile.ts` and the OpenAPI file. Everything else the app uses is the same API as the website.

**Status:** built; the app itself is in `android-architecture.md`.

## On every request

- Base address: `https://gurukul.eakpustak.com`
- `X-School: <code>` once a school is chosen. The sign-in endpoints below answer `400` without it.
- `Authorization: Bearer <accessToken>` once signed in. A token used with another school's code gets `401`.
- No cookies.

## Before signing in

| Endpoint                                | Body or query               | Answer                                                |
| --------------------------------------- | --------------------------- | ----------------------------------------------------- |
| `POST /api/v1/mobile/schools/resolve`   | `{ code }`                  | `{ slug, name, logoUrl, colours, lightShade }`        |
| `GET /api/v1/app-version?version=1.2.0` | `platform` (only `android`) | `{ latest, minimum, storeUrl, update }`               |
| `GET /api/v1/auth/methods`              | —                           | How people may sign in at this school (as on the web) |

- An unknown school and a paused one both answer `404`. The limit is three times `AUTH_RATE_LIMIT_PER_MIN` per address.
- `logoUrl` is a path on the same address and works for a few minutes.
- Schools print their QR code from Settings → Android app → Poster (`AppPosterPage.tsx`).
- A QR code holds a school code. The app must check it is a code and never use it as an address.
- `update` is `none`, `optional` or `required`. Until an operator sets the versions it is always `none`. If the request fails, the app carries on.
- Operators set the versions with `PUT /api/v1/platform/app-version`. In the console: Services → Android app versions.

## Signing in

| Endpoint                       | Body                                     |
| ------------------------------ | ---------------------------------------- |
| `POST /auth/mobile/login`      | `{ email or phone, password }`           |
| `POST /auth/otp/request`       | `{ phone or email }` (same as the web)   |
| `POST /auth/mobile/otp/verify` | `{ phone or email, code }`               |
| `POST /auth/mobile/google`     | `{ credential }` (not used in version 1) |
| `POST /auth/mobile/two-step`   | `{ challenge, code }`                    |

Each also takes `deviceToken`, if the phone has one. The answer is either `{ twoStepNeeded, challenge }` or:

`{ accessToken, expiresIn, user, refreshToken, refreshExpiresAt, deviceToken }`

Keep `accessToken` in memory, and `refreshToken` and `deviceToken` in secure storage. `deviceToken` stays after signing out, so the next sign-in isn't reported as a new device. It signs nobody in.

## Staying signed in

`POST /auth/mobile/refresh` with `{ refreshToken, nextToken }`:

1. Make `nextToken`: 32 random bytes, base64url without padding (43 characters).
2. Save it in secure storage beside the current token, **before** sending.
3. Send both. On `200`, `nextToken` is the current token; forget the old one.
4. No answer? Send the **same pair** again. The server gives back the same session.
5. On `401`, go to the sign-in page.

Never send an old token with a different `nextToken`. The server takes that as a stolen token and ends the whole sign-in. Run one refresh at a time.

`POST /auth/mobile/logout` with `{ refreshToken }` signs out this phone only.

## Notifications on the phone

| Call                       | What it does                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------- |
| `PUT /notifications/phone` | `{ token }`: this sign-in's notifications go to this phone. `409` for a website sign-in |
| `GET /notifications/:id`   | What a tapped push was about. `404` if it isn't this person's                           |

A push carries `data.n` (the notification's id) and `data.s` (the school code). `POST /auth/mobile/logout` stops them; there is no separate call to remove a phone.

## In the web code

The app runs the same screens as the website, so what differs sits in `apps/web/src/lib`:

| File           | Website                             | Phone app                                                               |
| -------------- | ----------------------------------- | ----------------------------------------------------------------------- |
| `address.ts`   | Same address (`VITE_API_URL` empty) | Built with `VITE_API_URL=https://gurukul.eakpustak.com`                 |
| `session.ts`   | `cookieSession`                     | `createAppSession(store)` in `app-session.ts`, put in with `setSession` |
| `documents.ts` | Downloads, tabs, print window       | The phone's own save, open and print, put in with `setDevice`           |

- Links to photos and files come from the API without an address. `unwrap` adds it to every answer, so screens use them as they are.
- ESLint stops `window.print()`, `window.open()`, `location.origin` and fixed `/api/…` addresses in screens. The console is website only and is left out.
- `createAppSession` needs storage backed by the Android Keystore. That is `SecureStore.java`; links that open in a new tab are handled in `src/app/native/hardware.ts`.
- The transport is `certain`: a refresh answers null only when the session has ended. Without a connection it throws, and nobody is signed out.

## Tests

`apps/api/test/mobile.test.ts`, with two schools. In `apps/web/src`: `lib/session.test.ts`, `lib/documents.test.ts`, `lib/offline.test.tsx` and `app/native/native.test.tsx` and `app/native/push.test.tsx`; the server's side of notifications is `apps/api/test/push.test.ts`. On an emulator: `PhoneTest.java`.

## Paying online

`POST /fees/children/:studentId/online-orders` with `browser: true` also answers `payPath` (`/pay/<school>#<secret>`). The app opens it in the phone's browser and asks `GET …/online-orders/:orderId` until it's paid. The page itself calls `POST /fees/online/pay/:school/open` and `/confirm` without a sign-in. Rules: ADR-031.
