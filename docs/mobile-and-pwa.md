# Mobile & PWA

resume-scan works at phone widths and installs as a PWA — no app store, no native build.

## Using it on your phone

**Hosted**: open `https://app.resume-scan.com` in your phone browser and sign in — the workspace is the same one you use on desktop, state included.

**Install as an app (Android)**: Chrome shows an install prompt (or menu → "Add to Home screen"). The app then launches standalone — no browser chrome — with the resume-scan icon.

**iOS**: Safari → Share → "Add to Home Screen". Same standalone launch. (Apple does not implement the install prompt; the manual flow is the only one that exists on iOS.)

## What the service worker honestly does

The app is server-backed: every meaningful operation hits the same-origin API. The worker therefore:

- **never caches `/api/` or `/docs`** — live data never serves stale
- does **not** pretend an offline mode exists — if the backend is unreachable, the existing offline banner says so honestly
- navigations are network-first with a cached-shell fallback, so a flaky connection still opens the shell
- static assets are cache-first for fast repeat loads

Registration is production-only; in dev it would fight hot reload.

## Mobile layout model

Below the `md` breakpoint:

- the desktop side rail becomes a bottom navigation bar with the same seven pillars, lock states and OTP badges
- multi-column layouts stack: profile editor, AI editor panes, settings grid, onboarding wizard
- form grids collapse to a single column
- tab bars scroll horizontally rather than clipping
- wide tables keep `overflow-x-auto` — sideways swipe inside their card, already the right pattern for tables on phones

The deep workspace remains information-dense software; phones are first-class for reviewing, editing, tracking and applying, while heavy multi-pane sessions (long tailoring edits side-by-side with preview) remain more comfortable on desktop.
