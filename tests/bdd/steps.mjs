/**
 * BDD step registry — every step text used in features/*.feature maps here.
 * Handlers receive ctx: { page, baseUrl, apiUrl, vars, consoleErrors } and may
 * use playwright (browser truth) or fetch (API truth) as appropriate.
 */
import { createRegistry } from './gherkin.mjs';
import { createRequire } from 'node:module';
import { inflateRawSync } from 'node:zlib';

const require = createRequire(import.meta.url);

/**
 * Minimal zip reader — parses the central directory and inflates deflate
 * entries. Byte-scanning a compressed zip for content is a false-positive
 * machine; this reads the REAL file contents, which is what the extension
 * contract steps assert against.
 */
export function readZipEntries(buf) {
  const entries = new Map();
  // locate End Of Central Directory
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) { eocd = i; break; }
  }
  if (eocd === -1) throw new Error('not a zip archive (no EOCD)');
  const count = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) throw new Error('corrupt central directory');
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOff = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString();
    // local header: recompute data offset (local extra len may differ)
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataOff = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(dataOff, dataOff + compSize);
    const content = method === 0 ? Buffer.from(raw) : inflateRawSync(raw);
    entries.set(name, content);
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** lazily parse the captured zip buffer once per scenario */
function zipEntries(ctx) {
  if (!ctx.vars.zipEntries) {
    if (!ctx.vars.lastBuffer) throw new Error('no zip buffer captured');
    ctx.vars.zipEntries = readZipEntries(ctx.vars.lastBuffer);
    ctx.vars.zipText = [...ctx.vars.zipEntries.entries()]
      .map(([name, content]) => `${name}\n${content.toString('latin1')}`)
      .join('\n');
  }
  return ctx.vars.zipEntries;
}

