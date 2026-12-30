---
name: Rajasthan Police Marathon 2027 — Run for Her
description: Sober, solid, high-contrast civic portal and race-day command design system for Rajasthan Police Headquarters, Jaipur.
colors:
  command-navy: "#0a1c3d"
  command-navy-deep: "#051126"
  command-navy-mid: "#0f2b5c"
  command-navy-focus: "#183b75"
  command-navy-tint: "#e8eef8"
  command-navy-wash: "#f0f4fa"
  signal-red: "#b91c1c"
  signal-red-hover: "#991b1b"
  signal-red-active: "#7f1d1d"
  run-for-her-crimson: "#c9184a"
  run-for-her-crimson-deep: "#a10f2d"
  run-for-her-crimson-wash: "#fdf2f4"
  khaki-gold: "#c69214"
  khaki-gold-deep: "#8a6405"
  khaki-gold-cta: "#b45309"
  khaki-gold-cta-hover: "#92400e"
  khaki-gold-border: "#deb038"
  khaki-gold-wash: "#fef7e6"
  tiranga-saffron: "#ff9933"
  tiranga-green: "#138808"
  paper-white: "#ffffff"
  canvas-slate: "#f4f6fa"
  surface-soft: "#f8fafc"
  surface-alt: "#edf2f9"
  ink-strong: "#0f172a"
  ink-body: "#1e293b"
  ink-muted: "#475569"
  ink-muted-accessible: "#334155"
  ink-dim: "#64748b"
  rule-subtle: "#e2e8f0"
  rule-medium: "#cbd5e1"
  rule-strong: "#94a3b8"
  alert-error-bg: "#fef2f2"
  alert-error-border: "#ef4444"
  alert-error-text: "#991b1b"
  alert-success-bg: "#f0fdf4"
  alert-success-border: "#22c55e"
  alert-success-text: "#166534"
typography:
  display:
    fontFamily: "Roboto, sans-serif"
    fontSize: "clamp(1.75rem, 3.5vw, 2.4rem)"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Roboto, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
  lead:
    fontFamily: "Roboto, sans-serif"
    fontSize: "clamp(0.95rem, 1.8vw, 1.05rem)"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
  button:
    fontFamily: "Roboto, sans-serif"
    fontSize: "0.94rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0em"
  badge:
    fontFamily: "Roboto, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.04em"
  ticker:
    fontFamily: "Roboto, sans-serif"
    fontSize: "0.86rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0em"
rounded:
  sm: "6px"
  md: "10px"
  lg: "16px"
  full: "9999px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "16px"
  lg: "20px"
  xl: "24px"
  container-desktop: "36px"
  section-mobile: "60px"
  section-desktop: "80px"
components:
  button-primary:
    backgroundColor: "{colors.signal-red}"
    textColor: "{colors.paper-white}"
    typography: "{typography.button}"
    rounded: "{rounded.sm}"
    padding: "11px 24px"
  button-primary-hover:
    backgroundColor: "{colors.signal-red-hover}"
    textColor: "{colors.paper-white}"
  button-navy:
    backgroundColor: "{colors.command-navy}"
    textColor: "{colors.paper-white}"
    typography: "{typography.button}"
    rounded: "{rounded.sm}"
    padding: "11px 22px"
  button-secondary:
    backgroundColor: "{colors.paper-white}"
    textColor: "{colors.command-navy}"
    typography: "{typography.button}"
    rounded: "{rounded.sm}"
    padding: "11px 22px"
  button-gold:
    backgroundColor: "{colors.khaki-gold-cta}"
    textColor: "{colors.paper-white}"
    typography: "{typography.button}"
    rounded: "{rounded.sm}"
    padding: "11px 22px"
  badge-gov:
    backgroundColor: "{colors.command-navy-wash}"
    textColor: "{colors.command-navy-mid}"
    typography: "{typography.badge}"
    rounded: "{rounded.full}"
    padding: "4px 10px"
  badge-gold:
    backgroundColor: "{colors.khaki-gold-wash}"
    textColor: "{colors.khaki-gold-deep}"
    typography: "{typography.badge}"
    rounded: "{rounded.full}"
    padding: "4px 12px"
  badge-pink:
    backgroundColor: "{colors.run-for-her-crimson-wash}"
    textColor: "{colors.run-for-her-crimson}"
    typography: "{typography.badge}"
    rounded: "{rounded.full}"
    padding: "4px 12px"
  gov-card:
    backgroundColor: "{colors.paper-white}"
    rounded: "{rounded.md}"
    padding: "16px"
