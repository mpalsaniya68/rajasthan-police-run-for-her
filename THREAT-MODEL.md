# Threat model: Rajasthan Police Marathon 2027 Portal
<!-- threat-model-format: 1 -->

## System
Public registration, E-Pass, certificate verification, Expo kit handover, gate entry, and RFID race-timing portal for Rajasthan Police Marathon 2027 ("Run for Her").
Runs as a Node.js HTTP server (`server/server.js`) or Vercel serverless function (`api/index.js`) backed by MySQL/MariaDB (`server/db.js`) with a React/Vite SPA frontend (`src/`).
Operated by Rajasthan Police Headquarters (PHQ) and district/expo staff. `tests/` and `scripts/` do not ship to the web runtime.

## Principals
- P1 Public Runner / Unauthenticated Internet User: submits registration, OTP, E-Pass search, and certificate verification requests. Controls: HTTP body/query/headers. Trusted for: nothing.
- P2 Expo Volunteer / Gate Marshal (`EXPO_VOLUNTEER`, `GATE_MARSHAL`): authenticated staff at kit counters and entry gates. Controls: scanned bib/QR, kit handover, gate entry requests. Trusted for: counter/gate operations only (must not access Command Registry or race-clock controls).
- P3 District Admin (`DISTRICT`): authenticated district officer. Controls: filtered participant/export/analytics queries. Trusted for: their assigned `districtId` only.
- P4 PHQ / Super Admin (`PHQ`, `SUPER_ADMIN`): command-room administrators. Controls: race clocks, announcements, volunteer management, broadcasts, full exports. Trusted for: administrative actions after 2FA.
- P5 Timing Mat / Edge Agent (`X-Timing-Key`): on-site RFID reader gateway (`scripts/edge-agent.mjs`). Controls: timing scan batches. Trusted for: timing scan ingestion when presenting valid `TIMING_API_KEY`.

## Assets
- A1 Runner PII: mobile numbers, emergency contacts, DOB, masked IDs, and `id_hash` (DPDP Act protected).
- A2 Authentication & Verification Secrets: `APP_SECRET`, `EXPO_PASSCODE`, admin JWTs, 2FA `2fa.` tokens, and `otpVerificationToken`.
- A3 Registration & Race Integrity: 1-person-1-category rule, 5-per-mobile cap, kit-handover/gate-entry uniqueness, and official gun-start clocks / finish rankings.

## Wanted
- W1 Authentication, 2FA, or OTP bypasses, secret/OTP leaks in HTTP responses or logs. Where: S1, S2. Why: prevents unauthorized registration or admin takeover.
- W2 Cross-district IDOR or privilege escalation between `EXPO_VOLUNTEER`/`DISTRICT` and `PHQ`. Where: S2. Why: enforces strict RBAC and district data isolation.
- W3 SQL injection, path traversal, XSS in printable/HTML views, or race-condition bypasses on registration/kit/gate limits. Where: S1, S2, S3, S4. Why: protects PII and event integrity under load.

## Not wanted
- N1 `scripts/` and `tests/` local developer/simulator tooling. Reason: does not ship in production web runtime. Source: `Dockerfile` & `vercel.json`.
- N2 Intentional offline Expo caches in `IndexedDB` (`src/utils/offlineStore.js`). Reason: required for offline kit/gate scanning when venue connectivity drops; admin JWT remains in `sessionStorage`. Source: architecture decision.

## Validation
- V1 Every finding must name an untrusted principal, concrete input path, missing control, and affected asset/invariant.
- V2 Verify changes with `npm test`, `npx oxlint --quiet`, `node --check server/apiRouter.js`, and `npm run build`.

## Surfaces
### S1 Public Registration, OTP & E-Pass / Certificate Portal
- paths: `server/apiRouter.js`, `server/security.js`, `src/components/RegistrationPage.jsx`, `src/components/CertificateHub.jsx`
- reached by: P1
- input: registration fields, mobile, OTP, CAPTCHA, bib/certId queries
- invariants:
  - I1 `POST /register` requires valid mobile-bound `otpVerificationToken` and enforces 1-person-1-category + max-5-per-mobile under `GET_LOCK` + `withRegistrationIdentityLock`. Enforced: `server/apiRouter.js` `verifyOtpVerificationToken`, `withRegistrationIdentityLock`.
  - I2 Production never exposes plaintext OTPs or `APP_SECRET` fallbacks. Enforced: `server/security.js` `getAppSecret`; `server/apiRouter.js` `/otp/send`.
- sinks: SQL queries, HTML/print output, OTP responses

### S2 Admin, District & Expo Staff APIs
- paths: `server/apiRouter.js`, `server/smsOutbox.js`, `src/components/AdminDashboard.jsx`, `src/components/AdminLoginPage.jsx`, `src/components/admin/*.jsx`
- reached by: P2, P3, P4
- input: credentials, 2FA OTP, district/filter params, race-clock commands, broadcast/CSV requests
- invariants:
  - I3 `DISTRICT` users are strictly scoped to their assigned `districtId` (403 if missing). Enforced: `server/apiRouter.js` `extractAdminUser`, `sanitizeDistrictParam`.
  - I4 `EXPO_VOLUNTEER` / `GATE_MARSHAL` cannot access command registry, exports, broadcasts, or race clocks. Enforced: `server/apiRouter.js` role checks.
  - I5 `2fa.` tokens enforce 3-attempt cap and single-use `jti` consumption. Enforced: `server/apiRouter.js` `verifyAdmin2faToken`.
- sinks: parameterized SQL, `audit_logs`, CSV export (`sanitizeCsvCell`), print HTML (`escapeHtml`)

### S3 RFID Timing Ingestion & Live Leaderboard
- paths: `server/timingQueue.js`, `server/apiRouter.js`, `scripts/edge-agent.mjs`
- reached by: P4, P5
- input: `/tracking/scan`, `/tracking/batch`, `/tracking/live`, `/admin/race-clock`
- invariants:
  - I6 `/tracking/scan` and `/tracking/batch` require valid admin JWT or `TIMING_API_KEY` (`crypto.timingSafeEqual`). Enforced: `server/apiRouter.js` `isAuthorizedTimingKey`.
  - I7 Race-clock mutations serialize audit log writes with in-memory flag-off state. Enforced: `server/apiRouter.js` `withRaceClockMutationLock`.
- sinks: `t_timing_scans`, SSE stream (`liveSseClients`)

### S4 Static File Server & Database Layer
- paths: `server/server.js`, `server/db.js`, `api/index.js`
- reached by: P1, P2, P3, P4, P5
- input: HTTP paths, query parameters
- invariants:
  - I8 Static serving cannot escape `dist/` (`path.relative` check). Enforced: `server/server.js` `serveStaticFile`.
  - I9 All database queries use bound parameters (`?`). Enforced: `server/db.js` `db.execute`.
- sinks: filesystem reads, SQL execution
