/**
 * Booted-server harness for black-box e2e tests.
 *
 * Spawns the real server entry as a child process on an ephemeral port with
 * an isolated data dir — no mocking, no module injection: exactly what a
 * desktop user or a hosted tenant container runs. Tests talk to it over HTTP.
 *
 * The ephemeral port matters in CI: parallel workers and the runner's own
 * services can occupy any fixed port, so PORT=0 + parsing the boot log is
 * the only collision-free scheme.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENTRY = path.join(__dirname, '..', '..', 'server', 'index.mjs');

/**
 * @param {object} extraEnv — additional env overrides for the server child
 * @returns {Promise<{ baseUrl: string, dataDir: string, child: import('node:child_process').ChildProcess, stop: () => Promise<void> }>}
 */
export async function bootServer(extraEnv = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-e2e-data-'));
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    env: {
      ...process.env,
      PORT: '0',
      ORBIT_DATA_DIR: dataDir,
      // deterministic no-network provider unless a test says otherwise
      RESUMESCAN_LLM_PROVIDER: 'byo_hbs_paste',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let bootLog = '';
  const baseUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server boot timeout. log: ${bootLog.slice(-800)}`)), 30_000);
    const onData = (buf) => {
      bootLog += String(buf);
      const m = bootLog.match(/\[resume-scan-api\] listening on (http:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited during boot (code ${code}). log: ${bootLog.slice(-800)}`));
    });
  });

  async function stop() {
    if (child.killed) return;
    child.kill('SIGTERM');
    await Promise.race([
      new Promise((r) => child.once('exit', r)),
      new Promise((r) => setTimeout(r, 5000)),
    ]);
    try { child.kill('SIGKILL'); } catch { /* already dead */ }
  }

  return { baseUrl, dataDir, child, stop, bootLog: () => bootLog };
}

/** Fetch helper with a sane timeout so a hung endpoint fails fast and readably. */
export async function apiFetch(baseUrl, pathName, { method = 'GET', body, headers = {}, timeoutMs = 8000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}${pathName}`, {
      method,
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* html or empty */ }
    return { status: res.status, json, text, headers: res.headers };
  } finally {
    clearTimeout(timer);
  }
}
