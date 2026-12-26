# 3bot-notes · 3bot visual identity

The active identity since 2026-12-26 is documented at the end of this file. The sections below preserve the earlier Pocket Notes identity record from 2026-12-24.

## Source artwork and palette

The authorized archive supplied `pocket-notes.png` (1254 × 1254 RGB).
It is retained byte-for-byte in `assets/branding/pocket-notes-original.png`
with SHA-256 `ce831f34a8f754798027b438df03cc48e1ba4b33962b27bc44354dcc77e2731c`.
The archive's parent logo was used for palette reference only; no other app
icon, invented artwork, crop, or recolor was substituted. The supplied
3bot Note reference was not present. Pixel quantization of the actual Pocket
Notes artwork surfaced gold #FECF2B, cyan #03C4F5, deep navy #010935,
blue #0043AE, violet #6D04A2, and fuchsia/violet #9447A0. Family tokens
standardize those hues for a consistent interface rather than changing
the original artwork.

| Token | Value | Role |
| --- | --- | --- |
| Navy | #07112E | Dark shell / PWA splash / TWA surfaces |
| Surface | #101C42 | Cards, dark navigation / dialogs |
| Cyan | #00D8F5 | Dark theme actions and decorative edge |
| Blue | #087BFF | Family gradient |
| Purple | #7440F5 | Family gradient |
| Fuchsia | #E600D7 | Family gradient |
| Light | #F5F7FF | Dark text foreground / light shell |
| Secondary | #A8B8D9 | Dark secondary text |
| Pocket gold | #FFD34E | Primary compose and pin accent |
| Classic paper | #F7E69A | **Unchanged** yellow writing space and list |

A semantic light palette uses #101C42 foreground, #405378 secondary text,
#005DAC action/focus, and white/pale-blue raised surfaces. Dark secondary
text, controls, search placeholder, dialogs, and toolbar have AA contrast
checks for both modes. Decorative neon does not carry critical text.
The paper texture, line-height, red margin, handwritten font, note text
color, and storage behavior are preserved. Desktop width is modestly
widened to 540px while mobile stays full-viewport. All UI states remain
available. Arabic note direction and English controls are retained.

Theme follows `prefers-color-scheme`; the list-header sun/moon button
provides a visual override for the open page only. Reload follows the
operating system again. No new storage key or note/backup format was
introduced. Privacy and 404 pages follow the system setting.

## Asset map

The existing URLs remain viable. Every current reference uses the
`?v=20261224-brand` revision to invalidate stale browser/install caches.
`scripts/generate-icons.py` deterministically scales the exact artwork
with Pillow LANCZOS. Maskable icons use an opaque #07112E background
and center the full original image inside a 56%-width square, which fits
inside the maskable safe circle (radius 40% of the full width).

| Asset | Role |
| --- | --- |
| `public/icons/v2/favicon-16.png`, `favicon-32.png`, `favicon-48.png`, `favicon.ico` | Browser tab and favicon |
| `apple-touch-icon.png` (180) | iOS home screen |
| `icon-192.png`, `icon-512.png` | PWA, header, privacy / 404, social metadata |
| `icon-maskable-192.png`, `icon-maskable-512.png` | PWA and TWA adaptive launcher/splash |
| `public/manifest-v2.webmanifest` | Stable id, scope, name; updated theme, icons |
| `twa-manifest.json` | Same host/package/version/signing config; updated icon URLs and chrome/splash color for a future build |
| `scripts/build-offline.mjs` | Existing content-hash cache includes all generated assets; revisioned URLs resolve on disk and offline |

The Android package ID `com.threebot.pocketnotes`, version `1.0.0`,
signing alias, key generator, public assetlinks, web domains, storage key,
and published Android binary assets remain unchanged. No Android build,
release, production merge or publication was performed by this change.

## Before / after verification

Baseline: commit `f725fe8f37a031db1de8843477a033b2579ecb93`,
59 existing tests.
New: `npm run check` passes 65 tests (51 logic/theming/contrast/release
and 14 deployment checks). Build succeeds and caches 21 local assets.
Theme test was verified failing before the utility existed. Both themes
have regression tests at 4.5:1 text contrast and 3:1 non-text contrast.
The official source hash, image dimensions, opaque maskable assets,
stable manifest identity and icon references are tested.

Isolated Chromium synthetic notebook checks: 320, 375 and 390 px
mobile, and 1280 px desktop. Create/save/reload, Arabic search, pin,
delete/recover, export/import, one original storage key only, offline
reload, cross-tab conflict merge, system theme and manual override all
passed for the tested flows. Axe WCAG 2/2.1 A/AA checks in list/editor
in both modes, delete confirmation, and privacy/404 tested without
violations. No page errors, other-origin requests, or horizontal
document overflow were observed. Physical phone keyboards, installed
PWA update UI, and signed Android launcher/splash rendering require
a real-device check after a separately approved release.

Measured production build artifacts (bytes; same tools):
| | Baseline | New |
| --- | ---: | ---: |
| Offline shell files | 20 | 21 |
| Offline shell total | 1,045,403 | 928,264 |
| Combined main JS/CSS raw | 259,668 | 261,840 |
| Combined main JS/CSS gzip | 79,595 | 79,946 |

One additional static-page stylesheet; approximately 11.2% fewer offline
asset bytes, 351 bytes more compressed main JS/CSS. These are bundle
measurements, not a claim about network Core Web Vitals. Browser-only
capture timings were not used as a performance claim.

Screenshots from the local synthetic browser:
[dark list](screenshots/brand-mobile-list-dark.webp),
[light list](screenshots/brand-mobile-list-light.webp),
[dark editor](screenshots/brand-mobile-editor-dark.webp),
[light editor](screenshots/brand-mobile-editor-light.webp),
[desktop editor](screenshots/brand-desktop-editor-dark.webp).
Original before/after captures are retained in the review evidence packet.

## 2026-12-26: 3bot-notes

The active brand uses `assets/branding/3bot-notes.jpg` (JPEG, 1254 × 1254, SHA-256 `01bb358cbe5e854e3d61cbfbc8e77e84b41a1a10ccecbee8205523535232469f`); the originally approved artwork above remains preserved byte-for-byte for the historical record. The new badge reads **3bot-notes**. Active derivatives in `public/icons/v2/` are rebuilt from this source without changing its design: favicon 16/32/48 and ICO, Apple touch icon 180, PWA icons 192/512, and maskable icons 192/512.
