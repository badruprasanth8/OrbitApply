/**
 * Live extension harness — loads the REAL unpacked extension into headless
 * Chromium (persistent context, --load-extension), intercepts a sandbox
 * Greenhouse posting via network routing so manifest URL-matching injects
 * the REAL content script, and opens sidepanel.html as an extension page.
 * Every byte of the verified pipeline is production code: real service
 * worker, real chrome.runtime messaging, real token pairing, real backend.
 *
 * The harness is a module-level singleton — expensive to launch (~8s), so
 * scenarios in 05_jobs_extension.feature share one instance.
 */
import { chromium } from 'playwright-core';
import { rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHROME = process.env.ORBIT_CHROME
  ?? 'C:\\Users\\Badru\\AppData\\Local\\ms-playwright\\chromium-1228\\chrome-win64\\chrome.exe';

export const SANDBOX_JOB_URL = 'https://job-boards.greenhouse.io/orbitsandbox/hr-operations-specialist';

// JD aligned to the fixture HR profile — strong-fit path. The honesty-gate
// inverse (low-fit hides guided fill) is asserted in a separate scenario.
const FIXTURE_HTML = `<!DOCTYPE html><html><head>
<meta property="og:site_name" content="Sandbox Robotics">
<title>HR Operations Specialist at Sandbox Robotics</title></head><body>
<div class="posting-headline"><h1 class="app-title">HR Operations Specialist</h1></div>
<div class="posting-date">Posted 18 mins ago</div>
<div class="job-description" id="content">
<p>Sandbox Robotics is hiring an HR Operations Specialist. You will own the employee lifecycle
end to end — onboarding, offboarding, hire-to-retire transactions in SAP SuccessFactors and SAP ERP HCM,
HRIS data integrity, ServiceNow case management with strict SLA governance, payroll input coordination
and compensation changes. Requirements: 3+ years in HR operations, employee lifecycle management,
onboarding, offboarding, SuccessFactors, ServiceNow, case management, SLA governance. Nice to have:
Ramco HRMS exposure. We value honest communication, careful documentation and process excellence
across the employee journey.</p>
</div>
<form id="app-form">
<label for="first">First Name</label><input id="first" name="first_name" type="text">
<label for="email">Email</label><input id="email" name="email" type="email">
<label for="phone">Phone</label><input id="phone" name="phone" type="tel">
<label for="li">LinkedIn Profile</label><input id="li" name="linkedin" type="text">
<label for="relo">Are you willing to relocate to Pune?</label><input id="relo" name="relocate" type="text">
<label for="res">Resume</label><input id="res" name="resume" type="file">
<button type="submit">Submit Application</button>
</form></body></html>`;

// a mismatch JD for the low-fit honesty gate scenario
const LOWFIT_FIXTURE_HTML = FIXTURE_HTML
  .replace('HR Operations Specialist</h1>', 'Senior Rust Kernel Engineer</h1>')
  .replace('HR Operations Specialist at Sandbox Robotics', 'Senior Rust Kernel Engineer at Sandbox Robotics')
  .replace(/<p>Sandbox Robotics is hiring[\s\S]*?employee journey\.<\/p>/,
    '<p>Sandbox Robotics is hiring a Senior Rust Kernel Engineer. You will write unsafe Rust for embedded '
    + 'kernel modules, implement zero-copy networking, and build distributed systems in Go and Python. '
    + 'Requirements: 8+ years Rust, Python, Go, Kubernetes, distributed systems, Linux kernel internals, '
    + 'lock-free concurrency and deep familiarity with the mm subsystem. Nice to have: CUDA. This role '
    + 'has nothing to do with human resources, onboarding, payroll or HRIS systems of any kind whatsoever.</p>');

export const LOWFIT_JOB_URL = 'https://job-boards.greenhouse.io/orbitsandbox/rust-kernel-engineer';

let instance = null;

export async function launchExtensionHarness(apiUrl) {
  if (instance) return instance;
  const profDir = mkdtempSync(join(tmpdir(), 'orbit-ext-harness-'));
  const context = await chromium.launchPersistentContext(profDir, {
    executablePath: CHROME,
    headless: true,
    args: [
      `--disable-extensions-except=${join(ROOT, 'extension')}`,
      `--load-extension=${join(ROOT, 'extension')}`,
    ],
  });

  let sw = null;
  for (let i = 0; i < 25 && !sw; i++) {
    sw = context.serviceWorkers().find((w) => w.url().includes('background.js'));
    if (!sw) await new Promise((r) => setTimeout(r, 300));
  }
  if (!sw) throw new Error('extension service worker never registered — manifest may be invalid');
  const extensionId = new URL(sw.url()).host;

  await context.route('https://job-boards.greenhouse.io/orbitsandbox/hr-operations-specialist', (route) => {
    route.fulfill({ contentType: 'text/html', body: FIXTURE_HTML });
  });
  await context.route('https://job-boards.greenhouse.io/orbitsandbox/rust-kernel-engineer', (route) => {
    route.fulfill({ contentType: 'text/html', body: LOWFIT_FIXTURE_HTML });
  });

  // panel first: in production the panel is docked beside the job tab; here it
  // is a tab, so it must open BEFORE the job tab for the job tab to be active
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await panel.waitForTimeout(500);

  // when aimed at a non-default backend (gauntlet isolation), seed the
  // extension storage key BEFORE pairing so every fetch hits the right port
  if (!apiUrl.includes(':4177')) {
    await panel.evaluate(async (url) => { await chrome.storage.local.set({ orbitBackendUrl: url }); }, apiUrl);
  }

  // pair through the real UI — code input, pair button, backend exchange
  const codeRes = await (await fetch(`${apiUrl}/api/extension/pairing-code`)).json();
  if (!codeRes?.code) throw new Error('pairing code unavailable from backend');
  await panel.fill('#codeInput', codeRes.code);
  await panel.click('#pairBtn');
  await panel.waitForFunction(() => document.getElementById('connText')?.textContent?.includes('Connected'), { timeout: 8000 });

  instance = { context, panel, extensionId, profDir, apiUrl };
  return instance;
}

/** navigate a fresh job tab to the sandbox posting; returns the job page */
export async function browseSandboxJob(h, url = SANDBOX_JOB_URL) {
  const job = await h.context.newPage();
  await job.goto(url);
  await job.waitForTimeout(2600); // content-script ambient scan + publish debounce
  return job;
}

export async function closeExtensionHarness() {
  if (!instance) return;
  const { context, profDir } = instance;
  instance = null;
  await context.close().catch(() => {});
  rmSync(profDir, { recursive: true, force: true });
}

/** test-only hook so the runner can tear down at suite end */
export function _getHarnessInstance() {
  return instance;
}
