## Review before sending — the default

Every application workflow pauses at a review step by default. You see the exact resume PDF, cover note, and answers before anything is transmitted. Auto-submit is an explicit opt-in per workflow, never the default.

## Pace presets

Three honest pace modes: **Gentle** (slow, maximum scrutiny), **Balanced** (default), **Fast** (tighter pauses — still never bypassing review gates). Pace affects timing, never honesty.

## Pause All / Stop & Clear

Sticky controls are always visible while workflows run: **Pause All** freezes every in-flight application instantly; **Stop & Clear** terminates and clears the queue. Both act immediately — no hidden background continuation.

## OTP & human input

When a portal demands an OTP or human decision, the workflow pauses and surfaces a `HumanInputBanner` plus an `OtpActionCard` with the honest actions: **Submit** the code, **Resend** (with an explicit 1/3 attempt counter), or **Restart Step**. Nothing pretends to automate what requires you.

## AES-256-GCM credential vault

Portal credentials live in a local vault encrypted with AES-256-GCM. The data key lives in a local key file that is never committed to git; the vault never syncs anywhere.

## Q&A memory bank

Every answered application question is embedded and stored. Future questions matching at cosine similarity **>= 0.84** auto-fill with the saved answer; anything below pauses honestly for human input rather than guessing.
