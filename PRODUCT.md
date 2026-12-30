# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Both audiences are co-equal priorities:
- **Public runners & citizens:** Individuals registering for free across Rajasthan Police Marathon 2027 categories (`21 KM Half Marathon`, `10 KM Speed`, `5 KM Community`, `2 KM Family/Senior`), verifying OTP, downloading digital E-Passes, viewing route/schedule/FAQ details, and accessing finisher certificates.
- **PHQ, district & race-day operations staff:** Administrators, district coordinators, Expo desk staff, and volunteers operating the Admin Dashboard, Expo Scanner Terminal, category-wise gun-start timing clocks and leaderboards, analytics/print summaries, Volunteer Roster Manager, and Broadcast Command Center.

## Product Purpose
Official web portal for **Rajasthan Police Marathon 2027 — Run for Her** (24 January 2027, Albert Hall Museum, Ram Niwas Garden, Jaipur), organized by Rajasthan Police Headquarters, Jaipur. It handles free bilingual online registration, identity/mobile OTP verification, digital E-Pass issuance, Expo kit distribution scanning, RFID/checkpoint timing and per-category leaderboards, finisher certificate generation, and operational monitoring from a single system.

## Positioning
Single statewide government-event portal combining public runner self-service (free registration, OTP-verified digital E-Pass, certificates) with live race-day operations (per-category gun-start clocks, checkpoint timing queue, SSE-updated leaderboards, Expo QR scanning, district-scoped admin controls, volunteer roster, and DLT SMS broadcast center) backed by MySQL/InnoDB.

## Operating Context
- Bilingual Hindi (`hi`, default in `index.html`) and English (`en`) experience used across desktop workstations (PHQ/district control rooms) and mobile phones (runners on event day, Expo/field staff).
- High-concurrency event-day workflows: Expo kit pickup desk scanning, category-wise race flag-off and reset controls, live timing/checkpoint ingestion, CSV exports, and printed executive analytics summaries.
- Existing domain/SEO metadata targets `https://marathonpolice.rajasthan.gov.in/` and WhatsApp/social link previews.
- **Open decision:** Whether individual runner-wise official timing results (bib number and finish time lookup for external qualification) will be published on a public online results portal after the event remains undecided.

## Capabilities and Constraints
- Confirmed core modules: Landing sections (`Hero`, `PatronDesk`, `InteractiveRoute`, `ScheduleExpo`, `PrizePodiumSection`, `SafetyPledge`, `FAQSection`, `Footer`), `RegistrationPage` (OTP + SVG CAPTCHA + registration limit per mobile), `CertificateHub`, `AdminLoginPage`, `AdminDashboard` (including `RaceClockBar`, `AnalyticsTab`, participant filters, CSV export), `ExpoScannerTerminal`, `BroadcastCommandCenter`, and `VolunteerRosterManager`.
- Per-category race clocks (`21 KM`, `10 KM`, `5 KM`, `2 KM`) operate independently with separate leaderboards; clearing a single category preserves an explicit cleared state without silently inheriting the global `all` clock.
- Database constraint: Existing MySQL/MariaDB (`InnoDB utf8mb4`) schema is live in production; avoid adding or altering DB tables/columns without explicit approval.
- Security constraint: No demo OTP fallback or client-side exposure of active OTP codes; OTP verification mutations are scoped to `mobile` + `sent_at` generation.
- `index.html` currently declares `<meta name="viewport" content="width=1200, user-scalable=yes" />` (noteworthy existing behavior to confirm before changing responsive viewport rules).
- Explicitly undecided: Public runner-wise timing results portal (post-event).

## Brand Commitments
- **Name:** Rajasthan Police Marathon 2027 — Run for Her (`राजस्थान पुलिस मैराथन 2027`)
- **Organizer:** Rajasthan Police Headquarters, Jaipur
- **Voice:** Simple, clear, human Hindi and English. Avoid stiff, overly formal, or AI-sounding bureaucratic phrasing (e.g., prefer plain everyday words over heavy terms like "आधिकारिक / अधिकृत" where simpler copy works).
- **Existing assets:** Favicons and social share card in `public/` (`/favicon.png`, `/favicon.ico`, `/images/social_share_card.jpg`), emblems in `src/components/Emblems.jsx`.

## Evidence on Hand
- Event metadata & structured data (`SportsEvent` JSON-LD) in `index.html`: 24 January 2027, 06:00–12:00 IST, Albert Hall Museum, Ram Niwas Garden, JLN Marg, Jaipur 302004, free entry (`0 INR`).
- Repository implementation covering frontend (`src/`) and backend (`server/`), tests (`tests/`), and deployment/security docs (`DEPLOYMENT_GUIDE.md`, `THREAT-MODEL.md`).
- No public post-event timing results data, external qualification claims, or fabricated runner testimonials exist in the repo; do not invent any.

## Product Principles
1. **Plain bilingual clarity:** Every label, confirmation, warning, and button reads naturally in simple Hindi and English matching the active language toggle.
2. **Operational safety first:** Unknown, pending, stale, or cleared states (OTP send, race clocks, analytics metrics) are never disguised as success, unstarted, or zero.
3. **Zero surprises for shared production data:** Changes preserve existing MySQL schema, district scoping, per-category clock isolation, and mobile registration limits.
4. **Equal rigor for runners and staff:** Public registration/E-Pass flows and internal PHQ/Expo/timing tools receive the same usability and reliability standard.

## Accessibility & Inclusion
- Target standard: **WCAG AA** across both mobile and desktop screens.
- Full Hindi and English parity for interactive flows, validation/error messages, and printed summaries.