---

# Design System: Rajasthan Police Marathon 2027 — Run for Her

## Overview

**Creative North Star: "The Civic Command Ledger"**

The portal is a calm, dependable ledger serving two equal jobs: helping citizens register and download verified passes with zero friction, and letting Rajasthan Police Headquarters and district staff run live race-day operations without visual noise. Every visual decision favors legibility, solid contrast, and instant state recognition over decoration.

The incumbent system in `src/index.css` explicitly rejects glassmorphism, shiny button sweeps, floating or bouncing animations, and neon glows. Copy and chrome follow the same restraint: simple, clear Hindi and English instead of stiff bureaucratic or AI-sounding phrasing.

**Key Characteristics:**
- Light civic canvas (`#f4f6fa`) with a subtle dot-grid backdrop and crisp white card surfaces (`#ffffff`).
- Solid, authoritative button fills (`#b91c1c`, `#0a1c3d`, `#b45309`) with zero animated sweeps, lifts, or blur effects.
- Uniform `Roboto, sans-serif` typography across English and Hindi views for predictable bilingual alignment.
- Crisp 1px structural borders (`#e2e8f0`, `#cbd5e1`) paired with restrained ambient shadows.
- Explicit tricolor identity ribbon (`4px` height) and dedicated print engines for A4 Landscape finisher certificates and A4 Portrait E-Passes.

## Colors

A high-contrast, light-first government palette built around deep Police Navy, Khaki Gold, Run for Her Crimson, and solid signal red actions on neutral slate surfaces.

### Primary
- **Command Navy** (`#0a1c3d`): Core institutional anchor for headings, primary chrome, secondary button text/borders, and the E-Pass print frame.
- **Command Navy Deep** (`#051126`): Skip-link surface and deepest contrast anchor.
- **Command Navy Mid** (`#0f2b5c`): Navy badge text and dark border accents.
- **Command Navy Focus** (`#183b75`): Accessible keyboard focus rings and focused input borders.
- **Command Navy Tint / Wash** (`#e8eef8` / `#f0f4fa`): Soft navy backgrounds for informational badges.

### Secondary
- **Signal Red** (`#b91c1c`): Primary CTA fill (`btn-primary`, `btn-glass-primary`, `btn-glass-register`), transitioning to `#991b1b` on hover and `#7f1d1d` on active.
- **Run for Her Crimson** (`#c9184a`): Women's safety thematic accent for badges (`badge-pink`), notice dividers, and typewriter cursor; paired with `#a10f2d` deep and `#fdf2f4` wash.

### Tertiary
- **Khaki Gold** (`#c69214`): Ceremonial police accent used for hairline gold borders (`rgba(198, 146, 20, 0.4)`), paired with `#8a6405` deep text, `#deb038` badge/ticker borders, `#fef7e6` wash, and `#b45309` solid fill for gold action buttons (`#92400e` hover).
- **Indian Tricolor Accents**: Saffron (`#ff9933`), white (`#ffffff`), and green (`#138808`) reserved strictly for the `4px` `.tiranga-line` ribbon.