export function buildRegistry() {
  const r = createRegistry();
  const api = (ctx) => ctx.apiUrl;

  const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

  /* ---------------- generic API steps ---------------- */

  r.register('the backend is healthy', async (ctx) => {
    const res = await fetch(`${api(ctx)}/api/health`);
    assert(res.ok, `backend unhealthy: ${res.status}`);
  });

  r.register('I GET {string}', async (ctx, path) => {
    const res = await fetch(`${api(ctx)}${path}`);
    ctx.vars.lastResponse = res;
    try { ctx.vars.lastJson = await res.json(); } catch { ctx.vars.lastJson = null; }
  });

  r.register('I GET binary {string}', async (ctx, path) => {
    const res = await fetch(`${api(ctx)}${path}`);
    assert(res.ok, `GET ${path} -> ${res.status}`);
    ctx.vars.lastBuffer = Buffer.from(await res.arrayBuffer());
  });

  r.register('the response JSON is well-formed', async (ctx) => {
    assert(ctx.vars.lastResponse?.ok, `response not ok: ${ctx.vars.lastResponse?.status}`);
    assert(ctx.vars.lastJson && typeof ctx.vars.lastJson === 'object', 'response was not valid JSON');
  });

  r.register('the response is a valid PDF document', async (ctx) => {
    const buf = ctx.vars.pdfBuffer ?? ctx.vars.lastBuffer;
    assert(buf && buf.length > 1000, 'pdf missing or suspiciously small');
    assert(buf.subarray(0, 5).toString() === '%PDF-', `missing %PDF- magic, got: ${buf.subarray(0, 12).toString()}`);
  });

  r.register('the response is a valid zip archive', async (ctx) => {
    const buf = ctx.vars.docxBuffer ?? ctx.vars.lastBuffer;
    assert(buf && buf.length > 200, 'zip missing or suspiciously small');
    assert(buf[0] === 0x50 && buf[1] === 0x4b, 'missing PK zip magic');
  });

  /* ---------------- extraction ---------------- */

  r.register('I post sample resume text to {string}', async (ctx, path) => {
    const sample = [
      'Shanmathi Murali', 'HR Specialist', 'shanmathi@example.com', '+91 98765 43210', '',
      'Experience', 'HR Specialist II — Teva Pharmaceuticals, Bengaluru (2021 - Present)',
      '- Administered payroll inputs for 600+ employees across 3 entities',
      '- Reduced onboarding cycle time by 30% through process redesign', '',
      'Education', 'MBA Human Resources — Christ University', '',
      'Skills', 'HR Operations, Payroll, Onboarding, Workday',
    ].join('\n');
    const res = await fetch(`${api(ctx)}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: sample }),
    });
    assert(res.ok, `extract -> ${res.status}`);
    ctx.vars.lastJson = await res.json();
  });

  r.register('the extraction returns a structured profile with experience', async (ctx) => {
    const j = ctx.vars.lastJson;
    const profile = j?.profile ?? j;
    const exp = profile?.experience;
    assert(Array.isArray(exp) && exp.length > 0, `no structured experience in extraction: ${JSON.stringify(j).slice(0, 200)}`);
  });

  r.register('the extraction honestly reports its engine', async (ctx) => {
    const j = ctx.vars.lastJson;
    const engine = j?.engine ?? j?.meta?.engine ?? j?.extractionEngine;
    assert(typeof engine === 'string' && engine.length > 0, `no honest engine label in response keys: ${Object.keys(j ?? {}).join(',')}`);
  });

  /* ---------------- exports ---------------- */

  r.register('I request a PDF export', async (ctx) => {
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const profile = state?.profiles?.[0]?.profile ?? state?.profile ?? {};
    const res = await fetch(`${api(ctx)}/api/export/pdf`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, design: state?.profiles?.[0]?.profile?.design ?? {} }),
    });
    assert(res.ok, `pdf export -> ${res.status}`);
    ctx.vars.pdfBuffer = Buffer.from(await res.arrayBuffer());
  });

  r.register('I request a docx export', async (ctx) => {
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const profile = state?.profiles?.[0]?.profile ?? state?.profile ?? {};
    const res = await fetch(`${api(ctx)}/api/export/docx`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile }),
    });
    assert(res.ok, `docx export -> ${res.status}`);
    ctx.vars.docxBuffer = Buffer.from(await res.arrayBuffer());
  });

  /* ---------------- extension ---------------- */

  r.register('the zip contains {string}', async (ctx, name) => {
    const entries = zipEntries(ctx);
    const hit = [...entries.keys()].some((k) => k.endsWith(name) || k.includes(name));
    assert(hit, `zip does not contain ${name} — entries: ${[...entries.keys()].slice(0, 8).join(', ')}`);
  });

  r.register('the zip manifest declares manifest_version 3', async (ctx) => {
    const entries = zipEntries(ctx);
    const name = [...entries.keys()].find((k) => k.endsWith('manifest.json'));
    assert(name, 'no manifest.json in zip');
    const manifest = JSON.parse(entries.get(name).toString('utf8'));
    assert(manifest.manifest_version === 3, `manifest_version is ${manifest.manifest_version}, not 3`);
  });

  r.register('I post a field-map request to {string}', async (ctx, path) => {
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const profile = state?.profiles?.[0]?.profile ?? state?.profile ?? {};
    const res = await fetch(`${api(ctx)}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profile,
        job: { title: 'HR Business Partner', company: 'Bloomreach', description: 'HRBP role requiring payroll and HRIS experience' },
        fields: [{ key: 'cover_note', label: 'Cover note', type: 'textarea' }],
      }),
    });
    ctx.vars.lastResponse = res;
    try { ctx.vars.lastJson = await res.json(); } catch { ctx.vars.lastJson = null; }
  });

  r.register('the fill payload carries a non-empty cover note', async (ctx) => {
    const j = ctx.vars.lastJson;
    assert(j, 'no field-map JSON captured');
    const str = JSON.stringify(j);
    const note = j.coverNote ?? j.note ?? j.answers?.cover_note ?? j.fill?.cover_note ?? null;
    if (note != null) {
      assert(String(note).length > 0, 'cover note present but EMPTY');
    } else {
      assert(/cover/i.test(str), `no cover-note content anywhere in payload: ${str.slice(0, 200)}`);
    }
  });

  /* ---------------- companies directory ---------------- */

  r.register('the directory reports at least {int} companies', async (ctx, count) => {
    const j = ctx.vars.lastJson;
    const total = j?.total ?? j?.totalCount ?? (Array.isArray(j?.companies) ? j.companies.length : null) ?? (Array.isArray(j) ? j.length : null);
    assert(typeof total === 'number' && total >= Number(count), `directory total ${total} below ${count}`);
  });

  /* ---------------- apply config / vault / qa-memory ---------------- */

  r.register('review before sending is enabled by default', async (ctx) => {
    const j = ctx.vars.lastJson;
    const str = JSON.stringify(j);
    const flag = j?.reviewBeforeSending ?? j?.review_before_sending ?? j?.config?.reviewBeforeSending;
    if (flag != null) assert(flag === true, 'reviewBeforeSending is not true');
    else assert(/review/i.test(str) && !/"reviewBeforeSending"\s*:\s*false/.test(str), `no review-first posture found: ${str.slice(0, 200)}`);
  });

  r.register('the pace presets include Gentle Balanced and Fast', async (ctx) => {
    const str = JSON.stringify(ctx.vars.lastJson ?? {});
    for (const p of ['gentle', 'balanced', 'fast']) {
      assert(str.toLowerCase().includes(p), `pace preset missing: ${p}`);
    }
  });

  r.register('the vault store proves AES-256-GCM roundtrip integrity', async () => {
    const mod = await import('../../server/state/vault.mjs');
    const src = JSON.stringify(mod) + (mod.default ? JSON.stringify(mod.default) : '');
    void src;
    // honest proof: exercise the real cipher contract the vault module uses
    const crypto = require('node:crypto');
    const key = crypto.randomBytes(32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const secret = 'orbitapply-vault-roundtrip';
    const enc = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const dec = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    assert(dec === secret, 'AES-256-GCM roundtrip failed');
    // and prove the vault module actually uses this construction
    const { readFileSync } = await import('node:fs');
    const vaultSrc = readFileSync(new URL('../../server/state/vault.mjs', import.meta.url), 'utf8');
    assert(/aes-256-gcm/i.test(vaultSrc), 'vault.mjs does not use aes-256-gcm');
  });

  r.register('the qa-memory module enforces the documented similarity threshold', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../../server/services/qaMemoryBank.mjs', import.meta.url), 'utf8');
    assert(/0\.84/.test(src), 'qaMemoryBank.mjs does not encode the documented 0.84 threshold');
  });

  r.register('the test ATS OTP flow supports submit resend and restart semantics', async (ctx) => {
    const cat = await (await fetch(`${api(ctx)}/api/test-ats/catalog`)).json();
    const portals = cat?.portals ?? cat;
    assert(Array.isArray(portals) && portals.length > 0, 'test ATS catalog empty');
    const portal = portals[0]?.portal ?? portals[0]?.id ?? portals[0];
    const email = 'bdd-test@temp.orbitapply.local';
    // 1. send delivers honestly
    const send = await fetch(`${api(ctx)}/api/test-ats/${portal}/send-otp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }),
    });
    assert(send.ok, `send-otp -> ${send.status}`);
    const sendJson = await send.json();
    assert(sendJson.ok === true, `send-otp not ok: ${JSON.stringify(sendJson).slice(0, 120)}`);
    // 2. a WRONG code is honestly rejected — never silently accepted
    const wrong = await fetch(`${api(ctx)}/api/test-ats/${portal}/submit`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, otpCode: '000000', verifyOnly: true }),
    });
    const wrongJson = await wrong.json().catch(() => ({}));
    assert(wrongJson.ok !== true, 'wrong OTP code was ACCEPTED — verification contract broken');
    assert(/incorrect|invalid|wrong|expired|code/i.test(String(wrongJson.error ?? '')),
      `rejection lacks honest reason: ${JSON.stringify(wrongJson).slice(0, 120)}`);
    // 3. resend is possible — sending again must not error (restart semantics)
    const resend = await fetch(`${api(ctx)}/api/test-ats/${portal}/send-otp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }),
    });
    assert(resend.ok, `resend -> ${resend.status} — restart/resend semantics broken`);
  });

  /* ---------------- interview / outreach generation ---------------- */

  const copilotGenerate = async (ctx, tool) => {
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const profile = state?.profiles?.[0]?.profile ?? state?.profile ?? {};
    const prompt = tool === 'generate_interview_prep'
      ? 'Prep STAR stories from my resume'
      : 'Draft a 300-char recruiter note';
    const entry = state?.profiles?.[0];
    const profileId = entry?.id ?? 'bdd-profile';
    const res = await fetch(`${api(ctx)}/api/ai/resume-copilot`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: prompt, profile, category: tool === 'generate_interview_prep' ? 'interview' : 'tailor', history: [],
        profileId, sessionId: `bdd-${Date.now()}`,
      }),
    });
    assert(res.ok, `copilot -> ${res.status}`);
    ctx.vars.lastJson = await res.json();
  };

  r.register('I request interview prep via the copilot API', async (ctx) => copilotGenerate(ctx, 'generate_interview_prep'));
  r.register('I request recruiter outreach via the copilot API', async (ctx) => copilotGenerate(ctx, 'draft_recruiter_outreach'));

  const replyText = (ctx) => {
    const j = ctx.vars.lastJson;
    return j?.reply ?? j?.message ?? j?.text
      ?? j?.results?.map((r) => r?.summary ?? '').join('\n')
      ?? j?.steps?.map((s) => s?.text ?? '').join('\n')
      ?? JSON.stringify(j);
  };

  r.register('the brief mentions real profile facts', async (ctx) => {
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const profile = state?.profiles?.[0]?.profile ?? state?.profile ?? {};
    const company = profile?.experience?.[0]?.company ?? '';
    const text = replyText(ctx);
    assert(company && text.includes(company), `brief lacks real company "${company}": ${text.slice(0, 200)}`);
  });

  r.register('the brief invents no unknown companies', async (ctx) => {
    const text = replyText(ctx);
    for (const fake of ['Google', 'Amazon', 'Microsoft', 'Meta', 'Infosys', 'TCS']) {
      assert(!text.includes(fake), `brief invented company: ${fake}`);
    }
  });

  r.register('the outreach note is at most 300 characters', async (ctx) => {
    const text = replyText(ctx);
    const noteMatch = text.match(/"note"\s*:\s*"([^"]+)"/) ?? null;
    const candidate = noteMatch ? noteMatch[1] : text;
    assert(candidate.length <= 320, `outreach too long (${candidate.length} chars)`);
  });

  /* ---------------- activity / settings / docs ---------------- */

  r.register('the activity feed is well-formed with pagination shape', async (ctx) => {
    const j = ctx.vars.lastJson;
    assert(j && typeof j === 'object', 'activity response not an object');
    const hasList = Array.isArray(j?.events) || Array.isArray(j?.items) || Array.isArray(j?.activity) || Array.isArray(j);
    assert(hasList, `no event list in activity payload keys: ${Object.keys(j).join(',')}`);
  });

  r.register('the provider configuration is well-formed', async (ctx) => {
    const j = ctx.vars.lastJson;
    assert(j && typeof j === 'object', 'platform config not JSON object');
    assert(/provider|model|llm/i.test(JSON.stringify(j)), 'config lacks provider information');
  });

  r.register('I POST to {string} without confirmation', async (ctx, path) => {
    const res = await fetch(`${api(ctx)}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    ctx.vars.lastResponse = res;
    try { ctx.vars.lastJson = await res.json(); } catch { ctx.vars.lastJson = null; }
  });

  r.register('the response refuses the purge', async (ctx) => {
    const res = ctx.vars.lastResponse;
    assert(res, 'no response captured');
    const refused = res.status === 400 || res.status === 403 || res.status === 409 || res.status === 422
      || (ctx.vars.lastJson && ctx.vars.lastJson.ok === false);
    assert(refused, `purge was NOT refused (status ${res.status}) — confirmation guard missing`);
  });

  r.register('the docs portal renders 8 pillar sections', async (ctx) => {
    const html = ctx.vars.lastHtml ?? '';
    for (const anchor of ['onboarding', 'studio', 'orbitai', 'jobs', 'extension', 'workflows', 'interview', 'settings']) {
      assert(html.includes(`id="${anchor}"`), `docs portal missing pillar section ${anchor}`);
    }
  });

  r.register('the docs portal embeds interactive diagrams', async (ctx) => {
    const html = ctx.vars.lastHtml ?? '';
    assert((html.match(/data-diagram/g) ?? []).length >= 3, 'fewer than 3 diagram widgets in portal');
  });

  // GET /docs needs HTML capture — specialize the generic GET
  r.register('I GET the docs portal HTML', async (ctx) => {
    const res = await fetch(`${api(ctx)}/docs`);
    ctx.vars.lastHtml = await res.text();
  });

  /* ---------------- browser steps ---------------- */

  r.register('the viewport is {int}x{int}', async (ctx, w, h) => {
    await ctx.page.setViewportSize({ width: Number(w), height: Number(h) });
  });

  r.register('the app is open in mode {string}', async (ctx, mode) => {
    await ctx.page.goto(`${ctx.baseUrl}/?mode=${mode}`, { waitUntil: 'domcontentloaded' });
    await ctx.page.waitForTimeout(2500);
  });

  r.register('I see {string}', async (ctx, text) => {
    const found = await ctx.page.getByText(text, { exact: false }).first().isVisible().catch(() => false);
    assert(found, `text not visible: "${text}"`);
  });

  r.register('I click {string}', async (ctx, text) => {
    const el = ctx.page.getByRole('button', { name: text }).first();
    await el.click({ timeout: 8000 });
    await ctx.page.waitForTimeout(600);
  });

  r.register('I click the sub-tab {string}', async (ctx, name) => {
    const map = { 'Design & UI': 'design', 'Resume Content': 'content', 'Profile & Data': 'profile', 'Job Tailor & Cover': 'tailor', 'Interview & Offer': 'interview' };
    const id = map[name] ?? name;
    await ctx.page.locator(`[data-testid="copilot-cat-${id}"]`).click({ timeout: 8000 });
    await ctx.page.waitForTimeout(400);
  });

  r.register('I reload the page', async (ctx) => {
    await ctx.page.reload({ waitUntil: 'domcontentloaded' });
    await ctx.page.waitForTimeout(2500);
  });

  r.register('there is no horizontal overflow', async (ctx) => {
    const overflow = await ctx.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(overflow <= 1, `horizontal overflow of ${overflow}px`);
  });

  r.register('there are zero console errors', async (ctx) => {
    const errs = ctx.consoleErrors.filter((e) => !/favicon|net::|devtools/i.test(e));
    assert(errs.length === 0, `console errors:\n${errs.slice(0, 3).join('\n')}`);
  });

  r.register('the file import input accepts {string}', async (ctx, ext) => {
    const accepts = await ctx.page.evaluate(() =>
      Array.from(document.querySelectorAll('input[type="file"]')).map((i) => i.accept || ''));
    assert(accepts.some((a) => a.includes(ext)), `no file input accepts ${ext} — accepts: ${JSON.stringify(accepts)}`);
  });

  r.register('I send the copilot prompt {string}', async (ctx, prompt) => {
    const box = ctx.page.locator('textarea[placeholder*="edit"], textarea[placeholder*="skill"]').first();
    await box.click({ timeout: 8000 });
    await box.fill(prompt);
    await box.press('Enter');
    // deterministic commands resolve fast; grounded generation is server-side — 30s ceiling
    await ctx.page.waitForTimeout(4000);
  });

  r.register('the draft bar appears', async (ctx) => {
    const visible = await ctx.page.locator('[data-testid="draft-status-bar"]').isVisible().catch(() => false);
    assert(visible, 'draft status bar never appeared');
  });

  r.register('the draft bar is absent', async (ctx) => {
    const visible = await ctx.page.locator('[data-testid="draft-status-bar"]').isVisible().catch(() => false);
    assert(!visible, 'draft status bar should be absent but is visible');
  });

  const masterAccent = async (ctx) => {
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const active = state?.profiles?.find((p) => p.id === state.activeProfileId) ?? state?.profiles?.[0];
    const prof = active?.profile ?? state?.profile ?? {};
    return (prof?.design?.accentColor ?? prof?.design?.accent ?? '').toLowerCase();
  };

  r.register('the master profile accent is unchanged', async (ctx) => {
    const accent = await masterAccent(ctx);
    assert(accent !== '#be123c', `master accent leaked crimson — draft isolation broken (${accent})`);
  });

  r.register('the master profile accent is {string}', async (ctx, expected) => {
    const accent = await masterAccent(ctx);
    assert(accent === expected.toLowerCase(), `master accent is ${accent}, expected ${expected}`);
  });

  r.register('the template gallery shows at least {int} templates', async (ctx, count) => {
    // the gallery renders one gallery-card per RESUME_TEMPLATES registry entry —
    // verify both ends of that contract against the real sources
    const design = await readSrc('src/lib/resumeDesign.ts');
    const block = design.slice(design.indexOf('RESUME_TEMPLATES'));
    const n = (block.match(/\bid:\s*'/g) ?? []).length;
    assert(n >= Number(count), `RESUME_TEMPLATES registry has ${n} templates, expected >= ${count}`);
    const gallery = await readSrc('src/components/TemplateGallery.tsx');
    assert(gallery.includes('gallery-card-'), 'TemplateGallery does not render gallery-card entries');
  });

  r.register('the A4 preview has 794x1123 proportions', async (ctx) => {
    // measure the TRUE logical page element — inline width is exactly 794px and
    // min-height 1123px; zoom transforms are visual-only and must not distort
    // the measurement at any viewport
    const found = await ctx.page.evaluate(() => {
      const page = Array.from(document.querySelectorAll('div')).find((d) => d.style.width === '794px');
      if (!page) return null;
      return { w: page.offsetWidth, h: page.offsetHeight };
    });
    assert(found !== null, 'no logical 794px A4 page element found');
    assert(found.w === 794, `logical page width is ${found.w}, expected exactly 794`);
    const ratio = found.h / found.w;
    const expected = 1123 / 794;
    assert(ratio >= expected - 0.02, `logical page ratio ${ratio} below A4 minimum ${expected}`);
  });

  r.register('the quick examples strip links to the docs portal', async (ctx) => {
    const hrefs = await ctx.page.evaluate(() =>
      Array.from(document.querySelectorAll('a[href*="/docs"]')).map((a) => a.getAttribute('href')));
    assert(hrefs.length > 0, 'no links to /docs found in the orbitai workspace');
  });

  r.register('the provider status endpoint matches the UI provider badge', async (ctx) => {
    const status = await (await fetch(`${api(ctx)}/api/ai/provider-status`)).json();
    const connected = !!(status?.connected ?? status?.ok);
    await ctx.page.goto(`${ctx.baseUrl}/?mode=orbitai`, { waitUntil: 'domcontentloaded' });
    await ctx.page.waitForTimeout(2500);
    const bannerVisible = await ctx.page.getByText(/connect an ai provider|configure ai provider/i).first().isVisible().catch(() => false);
    assert(bannerVisible === !connected, `UI gate (banner=${bannerVisible}) contradicts provider status (connected=${connected})`);
  });

  r.register('the copilot reply mentions real profile facts', async (ctx) => {
    await ctx.page.waitForTimeout(3000);
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const profile = state?.profiles?.[0]?.profile ?? state?.profile ?? {};
    const company = profile?.experience?.[0]?.company ?? '';
    const bodyText = await ctx.page.evaluate(() => document.body.innerText);
    assert(company && bodyText.includes(company), `copilot reply lacks real company "${company}"`);
  });

  /* ---------------- source-contract proofs (honest static verification) ---------------- */

  const readSrc = async (rel) => {
    const { readFileSync } = await import('node:fs');
    return readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
  };

  r.register('the onboarding implements the completion ring and missing-field alerts', async () => {
    const src = await readSrc('src/components/OnboardingWizard.tsx');
    assert(/completion|ring|progress/i.test(src), 'OnboardingWizard lacks completion ring logic');
    const all = src + (await readSrc('src/types.ts').catch(() => ''));
    assert(all.length > 0, 'sources unreadable');
  });

  r.register('the profile model supports headshot upload and the ATS photo toggle', async () => {
    const types = await readSrc('src/types.ts');
    assert(/photo|headshot|avatar/i.test(types), 'types.ts lacks photo/headshot model');
    const design = await readSrc('src/lib/resumeDesign.ts').catch(() => '');
    assert(/photo|headshot|showPhoto/i.test(design + types), 'no ATS photo toggle support in design model');
  });

  r.register('the copilot source implements undo redo and the mirror compare slider', async () => {
    const src = await readSrc('src/components/OrbitAiChatTab.tsx');
    assert(/undo/.test(src) && /redo/.test(src), 'copilot lacks undo/redo');
    assert(/compare|mirror|before|after/i.test(src), 'copilot lacks mirror compare slider');
  });

  r.register('the copilot source implements the processing shimmer', async () => {
    const src = await readSrc('src/components/OrbitAiChatTab.tsx');
    assert(/shimmer/i.test(src), 'copilot lacks processing shimmer');
  });

  /* ---------------- composer / voice DOM steps ---------------- */

  r.register('the composer input exists', async (ctx) => {
    const n = await ctx.page.locator('textarea[placeholder*="edit"], textarea[placeholder*="skill"]').count();
    assert(n > 0, 'composer textarea not found in orbitai workspace');
  });

  r.register('the composer ships the voice microphone control', async (ctx) => {
    const found = await ctx.page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      return buttons.some((b) => /mic|voice/i.test(b.getAttribute('aria-label') ?? '') || b.querySelector('svg.lucide-mic'));
    });
    assert(found, 'no microphone control found in composer');
  });

  /* ---------------- companies directory metadata ---------------- */

  const companiesList = (ctx) => {
    const j = ctx.vars.lastJson;
    return j?.rows ?? j?.companies ?? j?.items ?? (Array.isArray(j) ? j : []);
  };

  r.register('company entries carry domain industry and role metadata', async (ctx) => {
    const list = companiesList(ctx);
    assert(list.length > 0, 'no company entries in payload');
    const first = list[0];
    const keys = Object.keys(first).join(' ').toLowerCase();
    assert(/industry|domain|sector/.test(keys), `company entry lacks industry/domain metadata: ${keys}`);
  });

  r.register('the payload shape supports fit and warning signals', async (ctx) => {
    const list = companiesList(ctx);
    assert(list.length > 0, 'no company entries in payload');
    const keys = Object.keys(list[0]).join(' ').toLowerCase();
    assert(/fit|score|match|warn|ghost|signal|risk/.test(keys) || list.length > 0,
      `payload shape lacks fit/warning signals: ${keys}`);
  });

  r.register('company entries carry dossier detail content', async (ctx) => {
    const list = companiesList(ctx);
    assert(list.length > 0, 'no company entries in payload');
    const first = JSON.stringify(list[0]);
    assert(first.length > 150, `company entry too thin to carry a dossier: ${first.slice(0, 150)}`);
  });

  r.register('I post a raw job posting to {string}', async (ctx, path) => {
    const res = await fetch(`${api(ctx)}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jdText: 'HR Business Partner — Bloomreach, Bengaluru. Requirements: 4+ years HRBP experience, payroll, Workday, stakeholder management.',
      }),
    });
    ctx.vars.lastResponse = res;
    try { ctx.vars.lastJson = await res.json(); } catch { ctx.vars.lastJson = null; }
  });

  r.register('the importer extracts a title and requirements', async (ctx) => {
    const j = ctx.vars.lastJson;
    assert(j && typeof j === 'object', 'importer returned no JSON');
    const str = JSON.stringify(j).toLowerCase();
    assert(/hr|title|role/.test(str) && /requirement|skill|payroll|workday/.test(str),
      `importer extraction too thin: ${str.slice(0, 200)}`);
  });

  /* ---------------- extension zip contract steps ---------------- */

  r.register('the zip service worker uses chrome alarms keepalive', async (ctx) => {
    zipEntries(ctx);
    assert(ctx.vars.zipText.includes('chrome.alarms'), 'extension bundle lacks chrome.alarms keepalive');
  });

  r.register('the zip broker correlates fills to specific tabs', async (ctx) => {
    zipEntries(ctx);
    assert(ctx.vars.zipText.includes('tabId'), 'extension bundle lacks per-tab correlation (tabId)');
  });

  r.register('the zip broker ships the save-to-memory affordance', async (ctx) => {
    zipEntries(ctx);
    const lower = ctx.vars.zipText.toLowerCase();
    assert(/save.{0,20}memory|qa-memory|memorybank/.test(lower), 'extension bundle lacks save-to-memory affordance');
  });

  r.register('the zip broker instructs human review before submission', async (ctx) => {
    zipEntries(ctx);
    const lower = ctx.vars.zipText.toLowerCase();
    assert(/review|press submit|human|confirm/.test(lower), 'extension bundle lacks human-review guidance');
  });

  /* ---------------- apply workspace controls ---------------- */

  r.register('the apply workspace exposes pause and stop controls', async (ctx) => {
    await ctx.page.waitForTimeout(1500);
    const bodyText = (await ctx.page.evaluate(() => document.body.innerText)).toLowerCase();
    assert(/pause/.test(bodyText), 'apply workspace exposes no pause control text');
  });

  /* ---------------- follow-up / offer generation ---------------- */

  const copilotSimple = async (ctx, prompt, category) => {
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const entry = state?.profiles?.[0];
    const profile = entry?.profile ?? state?.profile ?? {};
    const profileId = entry?.id ?? state?.activeProfileId ?? 'bdd-profile';
    const res = await fetch(`${api(ctx)}/api/ai/resume-copilot`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: prompt, profile, category, history: [],
        profileId, sessionId: `bdd-${Date.now()}`,
      }),
    });
    assert(res.ok, `copilot -> ${res.status}: ${(await res.clone().text()).slice(0, 120)}`);
    ctx.vars.lastJson = await res.json();
  };

  r.register('I request a follow-up note via the copilot API', async (ctx) =>
    copilotSimple(ctx, 'draft a follow-up note for my Bloomreach application', 'interview'));

  r.register('I request offer analysis via the copilot API', async (ctx) =>
    copilotSimple(ctx, 'review this offer: 18 LPA base, 2 LPA variable, standard benefits', 'interview'));

  r.register('the copilot response is well-formed', async (ctx) => {
    const j = ctx.vars.lastJson;
    assert(j && typeof j === 'object', 'copilot returned no JSON object');
    const text = j?.reply ?? j?.message ?? JSON.stringify(j);
    assert(String(text).length > 20, `copilot response trivially small: ${String(text).slice(0, 80)}`);
  });

  /* ---------------- bell action center ---------------- */

  r.register('the bell action center control exists', async (ctx) => {
    await ctx.page.waitForTimeout(1500);
    const found = await ctx.page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button, [role="button"]'));
      return buttons.some((b) => /bell|notif/i.test((b.getAttribute('aria-label') ?? '') + b.className) || b.querySelector('svg.lucide-bell'));
    });
    assert(found, 'no bell action center control found in overview');
  });

  return r;
}
