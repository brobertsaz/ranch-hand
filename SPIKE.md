# Phase 1 spike: running the airplane-mode test

Two phones (a Pixel and an iPhone) on the same Wi-Fi as the Mac running the API.

## 1. Start the API

```bash
cd api && docker compose up -d && bin/rails db:prepare && bin/rails s -b 0.0.0.0
```

Find the Mac's LAN IP with `ipconfig getifaddr en0`.

## 2. Install the app on each phone

The app uses native modules (MapLibre, SQLite, camera), so it needs a dev build. Expo Go won't work.

- **Pixel:** enable USB debugging, plug it in, run `cd mobile && npx expo run:android --device`. This needs a JDK 17.
- **iPhone:** plug it in, run `cd mobile && npx expo run:ios --device`. This needs Xcode and a signing team. A free Apple ID works, but the build expires after 7 days.

After installing, `npx expo start` serves the JavaScript. On first launch, enter `http://<lan-ip>:3000`, the invite code `BOBSRANCH`, and a name.

## 3. The acceptance test (from PLAN.md)

| # | Step | Pass when |
|---|---|---|
| 1 | Online: pan to the test area, tap **Download area** | The status line reads `complete 100%` |
| 2 | Airplane mode on, force-quit, reopen | Imagery still renders for that area |
| 3 | **+** → photo → kind/tag/note → **Save**, force-quit, reopen | The pin (dashed border = unsynced) and its photo are still there |
| 4 | Airplane mode off | The status line shows `pushed 2, photos ↑1`; the pin border turns solid |
| 5 | Other phone: tap **Sync** | The same pin appears; tapping it shows the photo |

Notes:
- In step 2, force-quit also kills the Metro connection on a debug build. To test a truly cold start offline, use a release build: `npx expo run:android --variant release` / `npx expo run:ios --configuration Release`.
- Offline packs use zoom levels 10 to 16 (USGS imagery stops at 16). Packs are capped at 6,000 tiles.
- A build allows plain HTTP only when `EXPO_PUBLIC_API_URL` is an `http://` address (see `mobile/app.config.js`). That's for talking to the Mac over LAN; every other build is HTTPS only.
- Test ride tracking on a release build (`./gradlew assembleRelease` in `mobile/android`). In a dev build, the ride's background location task starts React before the dev launcher does, and the launcher crashes on open ("App react context shouldn't be created before").

## The API on Railway

The API runs at **https://api.getranchhand.com**: Railway project `ranch-hand`, workspace Veteran Family Binder (Hobby). App builds point there by default. To point a build at the laptop, set `EXPO_PUBLIC_API_URL` in `mobile/.env.local`.

- **Services:** `api` (this repo, root folder `/api`), `Postgres`, and the bucket `ranch-photos` for pin photos and map tiles, wired in as the `S3_*` variables.
- **Deploys:** a merge to master that touches `api/` builds and deploys. `db:prepare` runs first, so migrations apply on their own.
- **Settings and keys:** variables on the `api` service. Changing one redeploys it.
- **Before 2026-12-22** it ran on Bob, the home Mac mini, at https://ranch.thebob.dev.

## Email on each sign-up

`SignupMailer` emails the owner through Resend. The `api` service on Railway needs `RESEND_API_KEY` and `SIGNUPS_NOTIFY_TO` (the address the Resend account was opened with). Without the key, sign-ups still save and nothing is sent.

## Notifications and Sign in with Apple

Both are built and switched off until their keys exist. Nothing breaks without them: the app runs, and the server skips a platform it has no key for.

**Android notifications** (free):
1. Add Firebase to the Google Cloud project the sign-in already uses (`ranch-hand-512121`) and register the Android app `com.getranchhand.app`.
2. Download `google-services.json` into `mobile/`. `app.config.js` picks it up; rebuild the app (`npx expo prebuild`, then `npx expo run:android`).
3. In Firebase, Project settings, Service accounts, make a private key. Put the whole JSON file's text in `FCM_SERVICE_ACCOUNT_JSON` on the `api` service on Railway.

**iPhone, once the Apple developer account is paid for:**
1. Turn on Sign in with Apple and Push Notifications for the app ID, and set the team in Xcode.
2. Set `EXPO_PUBLIC_APPLE_ENTITLEMENTS=1` in `mobile/.env.local`, then `npx expo prebuild` and rebuild. That puts both entitlements in the build, shows Sign in with Apple to owners, and asks for notifications.
3. Make an APNs key (.p8) and set `APNS_KEY` (the file's text), `APNS_KEY_ID`, `APNS_TEAM_ID` and `APNS_TOPIC` (the bundle ID) on Railway. Add `APNS_SANDBOX=1` while testing builds made from Xcode.
4. `APPLE_BUNDLE_ID` on Railway must match the app's bundle ID; it defaults to `com.getranchhand.app`.

A build pointed at a laptop over plain HTTP (`EXPO_PUBLIC_API_URL=http://…` in `mobile/.env.local`) is allowed cleartext; every other build is HTTPS only. Run `npx expo prebuild` after changing either setting.

## Tests

- API: `cd api && bundle exec rspec` (or `bin/ci` for RuboCop, RSpec, Brakeman and the gem audit).
- App: `cd mobile && npm test` runs the sync and database tests on Node's built-in SQLite (Node 22.13 or newer). `npm run typecheck` and `npm run lint` are the other two checks.
- GitHub runs all of it on every pull request (`.github/workflows/ci.yml`).