### Neutral
- **Paper White** (`#ffffff`): Cards, admin headers/tabs, secondary buttons, and print surfaces.
- **Canvas Slate** (`#f4f6fa`): Page background beneath the subtle radial dot pattern.
- **Surface Soft / Alt** (`#f8fafc` / `#edf2f9`): Sticky table header fill and subtle layered surfaces.
- **Ink Strong / Body** (`#0f172a` / `#1e293b`): Primary headings, high-contrast labels, and body copy.
- **Ink Muted / Accessible Muted / Dim** (`#475569` / `#334155` / `#64748b`): Supporting descriptions and metadata.
- **Rule Subtle / Medium / Strong** (`#e2e8f0` / `#cbd5e1` / `#94a3b8`): Structural 1px borders and dividers.
- **Semantic Alert Tones**: Error (`#fef2f2` bg, `#ef4444` border, `#991b1b` text) and Success (`#f0fdf4` bg, `#22c55e` border, `#166534` text).

### Named Rules
**The Solid Authority Rule.** Action buttons always use opaque, solid fills with a matching 1px darker border and zero glassmorphism, glossy sweeps, or vertical lift on hover.

**The Reserve-Color Rule.** Tricolor saffron and green belong only in the `4px` `.tiranga-line` ribbon; neon glows and decorative gradients never enter data tables or operational dashboards.

## Typography

**Display / Body / Hindi Fonts:** `Roboto, sans-serif` across headings, body copy, buttons, badges, and numeric tables (`--font-heading`, `--font-body`, `--font-serif`, `--font-hindi`). `Roboto` renders Latin characters and tabular numbers, while Hindi (Devanagari) text falls back to a system Devanagari-capable font; mixed Hindi/English lines should allow natural line-height clearance for Devanagari matras rather than assuming identical font metrics.

### Hierarchy
- **Display / Section Headline** (700, `clamp(1.75rem, 3.5vw, 2.4rem)`, line-height `1.2`, tracking `-0.02em`): Section titles in Command Navy (`#0a1c3d`).
- **Lead / Section Description** (400, `clamp(0.95rem, 1.8vw, 1.05rem)`, line-height `1.6`): Centered supporting copy under section headings (`max-width: 760px`).
- **Body** (400, `1rem` / `16px`, line-height `1.6`): Default readable prose in Ink Body (`#1e293b`).
- **Button** (700, `0.94rem`, line-height `1.2`): Action controls across primary, navy, secondary, and gold variants.
- **Ticker Item** (600, `0.86rem`): Notice marquee announcements in Command Navy.
- **Badge** (700, `0.75rem`, tracking `0.04em`): Pill labels for status, category, and official tags.

## Layout

Centered wide containers scale cleanly from mobile to widescreen while Admin Command Portal views switch to full-bleed fluid chrome with horizontal touch scrolling where tables require width.

- **Containers:** `.container` (`max-width: 1560px`, expanding to `1680px` at `1600px+`), with horizontal padding stepping from `16px` (mobile) to `24px` (`640px+`), `36px` (`1280px+`), and `40px` (`1600px+`). `.container-fluid` uses `16px` → `24px` (`640px+`) → `32px` (`1024px+`).
- **Vertical Rhythm:** `.section-padding` uses `60px 0` on mobile and `80px 0` on `768px+`. `scroll-padding-top: 88px` clears the sticky header during anchor navigation.
- **Core Grids:** `.grid-2` (1 → 2 cols at `768px+`, `20px` gap), `.grid-3` (1 → 2 cols at `640px+` → 3 cols at `1024px+`, `20px` gap).
- **Admin Command Portal Grids:** `.admin-metrics-grid` (`repeat(auto-fit, minmax(180px, 1fr))`, collapsing to 2 cols at `<=768px` and 1 col at `<=360px`), `.admin-pillars-grid` (`minmax(230px, 1fr)`), `.admin-csv-grid` (`minmax(320px, 1fr)`), and `.patron-desk-grid` (`350px 1fr`, stacking below `992px`).
- **Table Responsiveness:** `.admin-table-scroll` constrains height to `480px`, displays `.admin-scroll-hint` on `<=768px`, and pins the first column (`position: sticky; left: 0`) on mobile screens.
- **Known Viewport Caveat:** `index.html` currently declares `<meta name="viewport" content="width=1200, user-scalable=yes" />`; confirm before changing mobile media-query assumptions.

