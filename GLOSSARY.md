# Domain Glossary

Canonical domain terms for **Rajasthan Police Marathon 2027 — Run for Her**.

## Participant & Registration
- **Runner (Participant):** A citizen registered for one race category. At most five registrations are permitted per mobile number, and duplicate name+ID pairs are rejected.
- **Category:** One of the four official event distances: `21 KM Half Marathon`, `10 KM Speed`, `5 KM Community`, or `2 KM Family/Senior`.
- **OTP Generation:** A single issued 6-digit verification challenge for a mobile number. Each newly issued OTP creates a distinct generation so stale challenges from earlier requests or other instances cannot overwrite or consume a newer one.
- **Digital E-Pass:** The runner's verified registration pass containing their digital bib, QR token, category, and Jaipur route details.

## Bibs, Expo & Handover
- **Digital Bib:** The system-assigned identifier generated at registration (e.g., `RJ-21K-1009`).
- **Physical Bib (RFID Bib):** The physical race bib and timing chip assigned to a runner at the Expo desk during kit collection.
- **Kit Handover:** The Expo desk workflow where a volunteer verifies the runner's identity (including handover OTP when required) and records kit collection and physical bib assignment.
- **Volunteer:** Authorized Expo or gate staff scoped to kit handover and scanner operations, distinct from PHQ or District Admins.

## Timing & Race Clocks
- **Gun Start (Flag-Off):** The official start timestamp for a race category (or the shared `all` fallback when a category has not been individually overridden or cleared).
- **Cleared Clock:** An explicit per-category tombstone indicating a category's gun start was cleared and must display as Not Started with an explicit cleared indicator alongside it (distinguishing it from an untouched/unstarted clock) without inheriting the `all` clock.
- **Timing Scan:** A checkpoint passage event (`start`, `5k`, `10k`, `finish`) recorded for a runner's bib at a race mat or terminal.
- **On-Track Runner:** A runner with start evidence who does not yet have finish evidence in the same consistent observation.
- **Finisher Certificate:** The downloadable/printable completion record issued after a runner finishes or is marked completed.

## Administration & Communications
- **PHQ Admin:** State-level administrator at Police Headquarters with unrestricted district visibility, race-clock control, and broadcast authority.
- **District Admin:** Administrator scoped strictly to their assigned district's participants, exports, and metrics.
- **DLT Broadcast:** Approved SMS/WhatsApp notification dispatched to filtered runner groups or tracked through the SMS outbox.
