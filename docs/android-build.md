# Building the Android app

You need Node 24, pnpm, Java 21 and the Android SDK (Android Studio brings the last two). Without them, let GitHub build it.

## On GitHub

`.github/workflows/android-build.yml` runs on pull requests that touch the web code, or by hand (Actions → Android test build → Run workflow). It

1. builds the pages and the app, and runs Android's code checks;
2. builds the shrunk release version too, unsigned, to see that it still builds;
3. starts the app on an emulator: secure storage, backups off, and the school screen appears.

Download **gurukul-test-app** from the run's page, unzip it and open the `.apk` on a phone. Android asks to allow installing from that source. It is called **Gurukul test** and sits beside the real app. It uses the live server, so use a demo school.

## On a computer

```
pnpm install
pnpm --filter @usms/web build:app      # pages → dist-app → the Android project
cd apps/web/android && ./gradlew assembleDebug
```

Another server: `VITE_API_URL=https://staging.example.in pnpm --filter @usms/web build:app`. It must be https, and the server's `APP_ORIGINS` must contain `https://localhost` (it does by default).

## Versions

`apps/web/android/version.properties`: `VERSION_NAME` is what people see and what the version check compares. `VERSION_CODE` must go up with every upload to Google Play.

Android 8 or newer, with Android System WebView 111 or newer. With an older one the app asks to update it (`public/old-webview.html`).

## After changing Capacitor packages

Run `build:app` and commit what changed in `apps/web/android`. The GitHub build fails when it's out of date.
