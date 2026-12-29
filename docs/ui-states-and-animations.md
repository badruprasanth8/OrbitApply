# UI states, loading indicators, and animations

How resume-scan communicates waiting, working, and finishing — and the honesty
rules every indicator must obey. This is the reference for anyone touching a
spinner, progress bar, toast, or transition.

## The honesty rules (read first)

1. **No fake progress.** A bar that fills on a timer while nothing measurable
   happens is a lie. Progress indicators must be driven by real milestones
   (bytes parsed, jobs scored, stages completed) or be honest indeterminate
   spinners. The extraction-progress incident (Dec 2025) is why this rule
   exists: a smooth fake bar reaching 90% and freezing taught users the app
   was broken when it was merely slow.
2. **Idle states say so.** When nothing is happening, the UI says "idle" or
   shows the empty state — it never keeps an animation running to look busy.
3. **Cap-hit and degraded states are labeled, not hidden.** A free-tier quota
   hit renders an explanatory banner, not an endless spinner. A rule-based
   fallback is labeled "rule-based", not dressed as AI output.
4. **Errors are terminal states.** A failed operation stops animating and says
   what happened and what to try. Nothing spins forever.
5. **`prefers-reduced-motion` is respected.** All non-essential animation is
   disabled when the OS asks for reduced motion (see `src/index.css`).

## Animation inventory

| Animation | Where | Purpose | Type |
|---|---|---|---|
| `animate-spin` (Tailwind) | 27 uses across panels — buttons, async actions, data loads | Indeterminate work indicator | Essential |
| `animate-pulse-soft` | Status chips, live-sync badges, 10 uses | "This is live / syncing" ambient signal | Non-essential (reduced-motion safe) |
| `animate-pulse` (Tailwind) | Skeleton placeholders, 5 uses | Content-is-loading shimmer | Non-essential |
| `animate-bounce` | Attention markers, 3 uses | Draws the eye to a required action | Non-essential |
| `shimmer-border` | Hero/primary action frames | Gradient border sweep, decorative | Decorative |
| `scan-sweep` / `.scanline` | Scan-in-progress surfaces | Horizontal sweep while a scan runs | Essential (state signal) |
| `toast-timer-shrink` | Toast notifications | Linear shrink bar showing time until dismiss | Functional |
| `pulse-soft` | Defined in `src/index.css` | Opacity breathing for live indicators | Non-essential |

Glow utilities (`glow-emerald`, `glow-cyan`, `glow-violet`) are static box
shadows, not animations.

## Progress indicators (real milestones only)

| Indicator | testid | Driven by |
|---|---|---|
| Import progress bar (persistent, outside the dropdown) | `import-progress` | Actual import stages: parse → extract → score |
| Onboarding completion ring | `onboarding-progress-ring` | Fraction of required wizard fields filled |
| Onboarding percent | `onboarding-progress-pct` | Same source as the ring |
| Extraction job states | — | Real job state machine: queued → running → done/failed (see below) |
| Scan source status | — | Per-source live/fallback counts reported by the backend |

## Async extraction: the pattern that matters

Resume extraction against the shared model can take longer than any proxy or
browser timeout. The product's answer is the pattern every long operation
should follow:

1. The upload POST returns in milliseconds with a job id (`202`).
2. The client polls job status and renders the real state (`queued`,
   `running`, plus stage detail when available).
3. Completion renders the result; failure renders the error and a retry.

There is no ceiling the operation can hit — the user always sees truth.
The same pattern backs workflow automation runs and scan jobs.

## Toasts

- Auto-dismiss with the `toast-timer-shrink` bar showing remaining time —
  the timer is real (it *is* the dismiss timer), so it satisfies rule 1.
- Duration scales with message length; cap-hit and error toasts persist
  longer than success confirmations.
- Undo-capable actions (profile delete) render an undo affordance inside the
  toast rather than a modal.

## Hosted-service interstitial

In the hosted multi-tenant deployment, a brand-new workspace takes ~20 seconds
to provision. Browser navigation during that window is served a lightweight
self-refreshing page ("Setting up your workspace", 3-second meta refresh)
instead of any error — a new user's first impression must never be an error
page. API callers receive honest JSON states (`503 workspace is still
provisioning`) instead.

## Transitions and motion design

- The app avoids layout-shifting animations: spinners occupy the space their
  content will take, so loading never jumps the layout.
- Scanline and pulse effects are pointer-events-none and sit behind content.
- Reduced motion: `animate-spin`, `animate-pulse-soft`, `.scanline`, and the
  toast timer bar are all disabled under
  `@media (prefers-reduced-motion: reduce)`. State is still communicated —
  spinners become static icons, progress remains readable.

## Empty states

Every list surface has a designed empty state that says what the surface is
for and what action populates it — never a blank box. Examples: the tracker
("No applications yet — scan the market or paste a job"), analytics ("scan
the market to see match distribution"), hiring workspace zero-state counts.

## Adding a new indicator: checklist

- [ ] Does it measure something real? If not, use an indeterminate spinner.
- [ ] Does it stop when the operation ends — success *or* failure?
- [ ] Does the failure path say what happened?
- [ ] Is it disabled or static under `prefers-reduced-motion`?
- [ ] Does it avoid layout shift?
