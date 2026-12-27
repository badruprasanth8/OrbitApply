# Security & Privacy

resume-scan's security model is **local trust**: the API is designed for a single user on a single machine, bound to loopback. Everything below describes the shipped implementation — for the policy/reporting page see `SECURITY.md`.

## Network exposure

| Control | Where | Behavior |
|---------|-------|----------|
| Loopback bind | `server/index.mjs` (`listen` on `ORBIT_BIND_HOST \|\| '127.0.0.1'`) | Unreachable from LAN unless deliberately re-bound |
| Origin gate | `server/index.mjs` `/api` middleware | Disallowed browser origins → `403 origin-not-allowed`; non-browser calls (no `Origin`) pass |
| CORS allowlist | `server/extension/bridge.mjs` `ALLOWED_ORIGIN` | localhost/127.0.0.1 any port + `chrome-extension://*`; never `*` |
| Docker publishing | `docker-compose.yml` | ports bound `127.0.0.1:…`; `ORBIT_BIND_HOST=0.0.0.0` set *inside* containers so inter-container calls work |

## Credential vault — `server/state/vault.mjs`

- AES-256-GCM, per-row random IV + auth tag; key stored under `data/` with mode `0600` (git-ignored).
- `GET /api/vault/credentials` returns masked values (`••••••••`).
- Plaintext only via `POST /api/vault/credentials/reveal` with `{confirm:'REVEAL'}` → `409` otherwise.
- Errors return static strings — no fs paths or internals leak. On platforms without `better-sqlite3` the vault falls back to a JSON file holding the same ciphertext envelope.
- Boundary: the API can decrypt on demand — physical control of the machine (key + ciphertext under `data/`) is the real perimeter.

## Scoped purge controls

`/api/purge-sandbox`, `/api/purge-applications`, `/api/qa-memory/clear` all require `{confirm:'PURGE'}` → `409` without it. Purges are structurally scoped (sandbox vs applications vs memory) rather than a blanket wipe.

## Extension pairing

Settings → Extension issues a short-lived pairing code; the paired extension receives a bearer token and field-mapping traffic only flows through the token-paired bridge (`server/extension/bridge.mjs`). The extension fills fields and attaches the PDF; **submit is always the user's click**.

## What's stored where (all under `data/` — git-ignored)

| File | Contents |
|------|----------|
| `workspace-state.json` | profiles, applications, accounts (PII) |
| `vault-credentials.json` / `orbit.db` | AES-GCM ciphertext rows + key file (`0600`) |
| `qa-memory.json` | saved form answers (+ embeddings when ONNX runs) |
| `extension-pairing.json` | active pairing token + expiry |

No telemetry, no analytics, no outbound sync — the only network calls are the job-source APIs you trigger and whichever LLM provider you configure.