## Elevation & Depth

Sober and solid civic layering: crisp white surfaces separated from the `#f4f6fa` canvas primarily by `1px` borders, reinforced by light neutral ambient shadows. No frosted glass, no colored neon glows, and no floating hover lifts on buttons.

### Shadow Vocabulary
- **XS (`--shadow-xs`):** `0 1px 3px rgba(15, 23, 42, 0.05)` — subtle micro-separation.
- **SM (`--shadow-sm`):** `0 2px 8px rgba(15, 23, 42, 0.06)` — resting `.gov-card` surface.
- **MD (`--shadow-md`):** `0 6px 18px -2px rgba(15, 23, 42, 0.08), 0 2px 6px -1px rgba(15, 23, 42, 0.04)` — hovered `.gov-card`.
- **LG (`--shadow-lg`):** `0 14px 30px -4px rgba(15, 23, 42, 0.1), 0 4px 10px -2px rgba(15, 23, 42, 0.05)` — elevated controls like the skip-to-content link.
- **Modal (`--shadow-modal`):** `0 25px 60px -10px rgba(10, 28, 61, 0.3)` — modal cards above the `rgba(10, 28, 61, 0.65)` scrim.

## Shapes

Structured, sober geometry with restrained corner radii and explicit borders:
- **Small (`6px`):** All solid buttons, alert banners, admin tables, skip link, and printed E-Pass route panels.
- **Medium (`10px`):** `.gov-card`, `.notice-ticker-wrapper`, and `.print-pass-card` containers.
- **Large (`16px`):** `.modal-card` dialog shells.
- **Full (`9999px`):** Status pills (`.badge-gov`, `.badge-gold`, `.badge-pink`) and indicator dots.
- **Print Borders:** Finisher certificates use `8px double #d4af37` inside A4 Landscape (`280mm × 196mm`); E-Passes use `2.5px solid #0a1c3d` inside A4 Portrait (`196mm`).

## Components

### Buttons
Solid, authoritative controls with no transforms or animations (`animation: none; transform: none`). On `<=768px`, minimum height is enforced at `44px` for WCAG touch targets.
- **Primary (`btn-primary` / `btn-glass-primary` / `btn-glass-register`):** Signal Red (`#b91c1c`) fill, white text, `1px solid #991b1b`, `6px` radius, `11px 24px` padding; hover `#991b1b` with `0 2px 6px rgba(185, 28, 28, 0.25)`; active `#7f1d1d`.
- **Navy (`btn-navy` / `btn-glass-navy`):** Command Navy (`#0a1c3d`) fill, white text, `1px solid #061226`, `6px` radius, `11px 22px` padding; hover `#112a59`; active `#061226`.
- **Secondary (`btn-secondary`):** Paper White (`#ffffff`) fill, Command Navy text, `1.5px solid #0a1c3d`, `6px` radius, `11px 22px` padding; hover `#f1f5f9`; active `#e2e8f0`.
- **Gold (`btn-gold` / `btn-glass-gold`):** `#b45309` fill, white text, `1px solid #92400e`, `6px` radius, `11px 22px` padding; hover `#92400e`; active `#78350f`.

### Badges & Pills
Compact inline status chips (`4px 10px` or `4px 12px`, `9999px` radius, `0.75rem`, weight `700`, tracking `0.04em`).
- **Gov (`badge-gov`):** `#f0f4fa` bg, `#0f2b5c` text, `1px solid rgba(15, 43, 92, 0.2)`.
- **Gold (`badge-gold`):** `#fef7e6` bg, `#8a6405` text, `1px solid #deb038`.
- **Pink (`badge-pink`):** `#fdf2f4` bg, `#c9184a` text, `1px solid rgba(201, 24, 74, 0.3)`.

