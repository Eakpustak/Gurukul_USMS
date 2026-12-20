# Building the Android app

You need Node 24, pnpm, Java 21 and the Android SDK (Android Studio brings the last two). Without them, let GitHub build it.

## On GitHub

`.github/workflows/android-build.yml` runs on pull requests that touch the web code, or by hand (Actions → Android test build → Run workflow). It

1. builds the pages and the app, and runs Android's code checks;
2. builds the shrunk release version too, unsigned, and tries the signing with a key it throws away;
3. starts the app on an emulator: secure storage, backups off, and the school screen appears.

Download **gurukul-test-app** from the run's page, unzip it and open the `.apk` on a phone. Android asks to allow installing from that source. It has the same name as the app from Google Play (`com.eakpustak.gurukul`) but another signature, so a phone holds only one of the two: uninstall one before installing the other. It uses the live server, so use a demo school.

## On a computer

```
pnpm install
pnpm --filter @usms/web build:app      # pages → dist-app → the Android project
cd apps/web/android && ./gradlew assembleDebug
```

Another server: `VITE_API_URL=https://staging.example.in pnpm --filter @usms/web build:app`. It must be https, and the server's `APP_ORIGINS` must contain `https://localhost` (it does by default).

## Versions

`apps/web/android/version.properties`: `VERSION_NAME` is what people see and what the version check compares. `VERSION_CODE` must go up with every upload to Google Play. Releasing is in `android-release.md`.

Android 8 or newer, with Android System WebView 111 or newer. With an older one the app asks to update it (`public/old-webview.html`).

## After changing Capacitor packages

Run `build:app` and commit what changed in `apps/web/android`. The GitHub build fails when it's out of date.

## Firebase (notifications)

Once, by whoever owns EakPustak's Google account. Without it everything else works.

1. At `console.firebase.google.com`, create a project. Google Analytics isn't needed: leave it off.
2. Add the Android app `com.eakpustak.gurukul`. Every build has this name; there is no separate test app.
3. Download `google-services.json`. In GitHub: Settings → Secrets and variables → Actions → new secret `GOOGLE_SERVICES_JSON`, with the whole file. On your own computer, put it in `apps/web/android/app/`; git ignores it.
4. Project settings → Service accounts → Generate new private key. In EakPustak's console: Services → Phone notifications → paste the whole file → Save → Check the key. Then delete the download: whoever has it can send notifications in the app's name.
5. Install the test app, sign in, agree to notifications, close the app, and publish a notice to that person.

Pull requests from outside contributors don't get the secret, so their test apps have no notifications.
