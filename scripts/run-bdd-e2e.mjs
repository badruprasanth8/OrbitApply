/**
 * Live BDD e2e runner — executes every Gherkin scenario in features/ against
 * the RUNNING app (vite :5173 + backend :4177 + docker qwen :8000) in a real
 * Chromium browser. Backs up the master state before the suite and restores
 * it afterwards, so behavioral tests may mutate freely.
 *
 * Usage: node scripts/run-bdd-e2e.mjs [--viewport=1440x900]
 */
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFeatureDir } from '../tests/bdd/gherkin.mjs';
import { buildRegistry } from '../tests/bdd/steps.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.ORBIT_CHROME
  ?? 'C:\\Users\\Badru\\AppData\\Local\\ms-playwright\\chromium-1228\\chrome-win64\\chrome.exe';
const BASE = process.env.ORBIT_BASE_URL ?? 'http://localhost:5173';
const API = process.env.ORBIT_API_URL ?? 'http://127.0.0.1:4177';
const vwArg = process.argv.find((a) => a.startsWith('--viewport='));
const [VW, VH] = (vwArg ? vwArg.split('=')[1] : '1440x900').split('x').map(Number);

const features = parseFeatureDir(join(ROOT, 'features'));
const registry = buildRegistry();

const results = [];
const fail = (msg) => { throw new Error(msg); };

async function getState() {
  const res = await fetch(`${API}/api/state`);
  if (!res.ok) fail(`state backup failed: ${res.status}`);
  return res.json();
}
async function putState(state) {
  const res = await fetch(`${API}/api/state`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state),
  });
  if (!res.ok) fail(`state restore failed: ${res.status}`);
}

async function main() {
  console.log(`BDD e2e — ${features.length} feature files, viewport ${VW}x${VH}`);
  console.log(`backend ${API} · app ${BASE}\n`);

  // ---- suite setup: backup + per-scenario accent normalization so color
  // prompts never degrade into no-ops (an earlier scenario may legitimately
  // SAVE crimson; the next crimson prompt must still produce a real diff) ----
  const backup = await getState();
  async function normalizeAccent() {
    const cur = await getState();
    const activeEntry = cur?.profiles?.find?.((x) => x.id === cur.activeProfileId) ?? cur?.profiles?.[0];
    if (activeEntry?.profile) {
      activeEntry.profile.design = { ...(activeEntry.profile.design ?? {}), accentColor: '#047857' };
      await putState(cur);
    }
  }
  await normalizeAccent();

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({ viewport: { width: VW, height: VH } });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));

  let restoreNeeded = true;
  try {
    for (const feature of features) {
      console.log(`Feature: ${feature.name}`);
      for (const scenario of feature.scenarios) {
        const ctx = { page, baseUrl: BASE, apiUrl: API, vars: {}, consoleErrors };
        consoleErrors.length = 0;
        const started = Date.now();
        let status = 'passed';
        let error = null;
        try {
          await normalizeAccent();
          for (const step of scenario.steps) {
            const match = registry.match(step.text);
            if (!match) throw new Error(`no step definition: "${step.text}"`);
            await match.handler(ctx, ...match.args);
          }
        } catch (err) {
          status = 'failed';
          error = String(err?.message ?? err);
        }
        const ms = Date.now() - started;
        results.push({ feature: feature.name, scenario: scenario.name, status, ms, error, line: scenario.line, file: feature.file });
        console.log(`  ${status === 'passed' ? 'PASS' : 'FAIL'}  ${scenario.name} (${ms}ms)${error ? `\n       ${error.split('\n')[0]}` : ''}`);
      }
      console.log('');
    }
  } finally {
    // ---- restore the master state exactly as found ----
    if (restoreNeeded) {
      try { await putState(backup); console.log('master state restored from backup'); }
      catch (err) { console.error(`!! state restore FAILED: ${err}`); }
    }
    await browser.close().catch(() => {});
    try { const { closeExtensionHarness } = await import('../tests/bdd/extensionHarness.mjs'); await closeExtensionHarness(); } catch { /* harness never launched */ }
  }

  const passed = results.filter((r) => r.status === 'passed').length;
  const failed = results.length - passed;
  console.log(`\n${passed}/${results.length} scenarios passed${failed ? ` — ${failed} FAILED` : ''}`);
  writeFileSync(join(ROOT, 'bdd-results.json'), JSON.stringify({ viewport: `${VW}x${VH}`, when: new Date().toISOString(), results }, null, 2));
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(2); });
