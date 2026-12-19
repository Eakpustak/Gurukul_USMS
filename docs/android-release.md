# Releasing the Android app

`.github/workflows/android-release.yml` builds the signed bundle (`.aab`) Google Play takes. It starts by hand, only from `main`, runs every test, and waits for a person to approve before it can use the signing key. **It never sends anything to Google:** you upload the bundle in Play Console.

**Status, 2026-12-19:** written, not run yet. It needs the key and the settings below. Nothing has been published.

## Set up once

### 1. The upload key

Make it on your own computer, not on a server or in a chat. Anyone with this key and the Play account can release as Gurukul.

```
keytool -genkeypair -v -keystore gurukul-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

It asks for a password (use a long one from a password manager) and a name (EakPustak). Then read its fingerprint, the line `SHA256:`

```
keytool -list -v -keystore gurukul-upload.jks -alias upload
```

Keep **two backups in two places**, for example an encrypted USB stick in a locked drawer and the company password manager. Keep the password apart from the file. Never commit it or send it by email or WhatsApp.

### 2. GitHub

Settings → Environments → New environment, named exactly `android-release`:

- **Required reviewers:** whoever may release. Without this nobody is asked.
- **Deployment branches:** selected branches, `main` only.
- **Secrets**, here in the environment and not in the repository's own list, or any workflow could read them:

| Secret                      | Value                                        |
| --------------------------- | -------------------------------------------- |
| `ANDROID_KEYSTORE_BASE64`   | What `base64 -w0 gurukul-upload.jks` prints  |
| `ANDROID_KEYSTORE_PASSWORD` | The password                                 |
| `ANDROID_KEY_ALIAS`         | `upload`                                     |
| `ANDROID_KEY_PASSWORD`      | The same password, unless you chose a second |

- **Variable** `ANDROID_UPLOAD_CERT_SHA256`: the fingerprint. The workflow refuses a bundle signed with any other key.

`GOOGLE_SERVICES_JSON` stays a repository secret (`android-build.md`).

> Check GitHub's plan before making the repository private again: on smaller plans, private repositories don't have required reviewers. The workflow would then run without asking.

### 3. Google Play

Create the app and turn on **Play App Signing** with a key Google makes. Google then signs what people install, and our key only proves that an upload is ours. If ours is lost or stolen, Google can replace it. The rest is in `google-play-checklist.md`.

## Each release

1. In a pull request, raise `VERSION_NAME` and `VERSION_CODE` in `apps/web/android/version.properties`, and write the changes in `CHANGELOG.md`. Merge it.
2. Wait until the server has been deployed: the app needs its API.
3. Actions → **Android release** → Run workflow, on `main`, and type the version.
4. When the tests have passed, the reviewer approves.
5. Download the result. It holds `app-release.aab` and `mapping.txt`, which makes crash reports readable. GitHub keeps them for 90 days, so keep a copy.
6. Play Console → Testing → **Internal testing** → new release → upload both. Install it from Play on a phone and go through the list below.
7. Promote the same release to closed testing, then production. Start at 10 % of people, look at crashes for a day or two, then go on.

The workflow tags the commit `android-v<name>+<code>` and refuses a `VERSION_CODE` that was already used.

### Before production

- [ ] First start: school code and QR
- [ ] Parent: sign in with a code, home, a child's attendance, homework with a photo, notices, fees, a receipt saved and printed
- [ ] Staff: sign in with two-step, mark attendance
- [ ] A notification arrives with the app closed, shows no name, and opens the right page
- [ ] No connection, then back
- [ ] Change school; sign out; delete account
- [ ] An online payment from start to receipt, with each gateway schools use: a UPI app, a card with the bank's check, net banking; also closing the page without paying, and opening the app from its icon half-way
- [ ] The checks in `mobile-security.md`, when native code changed

## When something is wrong

**Play has no way back to an older version.** A phone never installs a lower `VERSION_CODE`.

1. **Stop the rollout** in Play Console. Nobody else gets the release.
2. If the server is at fault, roll it back (`DEPLOY-OCI.md`). Phones need nothing.
3. If the app is, revert the change, raise `VERSION_CODE`, and release again.

## Update notices

The app asks the server for the newest and the oldest allowed version. Set them only **after** the release is at 100 %, or people are told to get an update they can't find. In EakPustak's console: Services → Android app versions. Raise the oldest allowed version only when an old app would do harm, because it locks people out until they update.

## No updates past Google

The pages are part of the bundle. We looked at Capgo and Capawesome, which change them without a release, and left them out: whoever held that channel could change the app on every phone. Most fixes are on the server and need no release.

## Problems

| Message                                    | Reason                                                                    |
| ------------------------------------------ | ------------------------------------------------------------------------- |
| `Releases are built from main only`        | The workflow was started on another branch                                |
| `main has version …, not the one typed`    | `version.properties` wasn't raised, or the pull request isn't merged      |
| `VERSION_CODE must be higher than …`       | That code was released before                                             |
| `… isn't set`                              | The secret is missing, or isn't in the `android-release` environment      |
| `Signed with another key`                  | The key or the fingerprint in GitHub is wrong. Don't upload; find out why |
| Play: "Version code has already been used" | It was uploaded once, even to a test. Raise it                            |