### Government Card (`gov-card`)
Clean white container (`#ffffff`) with `1px solid #e2e8f0`, `10px` radius, and `--shadow-sm` at rest. Hover deepens shadow to `--shadow-md` and border to `#cbd5e1` over `0.25s`.

### Inputs & Alerts
- **Form Fields:** Inherit `Roboto`, transition border and box-shadow on focus to `#183b75` with `0 0 0 3px rgba(15, 43, 92, 0.12)`. Invalid state (`aria-invalid="true"`) switches to `#dc2626` border and `#fef2f2` fill.
- **Error Alert (`.ux-alert-error`):** `#fef2f2` bg, `1.5px solid #ef4444` with `5px` left bar (`#dc2626`), `#991b1b` text, `12px 16px` padding, `6px` radius.
- **Success Alert (`.ux-alert-success`):** `#f0fdf4` bg, `1.5px solid #22c55e` with `5px` left bar (`#16a34a`), `#166534` text, `12px 16px` padding, `6px` radius.

### Navigation & Global Chrome
- **Skip Link (`.skip-to-content`):** Hidden above viewport (`top: -100px`), revealed on focus at `top: 16px` in `#051126` with `#fef08a` text and `2px solid #deb038` border.
- **Focus Ring:** Global `*:focus-visible` outline of `2.5px solid #183b75` with `2.5px` offset.
- **Admin Header (`.admin-header-responsive`):** White bar with `3px solid #0b3a75` top accent and `1px solid #e2e8f0` bottom rule; actions stack into a 3-col (then 2-col at `<=480px`) grid on mobile.
- **Admin Sub-Nav (`.admin-tabs-responsive`):** Horizontal scrollable white tab bar with thin scrollbar and `1px solid #e2e8f0` bottom rule.

### Notice Ticker (Signature Component)
Gold-tinted announcement bar (`min-height: 44px`, `10px` radius, `1px solid #deb038`) with a solid `#8a6405` left badge (meeting ≥4.5:1 contrast with white text). Either renders as a static wrapping announcement or, when using a continuous right-to-left scrolling track (`38s linear infinite`, masked horizontal edges), provides a persistent keyboard- and touch-operable Pause/Resume control in addition to `prefers-reduced-motion: reduce`.

### Modals
Centered `.modal-card` (`max-width: 900px`, `max-height: 94vh`, `16px` radius, `--shadow-modal`) over a solid dark navy scrim (`rgba(10, 28, 61, 0.65)`).

## Do's and Don'ts

### Do:
- **Do** use solid, high-contrast button variants (`#b91c1c`, `#0a1c3d`, `#b45309`, or white outlined `#0a1c3d`) with `6px` radius and matching `1px` borders.
- **Do** keep `44px` minimum button/tab height on mobile (`<=768px`) and preserve the global `2.5px solid #183b75` `:focus-visible` ring.
- **Do** pair `aria-invalid="true"` with `.ux-alert-error` (`#fef2f2` / `#991b1b`) so validation states are unmistakable.
- **Do** respect `prefers-reduced-motion: reduce` across all animations and smooth scrolling.
- **Do** keep Hindi and English copy simple, clear, and human without stiff bureaucratic phrasing.

### Don't:
- **Don't** add glassmorphism, frosted blur cards, shiny sweep overlays, or vertical hover lifts to buttons or cards.
- **Don't** use neon glows, bouncing/floating animations, or decorative gradients inside data tables or admin dashboards.
- **Don't** place tricolor saffron (`#ff9933`) or green (`#138808`) outside the `4px` `.tiranga-line` ribbon.
- **Don't** introduce heavy bureaucratic or AI-sounding Hindi/English labels when plain wording works.
- **Don't** break the isolated A4 print rules (`.printable-certificate` and `.print-pass-card`) when adding global layout or header styles.
