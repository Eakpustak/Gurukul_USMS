import type { CapacitorConfig } from '@capacitor/cli';

/** The Android app (ADR-030, docs/android-build.md). No `server.url`: the app carries its own files. */
const config: CapacitorConfig = {
  appId: 'com.eakpustak.gurukul',
  appName: 'Gurukul',
  // Its own folder, so the website's build (no API address) can never end up inside the app.
  webDir: 'dist-app',
  // Capacitor writes what plugins are given to the phone's log, and that includes tokens.
  loggingBehavior: 'none',
  // MainActivity keeps the page clear of the bars and the keyboard itself.
  plugins: { SystemBars: { insetsHandling: 'disable' } },
  android: {
    // The app's origin is https://localhost: in APP_ORIGINS on the API.
    allowMixedContent: false,
    // The styles need it (Tailwind 4). An older one shows public/old-webview.html.
    minWebViewVersion: 111,
  },
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
    cleartext: false,
    errorPath: 'old-webview.html',
  },
};
export default config;
