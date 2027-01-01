// stable per-workspace identity — generated once, persisted forever. the
// hosted multi-tenant topology serves every account from the same origin
// (app.resume-scan.com), so browser-local storage collides across accounts
// unless keys carry a workspace-scoped namespace (#362: copilot transcripts
// leaked across accounts on a shared browser). a random uuid rather than
// any account material — the id itself must leak nothing.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORBIT_DATA_DIR ? path.resolve(process.env.ORBIT_DATA_DIR) : path.join(__dirname, '..', '..', 'data');
const ID_FILE = path.join(DATA_DIR, 'workspace-id.txt');

let cached = null;

export function workspaceId() {
  if (cached) return cached;
  try {
    cached = fs.readFileSync(ID_FILE, 'utf8').trim();
    if (cached) return cached;
  } catch { /* first boot */ }
  cached = crypto.randomUUID();
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(ID_FILE, cached);
  } catch { /* persistence failure degrades to per-boot identity — namespace stability lost, never fatal */ }
  return cached;
}
