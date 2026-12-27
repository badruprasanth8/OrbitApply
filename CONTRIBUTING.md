# Contributing to resume-scan

Thanks for helping build honest, local-first job-search tooling. This file covers dev setup, the PR workflow, quality gates, and the sign-off rules every contribution needs.

## Local development setup

**Requirements:** Node.js 20+ and npm. Docker is optional — needed only for the containerized stack and the local model server.

```bash
npm install
npm run dev            # vite dev server → http://localhost:5173
node server/index.mjs  # API backend → http://127.0.0.1:4177
```

Optional pieces:

```bash
docker compose up -d                       # backend + frontend + ollama model server
docker exec orbit-apply-model-server-1 ollama pull qwen2.5:1.5b   # one-time ~1 GB
```

The app works fully without Docker: AI features degrade to a truthful "model not connected" state rather than faking output.

### Termux / Android notes

- `better-sqlite3` and `onnxruntime-node` ship prebuilt binaries that do not exist for Android; the server auto-falls back to JSON-file storage (`data/*.json`) and the deterministic extractor. No action needed — expect related test skips.
- `playwright-core` cannot launch Chromium on Android — `server/export.test.ts` fails at browser launch. This is environmental, not a regression.
- `os.cpus()` returns `[]` on Android; the resource probe falls back to `os.availableParallelism()`.

## Branching & PR workflow

- Branch from `main`: `feat/<slug>`, `fix/<slug>`, `docs/<slug>`.
- Keep changesets atomic — one concern per commit (see the history: `fix(security): …`, `fix(ui): …`, `feat(resume): …`).
- Open a PR with: what changed, why, how you verified it, and screenshots for any UI surface.

## Quality gates — run before every push

```bash
npx tsc --noEmit     # typecheck must be clean
npx vitest run       # the suite must stay green
```

- Never mock a capability and present it as live — degrade honestly instead.
- No user-data dependencies in tests: pin `RESUMESCAN_LLM_PROVIDER=byo_hbs_paste` for deterministic-layer tests.
- The resume sheet engine (`shared/resumeSheet.mjs`) is shared verbatim by client and server — keep it dependency-free plain ESM. If you change a design key, update `shared/customizationBridge.mjs`, `src/types/resumeCustomization.ts`, the `clampDesignConfig` validators in `src/lib/resumeDesign.ts`, and regenerate presets: `node scripts/gen-template-presets.mjs`.

## Commit conventions & DCO sign-off

- Conventional commits: `type(scope): summary` — e.g. `fix(security): loopback bind + gated origins`, `feat(resume): left-gutter date position`.
- **Developer Certificate of Origin:** every commit must be signed off — `git commit -s` appends `Signed-off-by: Your Name <you@example.com>`, certifying you wrote or have the right to submit the change under the project's license (see [developercertificate.org](https://developercertificate.org/)). PRs without sign-offs will be asked to amend.

## License

resume-scan is EPL-2.0 (`SPDX-License-Identifier: EPL-2.0`). By contributing you agree your work is submitted under that license — see `LICENSE`.
