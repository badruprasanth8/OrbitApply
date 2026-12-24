/**
 * Visual screenshot audit — captures every upgrade surface at 1440x900 and
 * 1280x800 for human/agent inspection, plus automated geometry + console-error
 * assertions. Writes PNGs to qa-shots/.
 */
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.ORBIT_CHROME
  ?? 'C:\\Users\\Badru\\AppData\\Local\\ms-playwright\\chromium-1228\\chrome-win64\\chrome.exe';
const BASE = 'http://localhost:5173';
const API = 'http://127.0.0.1:4177';
const OUT = join(ROOT, 'qa-shots');
mkdirSync(OUT, { recursive: true });

const issues = [];
const note = (id, msg) => { issues.push({ id, msg }); console.log(`  ISSUE [${id}]: ${msg}`); };

async function getState() { const r = await fetch(`${API}/api/state`); return r.json(); }
async function putState(s) {
  await fetch(`${API}/api/state`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) });
}

async function checkGeometry(page, tag) {
  const probe = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('body *').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > window.innerWidth + 2 && r.left < window.innerWidth) {
        bad.push(`${el.tagName.toLowerCase()}.${(el.className || '').toString().slice(0, 40)} right=${Math.round(r.right)}`);
      }
    });
    return { vw: window.innerWidth, overflow: bad.slice(0, 5) };
  });
  if (probe.overflow.length) note(tag, `horizontal overflow at ${probe.vw}px: ${probe.overflow.join(' | ')}`);
  return probe;
}

