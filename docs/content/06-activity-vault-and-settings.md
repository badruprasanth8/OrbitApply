# Activity, Vault & Settings

## Activity timeline

Every meaningful event — applications submitted, fills completed, notes saved, follow-ups due — lands in a paginated activity timeline you can scan like a commit log. Filter, paginate, and trace exactly what the system did on your behalf and when.

## Follow-up nudges

Applications without movement surface gentle 7-day follow-up reminders, and the AI editor drafts grounded follow-up notes from your real application history — never generic templates with invented details.

## Credential Vault

Portal credentials live in an AES-256-GCM encrypted vault — authenticated encryption, per-record integrity. The vault exists so application workflows can sign in where portals require it without ever storing plaintext passwords. You can inspect, rotate, or delete any entry at any time.

## Saved Screening Answers

The Q&A memory bank stores your screening answers with normalized semantic matching (threshold 0.84): "notice period?" and "when can you join?" correctly resolve to the same stored answer, while genuinely different questions never cross-contaminate.

## Notification bell center

The ringing bell in the top bar is the action center: extension connectivity, email status, and AI provider health each surface as honest checks — green when live, amber with a fix-it path when not. Nothing reports healthy that is not.

## Apply workflow controls

Workflows default to **Review Before Sending**. Pace presets (Gentle, Balanced, Fast) control how aggressively fills run, and sticky **Pause All** / **Stop & Clear** controls are always reachable — you can halt everything instantly, and paused workflows resume exactly where they stopped.

## Settings workspace

The settings grid covers provider configuration, vault, memory bank, notifications, data controls and extension pairing in one scan view. `resume-scan.config.toml` documents every provider option in plain comments for users who prefer files.

## Data & purge controls

Export or purge your data with confirmation-guarded controls: destructive actions require explicit typed confirmation both in the UI and at the API layer — a bare request is refused with a 409, so accidents and scripts cannot wipe your ledger.
