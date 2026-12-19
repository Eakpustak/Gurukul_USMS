# How the Android app is built

Decisions are in ADR-030. **Status:** the project, the school screen and the phone parts are written. It has been tried in a phone-sized browser with a pretend phone, not on a real one yet.

The app is the website's own code in a Capacitor 9 shell. The pages are inside the app; only data comes from `https://gurukul.eakpustak.com`. There are no remote code updates: a new version comes through Google Play.

## Where things are

| Part                                     | Where                                                             |
| ---------------------------------------- | ----------------------------------------------------------------- |
| Android project                          | `apps/web/android/` (in git; built files and copied pages aren't) |
| Settings                                 | `apps/web/capacitor.config.ts`                                    |
| Our native code                          | `PhonePlugin`, `SecureStore`, `MainActivity` (Java)               |
| What comes before the website's pages    | `apps/web/src/app/native/`                                        |
| "Is this the app?"                       | `isApp` in `apps/web/src/lib/app.ts`, fixed when building         |
| Page security rules (CSP) inside the app | `appPage` in `apps/web/vite.config.ts`                            |

## Starting

1. `startPhone` puts in the secure storage, the phone's save / open / print, and the Back button.
2. `AppGate` asks for the newest version. A required update stops here; no answer never does.
3. No school yet → `SchoolPage`: type the code or scan its QR, then confirm the name and logo.
4. `ConnectionGate` waits for the first refresh. Without a connection it shows "No connection", and nobody is signed out.
5. From here on it is the website.

**Change school** (sign-in page) ends the session, forgets the school and everything kept on the phone except light / dark, and starts again.

## What the phone does differently

| On the website           | In the app                                                                        |
| ------------------------ | --------------------------------------------------------------------------------- |
| Download                 | Android asks where to save; no storage permission needed                          |
| PDF or photo in a tab    | Opens in the phone's own viewer; the copy is deleted the next time the app starts |
| Our own page in a tab    | Opens in the app; Back returns                                                    |
| Print                    | Android's print window, also "Save as PDF"                                        |
| Back                     | Closes an open dialog, then goes back; from a first page it leaves the app        |
| Google sign-in           | Hidden (ADR-030 (7))                                                              |
| Photo or file to hand in | Android's chooser, with the camera                                                |

## Only two ready-made plugins

`@capacitor/app` (version, Back) and `@capacitor/barcode-scanner` (QR). Storage, files, print and bar colours are about 300 lines of our own instead of five more packages, because the token passes through them.

## Not built yet

Push notifications, account deletion, a QR code for schools to print, the console's screen for app versions, the signed release. Online payments haven't been tried in the app.
