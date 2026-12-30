# BharatSales AI: Known Limitations

This lists the current, verifiable limitations of the code on this branch. Each item names where to look. Keep it honest: remove an item only when the code fixes it.

## Product and features

- **Two rep apps with duplicated functionality.** The Android app (`apps/mobile`, Expo) and the field PWA (`apps/field-pwa`, React + Vite) implement the same rep workflows separately: beats, visits, attendance, orders and the offline queue. The mobile code is a port of the PWA's. Fixes have to be made twice, and the two can drift.
- **Roles are coarse.** There are five roles. Finance, auditor and read-only viewer are not separate roles, and there are no field-level permissions ([PERMISSION_MATRIX.md](PERMISSION_MATRIX.md)).
- **No AI or ML features.** Despite the product name, no AI model or external AI provider is integrated.
- **SSO is mock only.** `/auth/sso/google` and `/auth/sso/microsoft` are mocks that are only mounted with `MOCK_SSO_ENABLED=true` outside production. No real OAuth integration exists.
- **SMS OTP is not implemented.** `TwilioSMSProvider` logs "NOT sent" even when Twilio credentials are set. OTPs are delivered by email only (Brevo).
- **Email, SMS and WhatsApp need Brevo.** Without `BREVO_API_KEY`, emails (including scheduled reports) and notifications are only logged. Scheduled reports are CSV only, and are not sent while the free Render instance sleeps. WhatsApp sending also needs an approved Brevo WhatsApp sender and templates.
- **Unused shared packages.** `packages/business-rules`, `validation`, `config` and `i18n` are not imported by any app. There is no Hindi or other translation in the UIs.
- **No pagination.** List endpoints return full arrays scoped to the caller. This is fine at demo scale but will not scale to very large tenants.

## Mobile (Android)

- **Push notifications do not work end-to-end.** The app gets an Expo push token (`src/lib/registerPushNotifications.ts`) and the API stores it (`POST /auth/push-token`), but **the API never sends a push**: there is no Expo or FCM push call anywhere in `server`. Standalone Android builds also need Firebase Cloud Messaging (FCM) credentials configured in EAS (a `google-services.json` / FCM v1 key), and none are set up (`app.json` has no `googleServicesFile`). In-app notifications (`GET /notifications`) work.
- **No iOS build.** `app.json` has an iOS bundle id and permission strings, but no iOS build has been configured, signed or tested (no Apple credentials, no iOS-specific `eas.json` settings). Only Android APKs are distributed.
- **No background location.** `ACCESS_BACKGROUND_LOCATION` is blocked in `app.json`. Location pings for the live map are recorded only while the app is open during a working day.
- **Manual versioning.** `eas.json` uses `appVersionSource: "local"`, so `android.versionCode` in `app.json` must be bumped by hand before each distributed build. The current published build number is available on the [release page](https://github.com/rajak73/bharatsales-ai/releases/latest).
- **APK distribution is sideloading.** Users must allow "Install unknown apps". There is no Play Store listing.
- **The installed APK pins the API contract.** Shipped APKs call `https://bharatsales-ai.onrender.com` with fixed paths, so API routes and response shapes cannot change incompatibly.

## Field PWA

- Needs a browser with service-worker and IndexedDB support. Tokens are kept in `localStorage`.
- After a deploy, an already-installed PWA shows the new version only after it is reloaded once or twice, while the service worker installs the new build.

## Web dashboard

- **The live map polls.** `pages/dashboard/live-map` polls `GET /live-map/reps` every 5 seconds, skipping ticks while the tab is hidden, because a browser `EventSource` cannot send the Bearer token. The SSE endpoint `GET /live-map/stream` exists but is unused. Positions are only as fresh as the reps' last pings.
- **Few unit tests for `client`.** Vitest covers the session helpers, the id normaliser, the role guard, the route table, the beat planner, local dates, SEO tags, guide content, the navigation config and the Tailwind content scan (`git ls-files 'client/src/*.test.*'`). The pages themselves are covered only by the Playwright E2E suite in `e2e/`, which needs local servers and a seeded database.

## API and infrastructure

- **Render free plan:** the service sleeps after about 15 minutes idle, and the first request can take up to a minute. It runs a single instance. The cron jobs (`scheduler.ts`) run inside the API process, so scaling to several instances would run each job once per instance.
- **Batch sync endpoints are unused.** `GET /sync/pull` and `POST /sync/push` exist and are tested, but both field clients replay their queues through the regular endpoints ([OFFLINE_SYNC.md](OFFLINE_SYNC.md)).
- **Offline conflicts are not resolved interactively.** A rejected queued item becomes "failed" with the server's message, and the user can only retry or discard it.
- **No migrations framework.** Schema changes rely on Mongoose defaults. Restoring data means an Atlas backup.
- **No load testing, APM, log aggregation or alerting.** Monitoring is limited to the Render health check (`/health`) and Render logs.
