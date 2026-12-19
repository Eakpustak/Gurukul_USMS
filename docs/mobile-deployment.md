# The Android app and the server

The app has no server of its own: it calls the same API as the website, at `https://gurukul.eakpustak.com/api`.

## What the server needs

| Setting          | Value                                                         | Without it                              |
| ---------------- | ------------------------------------------------------------- | --------------------------------------- |
| `APP_ORIGINS`    | `https://localhost` (the default)                             | The app can't call the API              |
| `SECRETS_KEY`    | Set, as for the other sealed keys                             | Firebase's key can't be saved           |
| `PUBLIC_API_URL` | The public address, for payment and SMS webhooks              | Payments aren't confirmed by themselves |
| nginx            | Nothing new. `X-Forwarded-For` replaced as in `DEPLOY-OCI.md` |                                         |
| Firebase key     | Console → Services → Phone notifications (`android-build.md`) | No notifications; everything else works |

## Which goes first

1. **The server, then the app.** People update their phones over weeks, so the API has to serve old apps too.
2. Add to the API; don't rename or remove what a released app uses. If that can't be avoided, raise the oldest allowed version once almost everyone has updated (`android-release.md`).
3. Rolling the server back is safe while no released app needs the newer API.

## After a deploy

```
curl -s "https://gurukul.eakpustak.com/api/v1/app-version?version=1.0.0"
```

answers with JSON. Then sign in with the app at the demo school.
