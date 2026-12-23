// Suite-wide hermetic invariant: every vitest worker gets its own isolated
// ORBIT_DATA_DIR before any server module loads (store.mjs, tempEmail.mjs and
// dbosEngine.mjs all read it). Without this, parallel test files contended on
// the real dev database + workflow journal, which produced exactly the
// pass-solo/fail-in-suite flakiness this file exists to kill.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.ORBIT_DATA_DIR) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `orbit-suite-w${process.env.VITEST_WORKER_ID ?? 'x'}-`));
  process.env.ORBIT_DATA_DIR = dir;
}

// tests exercise the API surface only — static SPA serving is a production
// desktop concern and would shadow 404 expectations on unknown routes
process.env.ORBIT_SERVE_STATIC = '0';
