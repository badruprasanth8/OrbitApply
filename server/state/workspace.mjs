// workspace state load/save — moved verbatim from server/index.mjs as part
// of the file-size decomposition (#160). pure move, zero behavior change.
// sanitize-on-read at the trust boundary: entity arrays written before
// element validation existed can hold junk entries that crash the UI.

import { loadWorkspaceStateSync, saveWorkspaceStateSync } from './store.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORBIT_DATA_DIR ? path.resolve(process.env.ORBIT_DATA_DIR) : path.join(__dirname, '..', '..', 'data');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function defaultState() {
  return {
    accounts: [],
    profile: null,
    applications: [],
    autoApplyConfig: {
      minMatchScore: 70,
      maxApplications: 10,
      remoteOnly: false,
      autoTailorNote: true,
      accountId: '',
      executionMode: 'dry-run',
      delayMs: 4000,
    },
  };
}

// State persistence is delegated to server/state/store.mjs (SQLite with JSON
// fallback). The HTTP contract is unchanged — whole-blob load/save.
export function loadState() {
  ensureDataDir();
  try {
    const persisted = loadWorkspaceStateSync();
    if (persisted && typeof persisted === 'object') {
      const state = { ...defaultState(), ...persisted };
      // Sanitize-on-read: entity arrays written before element validation
      // existed can hold junk entries (nulls, numbers) that crash the UI the
      // moment it maps them. Filter honestly at the trust boundary — the
      // alternative is workspaces bricked by their own history.
      // Keys absent from the workspace stay absent: `profiles` in particular is
      // a legacy-switch — its mere presence (even empty) moves contact lookups
      // off the legacy single-profile path, so inventing it here would break
      // OTP resend flows on pre-profiles workspaces.
      for (const key of ['accounts', 'applications', 'profiles', 'outreach', 'interviewFeedback', 'scanJobs']) {
        if (!(key in state)) continue;
        if (Array.isArray(state[key])) {
          state[key] = state[key].filter((entry) => entry !== null && typeof entry === 'object' && !Array.isArray(entry));
        } else {
          // corrupted non-array: keys with defaults fall back to empty, keys
          // that are legacy-switches are dropped as if never written.
          if (Array.isArray(defaultState()[key])) state[key] = [];
          else delete state[key];
        }
      }
      // experience entries written before ids existed have no id at all —
      // every per-entry editor operation (delete, rename, include/exclude)
      // then matches `undefined === undefined` and hits ALL entries at once.
      // Assign stable ids once here; the next state write persists them.
      const ensureEntryIds = (prof) => {
        if (!prof || typeof prof !== 'object' || !Array.isArray(prof.experience)) return;
        for (const e of prof.experience) {
          if (e && typeof e === 'object' && (typeof e.id !== 'string' || !e.id)) {
            e.id = `exp-${crypto.randomUUID()}`;
          }
        }
      };
      ensureEntryIds(state.profile);
      if (Array.isArray(state.profiles)) {
        for (const entry of state.profiles) ensureEntryIds(entry?.profile);
      }
      return state;
    }
  } catch {
    // corrupted store — fall through to defaults
  }
  return defaultState();
}

export function saveState(state) {
  ensureDataDir();
  saveWorkspaceStateSync(state);
}