async function main() {
  const backup = await getState();
  console.log('state backed up');
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });

  try {
  for (const [VW, VH] of [[1440, 900], [1280, 800]]) {
    const tag = `${VW}x${VH}`;
    const context = await browser.newContext({ viewport: { width: VW, height: VH } });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 160)); });
    page.on('pageerror', (e) => consoleErrors.push(String(e).slice(0, 160)));

    // ---- 1. tray control center popover (stubbed green, log drawer open) ----
    let html = readFileSync(join(ROOT, 'electron', 'controlPanel.html'), 'utf8');
    const state = {
      tray: 'green', version: '1.0.0', platform: 'win32', launchAtLogin: true,
      services: {
        core: { key: 'core', label: 'Core Engine & Database', state: 'running', uptimeSec: 3725, detail: 'SQLite WAL healthy' },
        workspace: { key: 'workspace', label: 'Workspace UI', state: 'running', uptimeSec: 3700, detail: 'serving' },
        model: { key: 'model', label: 'Local AI Model Server', state: 'running', uptimeSec: 3600, detail: 'docker qwen2.5' },
        bridge: { key: 'bridge', label: 'Browser Extension Bridge', state: 'running', uptimeSec: 3500, detail: 'Paired (2 active tabs)' },
      },
    };
    const stateJson = JSON.stringify(state).replace(/<\//g, '<\\/');
    const stub = '<script>window.orbitControl={getState:async()=>(' + stateJson + '),serviceAction:async()=>(' + stateJson + '),globalAction:async()=>(' + stateJson + '),getLogs:async()=>[{at:"",text:"listening on 4177"},{at:"",text:"SQLite WAL mode enabled"},{at:"",text:"extraction service ready"}],openDataFolder:async()=>true,setLaunchAtLogin:async()=>true,copyPairingCode:async()=>({ok:true,code:"ABCD-1234"}),openDashboard:async()=>{},openDesignStudio:async()=>{},closePanel:async()=>{},onState:()=>()=>{}};</scr' + 'ipt>';
    html = html.replace('<script>', stub + '<script>');
    const cp = await context.newPage();
    await cp.setContent(html, { waitUntil: 'load' });
    await cp.waitForTimeout(700);
    await cp.screenshot({ path: join(OUT, `tray-control-center-${tag}.png`) });
    // open a log drawer
    const logBtn = cp.locator('text=Logs').first();
    if (await logBtn.count()) { await logBtn.click(); await cp.waitForTimeout(400); await cp.screenshot({ path: join(OUT, `tray-logs-${tag}.png`) }); }
    else note('tray-logs', 'no Logs button found in control center');
    await cp.close();
    console.log(`  tray control center captured (${tag})`);

    // ---- 2. templates gallery ----
    await page.goto(`${BASE}/?mode=studio`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    // navigate into templates sub-tab if needed
    const tplTab = page.locator('button:has-text("Templates"), [role="tab"]:has-text("Templates")').first();
    if (await tplTab.count()) { await tplTab.click(); await page.waitForTimeout(1200); }
    await page.screenshot({ path: join(OUT, `templates-gallery-${tag}.png`), fullPage: false });
    await checkGeometry(page, `gallery-${tag}`);
    console.log(`  templates gallery captured (${tag})`);

    // ---- 3. customize pane: palette grid + granular controls ----
    const custBtn = page.locator('text=Customize').first();
    if (await custBtn.count()) {
      await custBtn.click(); await page.waitForTimeout(900);
      // expand the colors card for the palette grid
      const colorsCard = page.locator('[data-testid="customize-colors"]').first();
      if (await colorsCard.count()) { await colorsCard.click(); await page.waitForTimeout(600); }
      await page.screenshot({ path: join(OUT, `customize-palettes-${tag}.png`) });
      console.log(`  customize palettes captured (${tag})`);
    } else note(`customize-${tag}`, 'Customize control not found in studio');

    // ---- 4. multi-page packed document ----
    const experience = Array.from({ length: 9 }, (_, i) => ({
      company: `Company ${i + 1} Ltd`, role: 'Senior Engineer', duration: '2020 - 2022',
      highlights: [
        'Led migration of legacy services to event-driven architecture, cutting latency 38%',
        'Mentored four engineers through structured pairing and design review',
        'Shipped observability stack across 12 production services',
      ],
    }));
    const longProfile = {
      fullName: 'Jordan Avery', headline: 'Senior Software Engineer',
      email: 'j@example.com', phone: '+1 555 0100', location: 'Austin, TX',
      summary: 'Product-minded engineer with nine years building resilient platforms across fintech and healthtech.',
      experience, skills: ['TypeScript', 'Node.js', 'React', 'PostgreSQL', 'AWS', 'Docker'],
      education: 'B.S. Computer Science, State University, 2011 - 2015',
    };
    const res = await fetch(`${API}/api/export/preview-html`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: longProfile, template: 'classic-ats' }),
    });
    const { html: docHtml } = await res.json();
    const mp = await context.newPage();
    await mp.setContent(docHtml, { waitUntil: 'load' });
    await mp.waitForFunction(() => window.__resumePageCount > 0, null, { timeout: 8000 });
    await mp.waitForTimeout(400);
    const mpProbe = await mp.evaluate(() => ({
      pages: window.__resumePageCount,
      domPages: document.querySelectorAll('.resumePage').length,
    }));
    await mp.screenshot({ path: join(OUT, `multipage-${tag}.png`), fullPage: true });
    if (mpProbe.pages !== mpProbe.domPages) note(`multipage-${tag}`, `page count mismatch: window=${mpProbe.pages} dom=${mpProbe.domPages}`);
    await mp.close();
    console.log(`  multipage packed document captured (${tag}): ${mpProbe.pages} pages`);

    // ---- 5. mirror compare slider (real flow, restored after) ----
    await page.goto(BASE + '/?mode=orbitai&cat=design&prompt=' + encodeURIComponent('make the accent color deep crimson'), { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);
    const input = page.locator('[data-testid="orbit-ai-input"]');
    try {
      await input.waitFor({ timeout: 15000 });
      const current = await input.inputValue();
      if (!current.trim()) await input.fill('make the accent color deep crimson');
      await input.press('Enter');
      // wait for the edit to land — compare-toggle becomes enabled once history exists
      const toggle = page.locator('[data-testid="compare-toggle"]');
      await page.waitForFunction(
        () => { const b = document.querySelector('[data-testid="compare-toggle"]'); return b && !b.disabled; },
        null, { timeout: 90000 },
      );
      await toggle.click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: join(OUT, 'mirror-slider-' + tag + '.png') });
      // geometric bleed audit: BEFORE layer must be clipped at the divider
      const bleed = await page.evaluate(() => {
        const mirror = document.querySelector('[data-testid="compare-mirror"]');
        if (!mirror) return 'compare-mirror container missing';
        const frames = Array.from(mirror.querySelectorAll('iframe'));
        if (frames.length < 2) return 'expected two layered iframes in the mirror';
        const beforeWrap = frames[1].parentElement;
        const cs = getComputedStyle(beforeWrap);
        if (cs.overflow !== 'hidden') return 'before wrapper lacks overflow hidden clip';
        const slider = document.querySelector('[data-testid="compare-slider"]');
        if (!slider) return 'compare slider input missing';
        return null;
      });
      if (bleed) note('mirror-' + tag, bleed);
      console.log('  mirror compare slider captured (' + tag + ')');
    } catch (err) {
      note('mirror-' + tag, 'mirror flow failed: ' + String(err).slice(0, 120));
    }

    if (consoleErrors.length) note(`console-${tag}`, `${consoleErrors.length} console errors: ${consoleErrors.slice(0, 3).join(' | ')}`);
    await context.close();
  }

  } finally {
  await browser.close().catch(() => {});
  // restore master state exactly as found — guaranteed even when a capture throws
  await putState(backup);
  }
  console.log('state restored');

  writeFileSync(join(OUT, 'audit-issues.json'), JSON.stringify(issues, null, 2));
  console.log(issues.length ? `\n${issues.length} ISSUE(S) FOUND` : '\nVISUAL AUDIT CLEAN — zero defects');
  process.exit(issues.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
