# Security Policy

## Reporting a vulnerability

Please do **not** open a public issue for security reports. Use GitHub's **private vulnerability reporting** on this repository (Security → Report a vulnerability), or contact the maintainer directly through the profile on `github.com/badruprasanth8`. We aim to acknowledge within a few days and will coordinate disclosure with you.

## Scope

The 1.0.x line receives security fixes. resume-scan is a local-first application — the highest-impact surfaces are the local API server, the credential vault, and the extension bridge.

## How resume-scan protects your data (current implementation)

- **Loopback by default** — the API binds `ORBIT_BIND_HOST || 127.0.0.1` (`server/index.mjs`). It is unreachable from LAN or other origins unless you deliberately change the bind host. In `docker-compose.yml`, published ports are `127.0.0.1:`-scoped and the container sets `ORBIT_BIND_HOST=0.0.0.0` so inter-container traffic still works.
- **Origin gate + CORS allowlist** — every `/api` request is checked against `ALLOWED_ORIGIN` (`server/extension/bridge.mjs`): localhost/127.0.0.1 on any port plus paired `chrome-extension://` IDs. Disallowed browser origins get `403 origin-not-allowed`; CORS never emits a wildcard.
- **Credential vault** — AES-256-GCM with a per-row random IV and auth tag (`server/state/vault.mjs`). The key file is written `0600` under `data/` (git-ignored). Listing returns masked values (`••••••••`); plaintext is only served by `POST /api/vault/credentials/reveal` with `{confirm:'REVEAL'}`. Vault errors return static strings — no filesystem paths leak.
- **Scoped purge controls** — destructive endpoints (`/api/purge-sandbox`, `/api/purge-applications`, `/api/qa-memory/clear`) require a `{confirm:'PURGE'}` token and return `409` without it.
- **Extension pairing** — the Chrome extension pairs with a short-lived code and receives a bearer token; field mapping traffic goes only through the token-paired bridge.
- **Honest degradation** — no telemetry, no fabricated data paths. Offline or missing-model states surface truthful UI rather than synthetic results; fabricated "market index" results were removed by design.

## Hardening notes for self-hosters

- Do not expose `:4177`/`:5173` to a network you don't trust — the API is session-less by design for localhost use. Keep the loopback bind.
- `data/` contains encrypted vault rows, workspace PII, and pairing codes — it is git-ignored; never commit it.
- The vault encrypts at rest but the API can decrypt on demand — physical control of the machine (and its key file) is the security boundary.
