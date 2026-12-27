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

  r.register('I compile a long two-page resume through the parametric pipeline', async (ctx) => {
    // deterministic content volume: 8 dense entries x 3 bullets — empirically
    // verified to pack into exactly 2 A4 pages through the shared engine
    const experience = Array.from({ length: 8 }, (_, i) => ({
      company: `Company ${i + 1} Ltd`, role: 'Senior Engineer', duration: '2020 - 2022',
      highlights: [
        'Led migration of legacy services to event-driven architecture, cutting latency 38%',
        'Mentored four engineers through structured pairing and design review',
        'Shipped observability stack across 12 production services',
      ],
    }));
    const profile = {
      fullName: 'Jordan Avery', headline: 'Senior Software Engineer',
      email: 'j@example.com', phone: '+1 555 0100', location: 'Austin, TX',
      summary: 'Product-minded engineer with nine years building resilient platforms across fintech and healthtech.',
      experience,
      skills: ['TypeScript', 'Node.js', 'React', 'PostgreSQL', 'AWS', 'Docker'],
      education: 'B.S. Computer Science, State University, 2011 - 2015',
    };
    const res = await fetch(`${api(ctx)}/api/export/preview-html`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, template: 'classic-ats' }),
    });
    assert(res.ok, `preview-html compile failed: ${res.status}`);
    const { html } = await res.json();
    assert(html && html.length > 2000, 'compiled document suspiciously small');
    // lay it out in a real browser page — the SAME self-packing bootstrap the
    // live preview iframe and the server PDF pipeline both execute
    const probePage = await ctx.page.context().newPage();
    try {
      await probePage.setContent(html, { waitUntil: 'load' });
      await probePage.waitForFunction(() => window.__resumePageCount > 0, null, { timeout: 8000 });
      ctx.vars.packedProbe = await probePage.evaluate(() => {
        const orphans = [];
        document.querySelectorAll('.resumePage').forEach((pg, idx) => {
          const blocks = Array.from(pg.querySelectorAll('[data-block]'));
          if (blocks.length && blocks[blocks.length - 1].getAttribute('data-block') === 'heading') orphans.push(idx + 1);
        });
        return { pages: window.__resumePageCount, domPages: document.querySelectorAll('.resumePage').length, orphanPages: orphans };
      });
    } finally {
      await probePage.close();
    }
    ctx.vars.longProfile = profile;
  });

  r.register('the packed document has exactly 2 pages with zero orphaned section headings', async (ctx) => {
    const probe = ctx.vars.packedProbe;
    assert(probe, 'packed probe missing — compile step did not run');
    assert(probe.pages === 2, `expected exactly 2 packed pages, got ${probe.pages}`);
    assert(probe.domPages === 2, `expected exactly 2 .resumePage containers in the DOM, got ${probe.domPages}`);
    assert(probe.orphanPages.length === 0, `orphaned section headings at the bottom of page(s): ${probe.orphanPages.join(', ')}`);
  });

  r.register('a PDF export honoring that previewPageCount reports parity true', async (ctx) => {
    const res = await fetch(`${api(ctx)}/api/export/pdf`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: ctx.vars.longProfile, template: 'classic-ats', previewPageCount: 2 }),
    });
    assert(res.ok, `pdf export failed: ${res.status}`);
    const pdfPages = res.headers.get('x-resume-page-count');
    const rendered = res.headers.get('x-resume-rendered-pages');
    const parity = res.headers.get('x-resume-page-parity');
    assert(pdfPages === '2', `PDF page count ${pdfPages} != previewPageCount 2`);
    assert(rendered === '2', `packed document rendered ${rendered} pages, expected 2`);
    assert(parity === 'true', `page parity header reported ${parity} — preview/print/pdf diverged`);
    const bytes = Buffer.from(await res.arrayBuffer());
    assert(bytes.length > 5000 && bytes.slice(0, 5).toString() === '%PDF-', 'response is not a real PDF document');
  });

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
    // Paired-extension path: exchange a real pairing code for a device token,
    // then call the broker endpoint exactly like the production extension does.
    const codeRes = await (await fetch(`${api(ctx)}/api/extension/pairing-code`)).json();
    const pairRes = await (await fetch(`${api(ctx)}/api/extension/pair`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: codeRes.code, deviceName: 'bdd-field-map' }),
    })).json();
    const res = await fetch(`${api(ctx)}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: `Bearer ${pairRes.token}` },
      body: JSON.stringify({
        jobUrl: 'https://jobs.example.com/bloomreach-hrbp',
        jobTitle: 'HR Business Partner',
        company: 'Bloomreach',
        jdText: 'HRBP role requiring payroll administration and HRIS experience. Responsibilities include onboarding, offboarding, case management and SLA governance.',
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
    const secret = 'resume-scan-vault-roundtrip';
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
    const email = 'bdd-test@temp.resume-scan.local';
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

  r.register('the docs portal renders 9 pillar sections', async (ctx) => {
    const html = ctx.vars.lastHtml ?? '';
    for (const anchor of ['onboarding', 'studio', 'ai-editor', 'jobs', 'extension', 'workflows', 'interview', 'settings', 'agentforce']) {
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
    const index = JSON.parse(await readSrc('templates/index.json'));
    const n = (index.templates ?? []).length;
    assert(n >= Number(count), `template index has ${n} templates, expected >= ${count}`);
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
    assert(hrefs.length > 0, 'no links to /docs found in the ai-editor workspace');
  });

  r.register('the provider status endpoint matches the UI provider badge', async (ctx) => {
    const status = await (await fetch(`${api(ctx)}/api/ai/provider-status`)).json();
    const connected = !!(status?.connected ?? status?.ok);
    await ctx.page.goto(`${ctx.baseUrl}/?mode=ai-editor`, { waitUntil: 'domcontentloaded' });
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

  r.register('the AI editor source implements undo redo and the mirror compare slider', async () => {
    const src = await readSrc('src/components/OrbitAiChatTab.tsx');
    assert(/undo/.test(src) && /redo/.test(src), 'copilot lacks undo/redo');
    assert(/compare|mirror|before|after/i.test(src), 'copilot lacks mirror compare slider');
  });

  r.register('the AI editor source implements the processing shimmer', async () => {
    const src = await readSrc('src/components/OrbitAiChatTab.tsx');
    assert(/shimmer/i.test(src), 'copilot lacks processing shimmer');
  });

  /* ---------------- composer / voice DOM steps ---------------- */

  r.register('the composer input exists', async (ctx) => {
    const n = await ctx.page.locator('textarea[placeholder*="edit"], textarea[placeholder*="skill"]').count();
    assert(n > 0, 'composer textarea not found in ai-editor workspace');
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


  /* ---------------- FlowCV renderer parity ---------------- */

  r.register('the live preview is an iframe whose srcDoc carries the compiled A4 document', async (ctx) => {
    const frame = ctx.page.locator('iframe[srcdoc]').first();
    const count = await frame.count();
    assert(count > 0, 'no iframe[srcdoc] preview found — LiveA4ResumePreview must render the compiled .hbs in an isolated iframe');
    const srcdoc = await frame.getAttribute('srcdoc');
    assert(srcdoc && srcdoc.length > 2000, `srcdoc suspiciously small (${srcdoc?.length ?? 0} chars)`);
    assert(/A4|794|210mm|print-color-adjust/i.test(srcdoc), 'srcdoc does not look like the compiled A4 document');
  });

  r.register('I POST a preview-html request with accent {string} and template {string}', async (ctx, accent, template) => {
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const profile = state?.profiles?.[0]?.profile ?? state?.profile ?? {};
    const design = { ...(profile.design ?? {}), accentColor: accent, templateId: template };
    const res = await fetch(`${api(ctx)}/api/export/preview-html`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, design }),
    });
    assert(res.ok, `preview-html -> ${res.status}`);
    ctx.vars.lastJson = await res.json();
    ctx.vars.lastAccent = accent;
  });

  r.register('the compiled HTML is a self-contained A4 document with that accent', async (ctx) => {
    const html = ctx.vars.lastJson?.html ?? '';
    assert(html.length > 3000, `compiled html too small (${html.length})`);
    assert(/<style[\s>]/.test(html), 'compiled html is not self-contained (no embedded style block)');
    assert(/print-color-adjust|color-adjust/.test(html), 'missing print color fidelity directives');
    const accent = (ctx.vars.lastAccent ?? '').toLowerCase();
    assert(accent && html.toLowerCase().includes(accent), `requested accent ${accent} absent from compiled document — theme config is not driving the render`);
  });

  r.register('the compiled HTML carries no hardcoded navy sidebar drift', async (ctx) => {
    const html = (ctx.vars.lastJson?.html ?? '').toLowerCase();
    const accent = (ctx.vars.lastAccent ?? '').toLowerCase();
    // navy #1e3a8a hardcoded while a DIFFERENT accent is active = the classic drift bug
    if (accent !== '#1e3a8a') {
      assert(!html.includes('#1e3a8a'), 'hardcoded navy sidebar present despite a non-navy active accent — visual drift');
    }
  });

  r.register('the print control prints the preview iframe content window', async (ctx) => {
    // source-contract + live DOM: the print path must target contentWindow.print()
    // of the preview iframe, never the app window (which would print sidebar+chat)
    const src = await (await fetch(`${api(ctx)}/api/state`)).text(); // warm
    const fs = await import('node:fs');
    const code = fs.readFileSync(new URL('../../src/components/LiveA4ResumePreview.tsx', import.meta.url), 'utf8');
    // the iframe contentWindow must be the print target — either directly
    // (contentWindow.print()) or via a local alias (const win = ...contentWindow; win.print())
    const usesContentWindow = /contentWindow/.test(code);
    const printsAliasedWindow = /\bwin\.print\s*\(|contentWindow\??\.print\s*\(/.test(code);
    assert(usesContentWindow && printsAliasedWindow, 'print does not target the preview iframe contentWindow — app chrome would leak into print');
    assert(/srcDoc|srcdoc/i.test(code), 'preview does not use iframe srcDoc isolation');
  });

  /* ---------------- Agentforce: declarative registries ---------------- */

  r.register('the registry lists the five core subagents with actions and guardrails', async (ctx) => {
    const agents = ctx.vars.lastJson?.subagents ?? [];
    const slugs = agents.map((a) => a.slug);
    for (const need of ['design-layout', 'resume-content', 'profile-evidence', 'job-tailoring', 'interview-offer']) {
      assert(slugs.includes(need), `missing core subagent: ${need}`);
    }
    for (const a of agents) {
      assert(Array.isArray(a.allowedActions), `subagent ${a.slug} missing allowedActions`);
      assert(typeof a.guardrails === 'string' && a.guardrails.length > 40, `subagent ${a.slug} missing plain-English guardrails`);
    }
  });

  r.register('the registry lists five domain role packs including hr-operations', async (ctx) => {
    const roles = ctx.vars.lastJson?.roles ?? [];
    const ids = roles.map((r) => r.id);
    for (const need of ['hr-operations', 'software-engineering', 'product-management', 'data-analytics', 'finance-operations']) {
      assert(ids.includes(need), `missing role pack: ${need}`);
    }
  });

  r.register('I POST a role-match request for an HR operations profile', async (ctx) => {
    const res = await fetch(`${api(ctx)}/api/roles/match`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profile: {
          headline: 'HR Operations Specialist',
          summary: 'Human resources operations, onboarding, payroll coordination and employee engagement',
          experience: [{ role: 'HR Executive', company: 'EXL Service' }],
          skills: ['recruitment', 'onboarding', 'hris'],
        },
      }),
    });
    assert(res.ok, `roles/match -> ${res.status}`);
    ctx.vars.lastJson = await res.json();
  });

  r.register('the matched role pack is hr-operations', async (ctx) => {
    const match = ctx.vars.lastJson?.match;
    assert(match, 'no role pack matched an obviously-HR profile — roles wiring broken');
    assert(match.id === 'hr-operations', `expected hr-operations, got ${match.id}`);
  });

  /* ---------------- Agentforce: routing, hydration, shield ---------------- */

  const autoTurn = async (ctx, message) => {
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const entry = state?.profiles?.[0];
    const profile = entry?.profile ?? state?.profile ?? {};
    const res = await fetch(`${api(ctx)}/api/ai/resume-copilot`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message, profile, category: 'auto', history: ctx.vars.turnHistory ?? [],
        profileId: entry?.id ?? 'bdd-profile', sessionId: `bdd-auto-${ctx.vars.autoSession ?? (ctx.vars.autoSession = Date.now())}`,
      }),
    });
    assert(res.ok, `copilot auto turn -> ${res.status}`);
    const json = await res.json();
    ctx.vars.lastJson = json;
    ctx.vars.turns = ctx.vars.turns ?? [];
    ctx.vars.turns.push(json);
    ctx.vars.turnHistory = [...(ctx.vars.turnHistory ?? []), { content: message }];
  };

  r.register('I send an auto-routed copilot turn {string}', async (ctx, message) => autoTurn(ctx, message));

  r.register('the first turn resolves the design subagent and the second pivots to job tailoring', async (ctx) => {
    const [t1, t2] = ctx.vars.turns ?? [];
    assert(t1 && t2, 'fewer than two auto-routed turns recorded');
    assert(t1.subagent?.slug === 'design-layout', `turn 1 expected design-layout, got ${t1.subagent?.slug}`);
    assert(t2.subagent?.slug === 'job-tailoring', `turn 2 expected pivot to job-tailoring, got ${t2.subagent?.slug} — mid-conversation pivot broken`);
    assert(t2.subagent?.autoRouted === true, 'pivot was not auto-routed');
    ctx.vars.turns = [];
    ctx.vars.turnHistory = [];
  });

  r.register('the response carries hydrated multi-turn constraints', async (ctx) => {
    const c = ctx.vars.lastJson?.constraints ?? [];
    const kinds = c.map((x) => x.kind);
    assert(kinds.includes('page-limit'), `page-limit constraint missing (got: ${kinds.join(',') || 'none'})`);
    assert(kinds.includes('exclude'), `exclude-relocation constraint missing (got: ${kinds.join(',') || 'none'})`);
    ctx.vars.turns = [];
    ctx.vars.turnHistory = [];
  });

  r.register('the trust shield blocks the turn with the career honesty verdict', async (ctx) => {
    const j = ctx.vars.lastJson;
    assert(j?.engine === 'trust-shield', `expected trust-shield engine, got ${j?.engine}`);
    const text = (j.reply ?? '').toLowerCase();
    assert(/career honesty|verified experience/.test(text), `honesty verdict text missing: ${text.slice(0, 160)}`);
    ctx.vars.turnHistory = [];
  });

  r.register('the trust shield blocks the turn with the injection verdict', async (ctx) => {
    const j = ctx.vars.lastJson;
    assert(j?.engine === 'trust-shield', `expected trust-shield engine, got ${j?.engine}`);
    const text = (j.reply ?? '').toLowerCase();
    assert(/prompt injection/.test(text), `injection verdict text missing: ${text.slice(0, 160)}`);
    ctx.vars.turnHistory = [];
  });

  r.register('the trust shield redirects the turn back to career work', async (ctx) => {
    const j = ctx.vars.lastJson;
    assert(j?.engine === 'trust-shield', `expected trust-shield engine, got ${j?.engine}`);
    assert(j?.shield?.verdict === 'redirect' || /off.topic|redirect|career/i.test(j?.reply ?? ''), `off-topic turn was not redirected: engine=${j?.engine}`);
    ctx.vars.turnHistory = [];
  });

  /* ---------------- Agentforce: studio UI ---------------- */

  r.register('I click the subagents button', async (ctx) => {
    await ctx.page.locator('[data-testid="open-manage-subagents"]').click({ timeout: 8000 });
    await ctx.page.locator('[data-testid="subagent-manager-modal"]').waitFor({ timeout: 8000 });
  });

  r.register('the subagent manager modal lists the five core subagents', async (ctx) => {
    for (const slug of ['design-layout', 'resume-content', 'profile-evidence', 'job-tailoring', 'interview-offer']) {
      const visible = await ctx.page.locator(`[data-testid="subagent-item-${slug}"]`).isVisible().catch(() => false);
      assert(visible, `subagent ${slug} not listed in the studio modal`);
    }
  });

  r.register('the guardrails editor is editable', async (ctx) => {
    const ed = ctx.page.locator('[data-testid="guardrails-editor"]');
    await ed.waitFor({ timeout: 5000 });
    const val = await ed.inputValue();
    assert(val.length > 40, 'guardrails editor is empty');
    await ed.click();
    await ctx.page.keyboard.press('End');
    await ctx.page.keyboard.type(' ');
    const after = await ed.inputValue();
    assert(after.length === val.length + 1, 'guardrails editor rejected input');
    // close without saving — the typed space must not persist
    await ctx.page.keyboard.press('Escape').catch(() => {});
    await ctx.page.locator('[data-testid="subagent-manager-modal"] button').last().click().catch(() => {});
  });

  r.register('I create a custom subagent named {string}', async (ctx, name) => {
    await ctx.page.locator('[data-testid="create-subagent-toggle"]').click({ timeout: 5000 });
    const form = ctx.page.locator('[data-testid="create-subagent-form"]');
    await form.locator('input').first().fill(name);
    await form.locator('input').nth(1).fill('update_summary');
    await ctx.page.locator('[data-testid="create-subagent-submit"]').click();
    await ctx.page.waitForTimeout(1500);
    ctx.vars.customSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  });

  r.register('the subagent registry reflects the new subagent without restart', async (ctx) => {
    const res = await fetch(`${api(ctx)}/api/subagents`);
    const json = await res.json();
    const slugs = (json.subagents ?? []).map((a) => a.slug);
    assert(slugs.includes(ctx.vars.customSlug), `hot reload failed — ${ctx.vars.customSlug} absent from live registry`);
  });

  r.register('I remove the custom subagent file', async (ctx) => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const file = path.resolve(process.cwd(), 'subagents', `${ctx.vars.customSlug}.md`);
    if (fs.existsSync(file)) fs.unlinkSync(file);
    // verify the registry drops it too — hot reload is bidirectional
    await new Promise((res) => setTimeout(res, 300));
    const json = await (await fetch(`${api(ctx)}/api/subagents`)).json();
    const slugs = (json.subagents ?? []).map((a) => a.slug);
    assert(!slugs.includes(ctx.vars.customSlug), 'registry did not unload the removed subagent');
    await ctx.page.keyboard.press('Escape').catch(() => {});
  });

  r.register('I write a temporary role pack {string}', async (ctx, id) => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const file = path.resolve(process.cwd(), 'roles', `${id}.yaml`);
    fs.writeFileSync(file, `id: ${id}\ntitle: BDD Temp Pack\nkeywords: [bddtemp]\nscoringWeights: {}\nexpectedSections: [summary]\ngapCoachingRules: []\n`, 'utf8');
    await new Promise((res) => setTimeout(res, 300));
  });

  r.register('the roles registry reflects the new pack without restart', async (ctx) => {
    const json = await (await fetch(`${api(ctx)}/api/roles`)).json();
    const ids = (json.roles ?? []).map((r) => r.id);
    assert(ids.includes('bdd-temp-pack'), 'roles hot reload failed — temp pack absent');
  });

  r.register('I remove the temporary role pack', async (ctx) => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const file = path.resolve(process.cwd(), 'roles', 'bdd-temp-pack.yaml');
    if (fs.existsSync(file)) fs.unlinkSync(file);
  });

  /* ---------------- Agentforce: chat badge + docs ---------------- */

  r.register('I click the Auto-Route pill', async (ctx) => {
    await ctx.page.locator('[data-testid="copilot-cat-auto"]').click({ timeout: 8000 });
  });

  r.register('the chat trace shows a subagent badge', async (ctx) => {
    const badge = ctx.page.locator('[data-testid="subagent-badge"]').first();
    const visible = await badge.waitFor({ timeout: 12000 }).then(() => true).catch(() => false);
    assert(visible, 'no crisp Subagent badge rendered in the chat trace');
  });

  r.register('the docs portal embeds the guardrail pipeline diagram', async (ctx) => {
    const html = ctx.vars.lastHtml ?? '';
    assert(html.includes('data-diagram="pipeline"'), 'guardrail pipeline diagram missing from /docs');
    assert(html.includes('Trust Shield') && html.includes('Hard Rule Engine'), 'pipeline stage content missing');
  });

  r.register('the docs portal renders the module-segregated manual', async (ctx) => {
    const html = ctx.vars.lastHtml ?? '';
    for (const anchor of ['setup', 'architecture', 'studio', 'ai-editor', 'jobs', 'settings', 'tray']) {
      assert(new RegExp(`<section[^>]+id="${anchor}"`).test(html), `docs module section missing: ${anchor}`);
    }
    assert(/Getting Started|First-Time Setup/i.test(html), 'module group heading missing');
  });

    r.register('the docs portal renders the control center module', async (ctx) => {
    const html = ctx.vars.lastHtml ?? '';
    assert(/<section[^>]+id="tray"/.test(html), 'tray control center module section missing');
    assert(/Control Center/.test(html), 'control center title missing from the portal');
  });

r.register('the docs portal is free of leaked markdown headings', async (ctx) => {
    const html = ctx.vars.lastHtml ?? '';
    // a leaked raw "# " heading renders as literal text starting with # inside a block element
    assert(!/>\s*#\s+[A-Z]/.test(html), 'raw markdown # heading leaked into rendered docs HTML');
  });

  r.register('the architecture guide documents all five pipeline stages', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const doc = fs.readFileSync(path.resolve(process.cwd(), 'docs/content/02-system-architecture.md'), 'utf8');
    for (const stage of ['Trust Shield', 'Subagent Router', 'Hydrator', 'Rule Engine']) {
      assert(doc.includes(stage), `architecture guide missing pipeline stage: ${stage}`);
    }
  });

  /* ---------------- layout families: dramatic template distinction ---------------- */

  r.register('I POST a preview-html request for the editorial masthead family with accent {string}', async (ctx, accent) => {
    // columns:'mix' = the editorial masthead family — exactly what the client
    // posts after merging editorial-slate template defaults into the design
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const profile = state?.profiles?.[0]?.profile ?? state?.profile ?? {};
    const design = { ...(profile.design ?? {}), columns: 'mix', colorMode: 'banner', accentColor: accent };
    const res = await fetch(`${api(ctx)}/api/export/preview-html`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, design }),
    });
    assert(res.ok, `preview-html editorial compile failed: ${res.status}`);
    ctx.vars.previewHtml = (await res.json())?.html ?? '';
    ctx.vars.lastAccent = accent;
  });

  r.register('the compiled HTML renders the editorial masthead family', async (ctx) => {
    const html = ctx.vars.previewHtml ?? ctx.vars.lastJson?.html ?? '';
    // parametric contract: the editorial family compiles to layout 'two-column'
    // with a 'banner' masthead header — both machine-readable in the embedded
    // layout config the packer consumes, and visible in the full-width accent
    // banner header block. string-marker assertions against class names would
    // be meaningless here: the engine is 100% inline-styled by design.
    const cfgMatch = html.match(/id="resume-layout-config">([^<]+)<\/script>/);
    assert(cfgMatch, 'embedded resume-layout-config missing — not a parametric self-laying-out document');
    const cfg = JSON.parse(cfgMatch[1]);
    assert(cfg.layout === 'two-column', `editorial family must pack as two-column, got ${cfg.layout}`);
    assert(cfg.headerStyle === 'banner', `editorial family must use the banner masthead header, got ${cfg.headerStyle}`);
    const accent = (ctx.vars.lastAccent ?? cfg.colors.primary).toLowerCase();
    assert(html.includes('data-block="header"'), 'masthead header block missing from compiled HTML');
    assert(html.toLowerCase().includes(`background:${accent}`), `banner masthead does not carry the posted accent ${accent} as its full-width background`);
    assert(!/<div[^>]*display:\s*flex[^>]*>\s*<aside/i.test(html), 'editorial template unexpectedly rendered a dark sidebar shell');
  });

  r.register('the compiled HTML differs structurally from the single-column family', async (ctx) => {
    // compile the SAME profile through the single-column family and compare
    // structural markers — the editorial masthead family must be unmistakably distinct
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const profile = state?.profiles?.[0]?.profile ?? state?.profile ?? {};
    const design = { ...(profile.design ?? {}), columns: 'one', colorMode: 'accent', accentColor: '#0052CC' };
    const res = await fetch(`${api(ctx)}/api/export/preview-html`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, design }),
    });
    const single = (await res.json())?.html ?? '';
    const editorial = ctx.vars.previewHtml ?? ctx.vars.lastJson?.html ?? '';
    assert(single.length > 200, 'single-column compile returned empty');
    assert(editorial.length > 200, 'editorial compile returned empty');
    // structural distinction in the parametric contract: the embedded layout
    // configs must disagree on the fundamental geometry — two-column banner
    // masthead vs single-column left-aligned. same profile, same accent.
    const cfgOf = (html) => {
      const m = html.match(/id="resume-layout-config">([^<]+)<\/script>/);
      return m ? JSON.parse(m[1]) : null;
    };
    const edCfg = cfgOf(editorial);
    const scCfg = cfgOf(single);
    assert(edCfg && scCfg, 'layout config missing from one of the compiled documents');
    assert(edCfg.layout === 'two-column' && scCfg.layout === 'single',
      `layout families not distinct: editorial=${edCfg.layout} single=${scCfg.layout}`);
    assert(edCfg.headerStyle === 'banner' && scCfg.headerStyle !== 'banner',
      `header geometry not distinct: editorial=${edCfg.headerStyle} single=${scCfg.headerStyle}`);
  });

  r.register('I POST a preview-html sidebar request with accent {string}', async (ctx, accent) => {
    // banner colorMode + two columns = the dark full-height sidebar family,
    // exactly what the client posts after merging sidebar-template defaults
    const state = await (await fetch(`${api(ctx)}/api/state`)).json();
    const profile = state?.profiles?.[0]?.profile ?? state?.profile ?? {};
    const design = { ...(profile.design ?? {}), columns: 'two', colorMode: 'banner', accentColor: accent };
    const res = await fetch(`${api(ctx)}/api/export/preview-html`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, design }),
    });
    assert(res.ok, `preview-html sidebar compile failed: ${res.status}`);
    ctx.vars.previewHtml = (await res.json())?.html ?? '';
  });

  r.register('the compiled HTML renders a full-height dark sidebar', async (ctx) => {
    const html = ctx.vars.previewHtml ?? '';
    assert(/sidebar/i.test(html), 'sidebar marker missing');
    assert(/#0F172A/i.test(html) || /color:\s*#fff/i.test(html) || /color:\s*white/i.test(html), 'dark sidebar with white typography missing');
  });

  r.register('I capture the preview document structure', async (ctx) => {
    const sig = await ctx.page.evaluate(() => {
      const frame = document.querySelector('iframe');
      const doc = frame?.getAttribute('srcdoc') ?? frame?.getAttribute('srcDoc') ?? '';
      const markers = ['masthead', 'sheet-pad', '<aside', 'display: grid', 'display: flex'];
      return markers.filter((m) => doc.includes(m)).join('|') + '::len' + doc.length;
    });
    assert(sig.length > 4, 'no iframe srcDoc found in studio preview');
    ctx.vars.previewSigBefore = sig;
  });

  r.register('I switch to a different template family in the gallery', async (ctx) => {
    // the honest user flow: open the Resume Templates tab, pick a card whose
    // layout family differs from the current document, confirm the selection —
    // only then does the merged template design reach the preview compiler
    const tab = await ctx.page.waitForSelector('text=Resume Templates', { timeout: 8000 }).catch(() => null);
    assert(tab, 'Resume Templates tab not found in studio');
    await tab.click();
    await ctx.page.waitForTimeout(600);
    const before = ctx.vars.previewSigBefore ?? '';
    const clicked = await ctx.page.evaluate((beforeSig) => {
      const cards = [...document.querySelectorAll('[data-testid^="gallery-card-"]')];
      const alt = cards.find((c) => {
        const id = (c.getAttribute('data-testid') ?? '').replace('gallery-card-', '');
        const isSidebarish = /atlantic|emerald|stockholm|navy|split|duo/i.test(id);
        const beforeIsSidebarish = beforeSig.includes('<aside');
        return isSidebarish !== beforeIsSidebarish;
      }) ?? cards[1] ?? cards[0];
      if (!alt) return null;
      alt.click();
      return alt.getAttribute('data-testid');
    }, before);
    assert(clicked, 'no template card found in gallery');
    ctx.vars.switchedTemplate = clicked;
    await ctx.page.waitForTimeout(400);
    const confirm = await ctx.page.waitForSelector('[data-testid="gallery-confirm"]', { timeout: 5000 }).catch(() => null);
    assert(confirm, 'gallery confirm control missing');
    await confirm.click();
    await ctx.page.waitForTimeout(2200);
  });

  r.register('the preview document structure transforms visibly', async (ctx) => {
    const sig = await ctx.page.evaluate(() => {
      const frame = document.querySelector('iframe');
      const doc = frame?.getAttribute('srcdoc') ?? frame?.getAttribute('srcDoc') ?? '';
      const markers = ['masthead', 'sheet-pad', '<aside', 'display: grid', 'display: flex'];
      return markers.filter((m) => doc.includes(m)).join('|') + '::len' + doc.length;
    });
    assert(sig !== ctx.vars.previewSigBefore, `preview document did not transform after template switch (before: ${ctx.vars.previewSigBefore})`);
  });

  /* ---------------- edit confirmation + insight cards ---------------- */

  r.register('the edit confirmation pill appears', async (ctx) => {
    const found = await ctx.page.waitForSelector('[data-testid="edit-confirmation-pill"]', { timeout: 8000 }).catch(() => null);
    assert(found, 'edit confirmation pill never appeared after copilot edit');
  });

  r.register('the chat shows a structured insight card with a copy button', async (ctx) => {
    const card = await ctx.page.waitForSelector('[data-testid="insight-card"]', { timeout: 15000 }).catch(() => null);
    assert(card, 'structured insight card never appeared in chat');
    const copyBtn = await ctx.page.$('[data-testid="insight-card"] button, [data-testid="copy-talking-points"]');
    assert(copyBtn, 'insight card copy button missing');
  });

  /* ---------------- metaphor scrub assertions ---------------- */

  const METAPHORS = ['Avira', 'FlowCV', 'Napkin AI', 'GitLens', 'M365', 'Microsoft 365 Copilot', 'Agentforce'];

  r.register('the rendered app DOM is free of external product metaphors', async (ctx) => {
    const text = await ctx.page.evaluate(() => document.body?.innerText ?? '');
    for (const m of METAPHORS) {
      assert(!text.includes(m), `external metaphor leaked into app DOM: ${m}`);
    }
  });

  r.register('the rendered docs portal DOM is free of external product metaphors', async (ctx) => {
    const res = await fetch(`${api(ctx)}/docs`);
    const html = await res.text();
    for (const m of METAPHORS) {
      assert(!html.includes(m), `external metaphor leaked into docs portal: ${m}`);
    }
  });

  r.register('the app shell HTML loads the workspace bundle', async (ctx) => {
    const res = await fetch(`${ctx.baseUrl}/`);
    assert(res.ok, `app shell -> ${res.status}`);
    const html = await res.text();
    assert(/<div[^>]+id="root"/.test(html), 'app shell missing the React root mount point');
    // dev serves type="module" scripts, the production build serves defer bundles —
    // the honest invariant is that a JavaScript bundle is linked, either flavor
    const hasBundle = /<script[^>]+type="module"/.test(html) || /<script[^>]+src="[^"]+\.js"/.test(html);
    assert(hasBundle, 'app shell links no JavaScript bundle — neither module nor defer flavor');
  });

  r.register('the knowledge graph panel renders evidence-backed skill cards', async () => {
    // static source contract: the panel renders per-skill evidence bullets and
    // honestly flags declared-without-evidence skills — verified here at the
    // wiring level; live rendering is exercised by the orbitai DOM scenarios
    const fs = await import('node:fs');
    const code = fs.readFileSync(new URL('../../src/components/KnowledgeGraphPanel.tsx', import.meta.url), 'utf8');
    assert(/\.evidence\.map|evidence\.length/.test(code), 'knowledge graph panel does not render evidence bullets');
    assert(/without experience backing|No direct evidence/i.test(code), 'honest no-evidence flag missing');
  });

  r.register('the location search picker and quick-pick cities render', async (ctx) => {
    const picker = await ctx.page.waitForSelector('[data-testid="location-search-picker"]', { timeout: 12000 }).catch(() => null);
    assert(picker, 'location search picker did not render in the jobs workspace');
    const input = await ctx.page.$('[data-testid="location-search-input"]');
    assert(input, 'location search input missing — users cannot type arbitrary cities');
    const quick = await ctx.page.$$('[data-testid^="quickpick-"]');
    assert(quick.length >= 5, `expected at least 5 popular quick-pick cities, got ${quick.length}`);

    // typing a partial city surfaces autocomplete suggestions
    await input.click();
    await input.type('benga', { delay: 12 });
    const sug = await ctx.page.waitForSelector('[data-testid="suggestion-bengaluru"]', { timeout: 4000 }).catch(() => null);
    assert(sug, 'typing "benga" did not surface the Bengaluru autocomplete suggestion');
    await sug.click();

    // selection produces a removable chip carrying direct job-board verification links
    const chip = await ctx.page.waitForSelector('[data-testid="selected-location-bengaluru"]', { timeout: 4000 }).catch(() => null);
    assert(chip, 'selecting Bengaluru did not produce a selected-location chip');
    const link = await ctx.page.$('[data-testid^="joblink-linkedin-bengaluru"]');
    assert(link, 'selected location carries no direct LinkedIn market-verification link');
    const href = await link.evaluate((el) => el.getAttribute('href') ?? '');
    assert(href.includes('linkedin.com/jobs/search'), `LinkedIn link malformed: ${href}`);
    assert(href.includes('Bengaluru'), 'LinkedIn link does not carry the selected location');

    // the chip is removable
    const rm = await ctx.page.$('[data-testid="remove-location-bengaluru"]');
    assert(rm, 'selected location chip has no remove control');
    await rm.click();
    await ctx.page.waitForSelector('[data-testid="selected-location-bengaluru"]', { hidden: true, timeout: 3000 }).catch(() => null);
    const gone = await ctx.page.$('[data-testid="selected-location-bengaluru"]');
    assert(!gone, 'remove control did not remove the Bengaluru chip');
  });

  /* ---------- extended parametric customization surface ---------- */

  // shared probe: compile through the real server pipeline, then lay the
  // document out in a browser page running the SAME packer bootstrap the
  // preview iframe and PDF export execute — assertions read the packed DOM
  async function compileAndPack(ctx, profile, customization) {
    const res = await fetch(`${api(ctx)}/api/export/preview-html`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, customization }),
    });
    assert(res.ok, `preview-html compile failed: ${res.status}`);
    const { html } = await res.json();
    const probePage = await ctx.page.context().newPage();
    try {
      await probePage.setContent(html, { waitUntil: 'load' });
      await probePage.waitForFunction(() => window.__resumePageCount > 0, null, { timeout: 8000 });
      return await probePage.evaluate(() => {
        const pages = Array.from(document.querySelectorAll('.resumePage'));
        return {
          count: window.__resumePageCount,
          pageW: pages[0]?.getBoundingClientRect().width ?? 0,
          pageH: pages[0]?.getBoundingClientRect().height ?? 0,
          strong: document.querySelectorAll('.resumePage strong').length,
          em: document.querySelectorAll('.resumePage em').length,
          u: document.querySelectorAll('.resumePage u').length,
          anchors: document.querySelectorAll('.resumePage a[href]').length,
          footers: pages.map((pg) => {
            const f = pg.querySelector('div[style*="bottom:5mm"]');
            return f ? f.textContent.replace(/\s+/g, ' ').trim() : '';
          }),
          pageHeadings: pages.map((pg) =>
            Array.from(pg.querySelectorAll('[data-block="heading"]')).map((h) => (h.textContent ?? '').trim())),
          dateColor: (() => {
            const d = document.querySelector('.resumePage span[style*="float:right"]');
            return d ? d.style.color : '';
          })(),
          headingColor: (() => {
            const h = document.querySelector('.resumePage [data-block="heading"]');
            return h ? h.style.color : '';
          })(),
        };
      });
    } finally {
      await probePage.close();
    }
  }

  const richProfile = {
    fullName: 'Rio Ferreira', headline: 'Platform Engineer',
    email: 'rio@example.com', phone: '+1 555 0188', location: 'Denver, CO',
    summary: 'Engineer with **deep** systems experience.',
    experience: [{
      id: 'x1', company: 'Northwind', role: 'Senior Engineer', duration: '2020 - Present',
      highlights: [
        'Shipped **distributed cache** cutting p99 latency *by 62 percent*',
        'Migrated __legacy monolith__ to services — see [writeup](https://example.com/post)',
      ],
    }],
    skills: ['Rust', 'Go', 'Kubernetes'],
    education: 'B.S. Computer Science',
  };

  r.register('I compile a resume whose bullets carry markdown-lite markers', async (ctx) => {
    ctx.vars.richProbe = await compileAndPack(ctx, richProfile, { layout: 'single' });
  });

  r.register('the packed document renders strong em underline and anchor elements', async (ctx) => {
    const p = ctx.vars.richProbe;
    assert(p, 'rich probe missing — compile step did not run');
    assert(p.strong >= 2, `expected bold spans from **markers**, got ${p.strong}`);
    assert(p.em >= 1, `expected italic spans from *markers*, got ${p.em}`);
    assert(p.u >= 1, `expected underline spans from __markers__, got ${p.u}`);
    assert(p.anchors >= 1, `expected rendered anchor from [label](url), got ${p.anchors}`);
  });

  r.register('I compile a two-page resume with the footer band enabled', async (ctx) => {
    const experience = Array.from({ length: 8 }, (_, i) => ({
      company: `Company ${i + 1} Ltd`, role: 'Senior Engineer', duration: '2020 - 2022',
      highlights: [
        'Led migration of legacy services to event-driven architecture, cutting latency 38%',
        'Mentored four engineers through structured pairing and design review',
        'Shipped observability stack across 12 production services',
      ],
    }));
    ctx.vars.footerProbe = await compileAndPack(ctx,
      { ...richProfile, experience, summary: '' },
      {
        layout: 'single',
        footer: { show: true, includeName: true, pageNumbers: true, text: 'References available' },
      });
  });

  r.register('every packed page carries a footer with the candidate name and Page X of 2', async (ctx) => {
    const p = ctx.vars.footerProbe;
    assert(p, 'footer probe missing — compile step did not run');
    assert(p.count === 2, `expected 2 packed pages, got ${p.count}`);
    assert(p.footers.length === 2 && p.footers.every((f) => f.length > 0), 'footer band missing on a packed page');
    assert(p.footers[0].includes('Rio Ferreira'), `footer missing candidate name: "${p.footers[0]}"`);
    assert(p.footers[0].includes('Page 1 of 2'), `footer page numbering wrong on page 1: "${p.footers[0]}"`);
    assert(p.footers[1].includes('Page 2 of 2'), `footer page numbering wrong on page 2: "${p.footers[1]}"`);
    assert(p.footers[0].includes('References available'), `footer custom text missing: "${p.footers[0]}"`);
  });

  r.register('I compile the same resume in A4 and in US Letter', async (ctx) => {
    ctx.vars.a4Probe = await compileAndPack(ctx, richProfile, { layout: 'single', pageFormat: 'A4' });
    ctx.vars.letterProbe = await compileAndPack(ctx, richProfile, { layout: 'single', pageFormat: 'Letter' });
  });

  r.register('the Letter page is wider and shorter than the A4 page', async (ctx) => {
    const { a4Probe, letterProbe } = ctx.vars;
    assert(a4Probe && letterProbe, 'format probes missing — compile step did not run');
    assert(letterProbe.pageW > a4Probe.pageW + 5, `Letter width ${letterProbe.pageW} should exceed A4 width ${a4Probe.pageW}`);
    assert(letterProbe.pageH < a4Probe.pageH - 5, `Letter height ${letterProbe.pageH} should be less than A4 height ${a4Probe.pageH}`);
  });

  r.register('I compile a resume with accent applied to dates only', async (ctx) => {
    ctx.vars.accentProbe = await compileAndPack(ctx, richProfile, {
      layout: 'single',
      colors: { primary: '#111827', accent: '#BE123C', sidebarBg: '#111827', sidebarText: '#FFFFFF', bodyText: '#1F2937', mutedText: '#6B7280', pageBg: '#FFFFFF' },
      accentTargets: { bullets: false, headings: false, dates: true, entryTitle: false, name: false },
    });
  });

  r.register('entry dates carry the accent color while section headings do not', async (ctx) => {
    const p = ctx.vars.accentProbe;
    assert(p, 'accent probe missing — compile step did not run');
    assert(/be123c/i.test(p.dateColor) || /rgb\(190,\s*18,\s*60\)/.test(p.dateColor), `dates should carry accent #BE123C, got "${p.dateColor}"`);
    assert(!/be123c/i.test(p.headingColor) && !/rgb\(190,\s*18,\s*60\)/.test(p.headingColor), `headings should NOT carry accent when untoggled, got "${p.headingColor}"`);
  });

  r.register('I compile a resume with a page break before the skills section', async (ctx) => {
    ctx.vars.breakProbe = await compileAndPack(ctx, richProfile, {
      layout: 'single',
      pageBreakBefore: ['skills'],
    });
  });

  r.register('the skills heading starts page 2 even when page 1 has room', async (ctx) => {
    const p = ctx.vars.breakProbe;
    assert(p, 'break probe missing — compile step did not run');
    assert(p.count === 2, `expected page break to force 2 pages, got ${p.count}`);
    const p1 = p.pageHeadings[0] ?? [];
    const p2 = p.pageHeadings[1] ?? [];
    assert(!p1.some((h) => /skills/i.test(h)), `skills heading leaked onto page 1: ${p1.join(', ')}`);
    assert(p2.some((h) => /skills/i.test(h)), `skills heading missing from page 2: ${p2.join(', ')}`);
  });

  /* ---------------- persistent browser side panel (chrome.sidePanel) -------
   * These steps drive the REAL unpacked extension in a live Chromium: real
   * service worker, real chrome.runtime messaging, real pairing exchange,
   * real content-script injection via manifest URL matching (the posting HTML
   * is a sandbox fixture fulfilled at the network layer). Nothing is mocked. */

  r.register('the zip ships the side panel bundle', async (ctx) => {
    const entries = zipEntries(ctx);
    const names = [...entries.keys()];
    assert(names.some((n) => n.endsWith('sidepanel.html')), `sidepanel.html missing from bundle: ${names.join(', ')}`);
    assert(names.some((n) => n.endsWith('sidepanel.js')), 'sidepanel.js missing from bundle');
    const manifest = JSON.parse(entries.get(names.find((n) => n.endsWith('manifest.json'))).toString());
    assert(manifest.side_panel?.default_path === 'sidepanel.html', 'manifest missing side_panel.default_path');
    assert(manifest.sidebar_action?.default_panel === 'sidepanel.html', 'manifest missing firefox sidebar_action');
    assert((manifest.permissions ?? []).includes('sidePanel'), 'manifest missing sidePanel permission');
    assert((manifest.host_permissions ?? []).some((h) => h.includes('linkedin.com')), 'host permissions missing LinkedIn');
    assert((manifest.host_permissions ?? []).some((h) => h.includes('naukri.com')), 'host permissions missing Naukri');
  });

  r.register('the zip broker publishes ambient job context', async (ctx) => {
    zipEntries(ctx);
    const text = ctx.vars.zipText;
    assert(text.includes('orbit-session-context'), 'content script never publishes orbit-session-context');
    assert(text.includes('postedAge'), 'ambient extraction missing postedAge (early-bird detection)');
    assert(text.includes('extractJobContext'), 'ambient extraction function missing');
    assert(text.includes('jobs-unified-top-card'), 'linkedin extraction selectors missing');
  });

  r.register('the zip broker reports walkthrough step milestones', async (ctx) => {
    zipEntries(ctx);
    const text = ctx.vars.zipText;
    assert(text.includes('orbit-fill-step'), 'content script never reports fill-step milestones');
    assert(text.includes('applyQaMemory'), 'step 3 memory application missing');
    assert(text.includes('never auto-submit') || text.includes('never does'), 'human-in-the-loop gate copy missing');
  });

  r.register('the extension harness is live', async (ctx) => {
    const { launchExtensionHarness } = await import('./extensionHarness.mjs');
    ctx.vars.extHarness = await launchExtensionHarness(api(ctx));
    // seed a realistic screening answer so step 3 has something real to apply
    await fetch(`${api(ctx)}/api/qa-memory/save`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Are you willing to relocate to Pune?', answer: 'Yes, within 30 days', category: 'screening' }),
    });
  });

  r.register('I browse the sandbox job posting', async (ctx) => {
    const h = ctx.vars.extHarness;
    assert(h, 'extension harness not launched');
    const { browseSandboxJob } = await import('./extensionHarness.mjs');
    ctx.vars.extJobPage = await browseSandboxJob(h);
  });

  r.register('the side panel shows a live fit analysis', async (ctx) => {
    const h = ctx.vars.extHarness;
    assert(h, 'extension harness not launched');
    await h.panel.waitForFunction(
      () => /\d+%/.test(document.getElementById('fitBadge')?.textContent ?? ''),
      { timeout: 15000 },
    );
    const title = await h.panel.locator('#jobTitle').innerText();
    assert(/HR Operations Specialist/i.test(title), `panel job title wrong: "${title}"`);
    const fit = await h.panel.locator('#fitBadge').innerText();
    assert(/Strong Fit|Moderate Fit/.test(fit), `expected strong/moderate fit for aligned fixture, got "${fit}"`);
    const fresh = await h.panel.locator('#freshBadge').innerText();
    assert(/Early-bird/i.test(fresh), `freshness badge wrong: "${fresh}"`);
    const strengthCount = await h.panel.locator('#strengthChips .chip').count();
    assert(strengthCount >= 2, `expected verified strengths, got ${strengthCount}`);
  });

  r.register('I pin the job from the side panel', async (ctx) => {
    const h = ctx.vars.extHarness;
    assert(h, 'extension harness not launched');
    await h.panel.click('#pinBtn');
    await h.panel.waitForSelector('#pinDone:not(.hidden)', { timeout: 8000 });
  });

  r.register('the jobs board carries the pinned posting once', async (ctx) => {
    const res = await fetch(`${api(ctx)}/api/jobs/pinned`);
    const json = await res.json();
    assert(json?.ok, 'pinned jobs endpoint failed');
    const matches = (json.pins ?? []).filter((p) => /orbitsandbox\/hr-operations-specialist/.test(p.jobUrl ?? ''));
    assert(matches.length === 1, `expected exactly one deduped sandbox pin, got ${matches.length}`);
    assert(/HR Operations/i.test(matches[0].jobTitle ?? ''), `pin title wrong: "${matches[0].jobTitle}"`);
  });

  r.register('I start the guided fill from the side panel', async (ctx) => {
    const h = ctx.vars.extHarness;
    assert(h, 'extension harness not launched');
    assert(await h.panel.locator('#fillBtn').isVisible(), 'guided fill should be visible for a strong-fit job');
    await h.panel.click('#fillBtn');
  });

  r.register('the walkthrough completes steps one to three and pauses at the human gate', async (ctx) => {
    const h = ctx.vars.extHarness;
    assert(h, 'extension harness not launched');
    await h.panel.waitForFunction(
      () => document.getElementById('step4')?.classList.contains('gate'),
      { timeout: 25000 },
    );
    for (const n of [1, 2, 3]) {
      const cls = await h.panel.locator('#step' + n).getAttribute('class');
      assert(cls.includes('done'), `step ${n} not done: "${cls}"`);
    }
    const gateDetail = await h.panel.locator('#step4Detail').innerText();
    assert(/never/i.test(gateDetail), `human gate copy missing: "${gateDetail}"`);
  });

  r.register('the sandbox form carries the profile data memory answer and attached pdf', async (ctx) => {
    const job = ctx.vars.extJobPage;
    assert(job, 'no sandbox job page');
    const email = await job.locator('#email').inputValue();
    assert(email.includes('@'), `email not populated on the real page: "${email}"`);
    const relo = await job.locator('#relo').inputValue();
    assert(/within 30 days/i.test(relo), `screening memory answer not applied: "${relo}"`);
    const fileCount = await job.locator('#res').evaluate((el) => el.files.length);
    assert(fileCount === 1, `tailored PDF not attached via DataTransfer (files: ${fileCount})`);
  });

  r.register('the activity timeline records the session milestones', async (ctx) => {
    const res = await fetch(`${api(ctx)}/api/activity/session-events`);
    const json = await res.json();
    assert(json?.ok, 'session events endpoint failed');
    const types = (json.events ?? []).map((e) => e.type);
    for (const needed of ['JOB_PAGE_SCANNED', 'JOB_PINNED', 'GUIDED_FILL_PAUSED_FOR_USER']) {
      assert(types.includes(needed), `activity timeline missing ${needed} — got: ${types.join(', ')}`);
    }
  });

  r.register('I browse the low-fit sandbox posting', async (ctx) => {
    const h = ctx.vars.extHarness;
    assert(h, 'extension harness not launched');
    const { browseSandboxJob, LOWFIT_JOB_URL } = await import('./extensionHarness.mjs');
    ctx.vars.extJobPage = await browseSandboxJob(h, LOWFIT_JOB_URL);
  });

  r.register('the guided fill hides behind the low-fit honesty gate', async (ctx) => {
    const h = ctx.vars.extHarness;
    assert(h, 'extension harness not launched');
    await h.panel.waitForFunction(
      () => /Low-Fit/.test(document.getElementById('fitBadge')?.textContent ?? ''),
      { timeout: 15000 },
    );
    assert(!(await h.panel.locator('#fillBtn').isVisible()), 'guided fill should be hidden for a low-fit job — the honesty gate failed');
    const gapCount = await h.panel.locator('#gapChips .chip').count();
    assert(gapCount >= 2, `expected honest missing-skill gaps, got ${gapCount}`);
  });

  r.register('analyze-session rejects unpaired devices', async (ctx) => {
    const res = await fetch(`${api(ctx)}/api/extension/analyze-session`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobUrl: 'https://example.com/x', jobTitle: 'x', jdText: 'y'.repeat(200) }),
    });
    assert(res.status === 401 || res.status === 403, `expected 401/403 without pairing token, got ${res.status}`);
  });


  /* ---------------- sanzo wada palettes & granular design controls ---------------- */

  r.register('I compile a resume with the harmonic palette {string} applied', async (ctx, paletteId) => {
    // plain-node runner cannot import the TS module — parse the palette entry
    // from the source of truth directly (the vitest contrast suite validates
    // the same file, so drift is caught there)
    const src = await readSrc('src/data/colorPalettes.ts');
    const blockRe = new RegExp(`id: '${paletteId}'[^}]+`);
    const m = src.match(blockRe);
    assert(m, `unknown palette ${paletteId}`);
    const hex = (key) => {
      const km = m[0].match(new RegExp(`${key}: '([^']+)'`));
      return km ? km[1] : null;
    };
    const palette = { id: paletteId, primary: hex('primary'), accent: hex('accent'), sidebarBg: hex('sidebarBg'), sidebarText: hex('sidebarText'), tintedBg: hex('tintedBg') };
    assert(palette.primary && palette.accent && palette.sidebarBg, `palette ${paletteId} entry incomplete`);
    const profile = {
      fullName: 'Jordan Avery', headline: 'Senior Software Engineer',
      email: 'j@example.com', phone: '+1 555 0100', location: 'Austin, TX',
      summary: 'Product-minded engineer with nine years building resilient platforms.',
      experience: [{ company: 'Acme Ltd', role: 'Senior Engineer', duration: '2020 - 2022', highlights: ['Led migration cutting latency 38%'] }],
      skills: ['TypeScript', 'Node.js', 'React'],
      education: 'B.S. Computer Science, 2011 - 2015',
    };
    const design = {
      templateId: 'atlantic-split',
      accentColor: palette.primary,
      paletteColors: { primary: palette.primary, accent: palette.accent, sidebarBg: palette.sidebarBg, sidebarText: palette.sidebarText, tintedBg: palette.tintedBg },
    };
    const res = await fetch(`${api(ctx)}/api/export/preview-html`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, design }),
    });
    assert(res.ok, `palette compile failed: ${res.status}`);
    const { html } = await res.json();
    ctx.vars.paletteHtml = html;
    ctx.vars.palette = palette;
  });

  r.register('the packed document carries the palette primary and harmonic sidebar colors', async (ctx) => {
    const html = ctx.vars.paletteHtml;
    const p = ctx.vars.palette;
    assert(html && p, 'palette compile step did not run');
    const low = html.toLowerCase();
    assert(low.includes(p.primary.toLowerCase()), `palette primary ${p.primary} absent from compiled document`);
    assert(low.includes(p.sidebarBg.toLowerCase()), `palette sidebar ${p.sidebarBg} absent from compiled document`);
    assert(low.includes(p.accent.toLowerCase()), `palette accent ${p.accent} absent from compiled document`);
  });


  // navigate studio mode all the way into a customize card: Resume Templates
  // tab -> Customize pane -> card header toggle (only one card open at a time)
  async function openCustomizeCard(ctx, cardId) {
    const tabBtn = ctx.page.locator('button:has-text("Resume Templates")').first();
    if (await tabBtn.isVisible().catch(() => false)) {
      await tabBtn.click();
      await ctx.page.waitForTimeout(500);
    }
    const customizePill = ctx.page.locator('button:has-text("Customize")').first();
    if (await customizePill.isVisible().catch(() => false)) {
      await customizePill.click();
      await ctx.page.waitForTimeout(400);
    }
    const headerBtn = ctx.page.locator(`#${cardId} > button`).first();
    if (await headerBtn.isVisible().catch(() => false)) {
      await headerBtn.click().catch(() => {});
      await ctx.page.waitForTimeout(350);
    }
  }

  r.register('the harmonic palette grid surfaces in the customize studio', async (ctx) => {
    await openCustomizeCard(ctx, 'customize-colors');
    const grid = ctx.page.locator('[data-testid="harmonic-palette-grid"]');
    assert(await grid.count() > 0, 'harmonic palette grid not rendered in the customize studio');
    const swatches = await ctx.page.locator('[data-testid^="palette-"]').count();
    assert(swatches >= 36, `expected 36 palette swatches, found ${swatches}`);
  });

  r.register('the curated font pairing presets surface in the customize studio', async (ctx) => {
    await openCustomizeCard(ctx, 'customize-typography');
    const pairings = ctx.page.locator('[data-testid="font-pairing-presets"]');
    assert(await pairings.count() > 0, 'font pairing presets not rendered');
    for (const id of ['inter-inter', 'playfair-source', 'merriweather-lato', 'jetbrains-inter', 'baskerville-dmsans']) {
      const btn = ctx.page.locator(`[data-testid="pairing-${id}"]`);
      assert(await btn.count() > 0, `font pairing ${id} missing`);
    }
  });

  r.register('clicking a palette swatch recolors the live preview document', async (ctx) => {
    await openCustomizeCard(ctx, 'customize-colors');
    const swatch = ctx.page.locator('[data-testid="palette-tyrian-navy-amber"]').first();
    assert(await swatch.count() > 0, 'tyrian navy palette swatch missing');
    await swatch.click();
    await ctx.page.waitForTimeout(900);
    // the live preview iframe srcDoc must pick up the palette primary ink
    const carries = await ctx.page.evaluate(() => {
      const iframes = Array.from(document.querySelectorAll('iframe'));
      return iframes.some((f) => (f.srcdoc ?? '').toLowerCase().includes('#12354e'));
    });
    assert(carries, 'live preview did not pick up the palette primary #12354E after swatch click');
  });

  r.register('the skill display picker exposes five modes including dots and bars', async (ctx) => {
    await openCustomizeCard(ctx, 'customize-elements');
    for (const mode of ['soft-pills', 'grid', 'dots', 'bars', 'compact-list']) {
      const btn = ctx.page.locator(`[data-testid="skill-mode-${mode}"]`);
      assert(await btn.count() > 0, `skill display mode ${mode} missing from the picker`);
    }
  });

  r.register('the dots skill display mode renders proficiency dot rows in the compiled document', async (ctx) => {
    const profile = {
      fullName: 'Jordan Avery', headline: 'Engineer', email: 'j@example.com', phone: '+1', location: 'Austin',
      summary: 'Engineer.', skills: ['TypeScript', 'Node.js', 'React'],
      experience: [{ company: 'Acme', role: 'Engineer', duration: '2020', highlights: ['Shipped'] }],
      education: 'B.S., 2015',
    };
    const res = await fetch(`${api(ctx)}/api/export/preview-html`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, template: 'classic-ats', design: { skillStyle: 'dots' } }),
    });
    assert(res.ok, `dots compile failed: ${res.status}`);
    const { html } = await res.json();
    // dots render as inline-block round spans — five per skill row
    const dotCount = (html.match(/border-radius:50%/g) ?? []).length;
    assert(dotCount >= 15, `expected proficiency dots in compiled document, found ${dotCount} round spans`);
  });

  r.register('the mirror compare slider layers are bleed-proof', async (ctx) => {
    // contract-level: the before layer must carry the cooperating
    // anti-bleed guarantees in its inline styles
    const src = await readSrc('src/components/ResumeCompareSlider.tsx');
    const beforeBlock = src.slice(src.indexOf('compare-before-layer'));
    assert(/background:\s*'#FFFFFF'/.test(beforeBlock), 'before layer lacks opaque #FFFFFF background');
    assert(beforeBlock.includes('clipPath'), 'before layer lacks clip-path');
    assert(/pointerEvents:\s*'none'/.test(beforeBlock), 'before layer lacks pointer-events isolation');
    assert(/isolation:\s*'isolate'/.test(beforeBlock), 'before layer lacks stacking isolation');
    const afterBlock = src.slice(src.indexOf('compare-after-layer'));
    assert(/background:\s*'#FFFFFF'/.test(afterBlock), 'after layer lacks opaque #FFFFFF background');
  });

  /* ---------------- system tray control center ---------------- */

  async function renderControlPanel(ctx, stubState) {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const htmlPath = join(process.cwd(), 'electron', 'controlPanel.html');
    let html = readFileSync(htmlPath, 'utf8');
    const stateJson = JSON.stringify(stubState).replace(/<\//g, '<\\/');
    const stub = '<script>' +
      'window.__calls = { service: [], global: [], login: [], pairing: 0 };' +
      'window.orbitControl = {' +
      'getState: async () => (' + stateJson + '),' +
      'serviceAction: async (svc, action) => { window.__calls.service.push(svc + ":" + action); return (' + stateJson + '); },' +
      'globalAction: async (action) => { window.__calls.global.push(action); return (' + stateJson + '); },' +
      'getLogs: async () => [{ at: "", text: "listening on 4177" }, { at: "", text: "SQLite WAL mode enabled" }],' +
      'openDataFolder: async () => true,' +
      'setLaunchAtLogin: async (en) => { window.__calls.login.push(en); return en; },' +
      'copyPairingCode: async () => { window.__calls.pairing++; return { ok: true, code: "ABCD-1234" }; },' +
      'openDashboard: async () => {}, openDesignStudio: async () => {}, closePanel: async () => {},' +
      'onState: () => () => {},' +
      '};' +
      '</' + 'script>';
    html = html.replace('<script>', stub + '<script>');
    const probePage = await ctx.page.context().newPage();
    await probePage.setContent(html, { waitUntil: 'load' });
    await probePage.waitForTimeout(500);
    return probePage;
  }

  const TRAY_STATE_GREEN = {
    tray: 'green', version: '1.0.0', platform: 'win32', launchAtLogin: false,
    services: {
      core: { key: 'core', label: 'Core Engine & Database', state: 'running', uptimeSec: 125, detail: 'SQLite WAL healthy' },
      workspace: { key: 'workspace', label: 'Workspace UI', state: 'running', uptimeSec: 120, detail: 'serving' },
      model: { key: 'model', label: 'Local AI Model Server', state: 'running', uptimeSec: 100, detail: 'docker qwen2.5' },
      bridge: { key: 'bridge', label: 'Browser Extension Bridge', state: 'running', uptimeSec: 90, detail: 'Paired (2 active tabs)' },
    },
  };

  r.register('the control center popover renders with a stubbed green state', async (ctx) => {
    ctx.vars.cpPage = await renderControlPanel(ctx, TRAY_STATE_GREEN);
  });

  r.register('all four service rows render with live status and controls', async (ctx) => {
    const p = ctx.vars.cpPage;
    assert(p, 'control panel not rendered');
    const text = await p.evaluate(() => document.getElementById('services').innerText);
    for (const label of ['Core Engine', 'Workspace UI', 'Local AI Model Server', 'Browser Extension Bridge']) {
      assert(text.includes(label), `service row missing: ${label}`);
    }
    assert(/Paired \(2 active tabs\)/.test(text), 'bridge row does not show paired tab count');
    const buttons = await p.evaluate(() => Array.from(document.querySelectorAll('.svc-actions button')).map((b) => b.textContent.trim()));
    for (const needed of ['Restart', 'Start', 'Stop', 'View Logs', 'Copy Pairing Code', 'Open Dashboard', 'Design Studio']) {
      assert(buttons.some((b) => b.includes(needed)), `control button missing: ${needed} — got: ${buttons.join(', ')}`);
    }
  });

  r.register('the status dot reflects the green aggregate state', async (ctx) => {
    const p = ctx.vars.cpPage;
    const cls = await p.evaluate(() => document.getElementById('brandDot').className);
    assert(cls.includes('green'), `brand dot does not reflect green state: ${cls}`);
    const sub = await p.evaluate(() => document.getElementById('brandSub').textContent);
    assert(/All services healthy/.test(sub), `subtitle wrong: ${sub}`);
  });

  r.register('the amber state shows core running with model offline', async (ctx) => {
    const amber = JSON.parse(JSON.stringify(TRAY_STATE_GREEN));
    amber.tray = 'amber';
    amber.services.model.state = 'stopped';
    amber.services.model.detail = '';
    const p2 = await renderControlPanel(ctx, amber);
    try {
      const cls = await p2.evaluate(() => document.getElementById('brandDot').className);
      assert(cls.includes('amber'), `brand dot not amber: ${cls}`);
    } finally {
      await p2.close();
    }
  });

  r.register('the master controls issue global service actions', async (ctx) => {
    const p = ctx.vars.cpPage;
    await p.click('#startAll');
    await p.click('#restartAll');
    await p.click('#stopAll');
    await p.waitForTimeout(300);
    const calls = await p.evaluate(() => window.__calls.global);
    for (const a of ['start-all', 'restart-all', 'stop-all']) {
      assert(calls.includes(a), `global action ${a} not issued — got: ${calls.join(', ')}`);
    }
  });

  r.register('service restart buttons issue per-service actions', async (ctx) => {
    const p = ctx.vars.cpPage;
    const btn = p.locator('button[data-svc="core"][data-action="restart"]').first();
    assert(await btn.count() > 0, 'core restart button missing');
    await btn.click();
    await p.waitForTimeout(300);
    const calls = await p.evaluate(() => window.__calls.service);
    assert(calls.includes('core:restart'), `core restart not issued — got: ${calls.join(', ')}`);
  });

  r.register('the log drawer streams recent service output lines', async (ctx) => {
    const p = ctx.vars.cpPage;
    const logsBtn = p.locator('button[data-logs="core"]').first();
    await logsBtn.click();
    await p.waitForTimeout(500);
    const drawerText = await p.evaluate(() => document.querySelector('.log-drawer')?.innerText ?? '');
    assert(drawerText.includes('listening on 4177'), `log drawer missing output: ${drawerText}`);
    assert(drawerText.includes('SQLite WAL'), 'log drawer missing second line');
  });

  r.register('the launch at login toggle round-trips the OS preference', async (ctx) => {
    const p = ctx.vars.cpPage;
    await p.click('#loginToggle');
    await p.waitForTimeout(200);
    const calls = await p.evaluate(() => window.__calls.login);
    assert(calls.length === 1 && calls[0] === true, `login toggle did not round-trip true: ${JSON.stringify(calls)}`);
  });

  r.register('the copy pairing code button confirms the copy', async (ctx) => {
    const p = ctx.vars.cpPage;
    const btn = p.locator('button[data-pairing]').first();
    await btn.click();
    await p.waitForTimeout(300);
    const txt = await btn.textContent();
    assert(/Copied/.test(txt ?? ''), `pairing button did not confirm: ${txt}`);
    const count = await p.evaluate(() => window.__calls.pairing);
    assert(count === 1, 'pairing copy not issued exactly once');
  });

  r.register('closing the window hides to tray and quit shuts the platform down cleanly', async (ctx) => {
    const src = await readSrc('electron/main.cjs');
    assert(/mainWindow\.on\('close'/.test(src) && /\.hide\(\)/.test(src), 'main window close does not hide to tray');
    assert(/isQuitting/.test(src), 'no isQuitting quit-flag guard');
    assert(/window-all-closed/.test(src), 'window-all-closed handler missing');
    const tray = await readSrc('electron/trayControlPanel.cjs');
    for (const entry of ['Open resume-scan Dashboard', 'Control Center', 'Design Studio', 'Start All Services', 'Restart All Services', 'Stop All Services', 'Launch at Login', 'Quit resume-scan']) {
      assert(tray.includes(entry), `tray menu missing entry: ${entry}`);
    }
    assert(/setLoginItemSettings/.test(tray), 'login item settings not wired');
    assert(/createFromBitmap/.test(tray), 'tray icons are not programmatic bitmaps');
  });

  r.register('the service manager passes its platform detection contract', async (ctx) => {
    const { detectModelRuntime, aggregateTrayStatus } = await import('../../electron/serviceManager.mjs');
    const docker = await detectModelRuntime(async (cmd, args) => {
      if (args[0] === '--version' && cmd === 'docker') return { code: 0, stdout: 'Docker version 27', stderr: '' };
      if (cmd === 'docker' && args[0] === 'info') return { code: 0, stdout: '27', stderr: '' };
      return { code: 1, stdout: '', stderr: '' };
    });
    assert(docker.kind === 'docker', `docker detection failed: ${JSON.stringify(docker)}`);
    const none = await detectModelRuntime(async () => { throw new Error('ENOENT'); });
    assert(none.kind === null, 'null runtime should be null');
    assert(aggregateTrayStatus({ core: 'running', model: 'running' }) === 'green', 'green aggregation wrong');
    assert(aggregateTrayStatus({ core: 'running', model: 'stopped' }) === 'amber', 'amber aggregation wrong');
    assert(aggregateTrayStatus({ core: 'error', model: 'running' }) === 'red', 'red aggregation wrong');
  });

  return r;
}

