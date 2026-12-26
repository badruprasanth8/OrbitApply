// Real browser execution engine — no cloud LLM key required.
// Drives a local Chromium via playwright-core, fills ATS application forms with
// semantic field mapping (label/name/placeholder heuristics + saved answers),
// attaches the exact tailored resume PDF bytes, types with human pacing, and
// detects email-verification gates honestly. Every run writes screenshot
// evidence to data/run-artifacts/<workflowId>/ so nothing is ever simulated.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORBIT_DATA_DIR
  ? path.resolve(process.env.ORBIT_DATA_DIR)
  : path.join(HERE, '..', '..', 'data');
const ARTIFACTS_DIR = path.join(DATA_DIR, 'run-artifacts');

// Per-ATS-domain launch mutex — never hit the same portal concurrently from one IP.
const domainLocks = new Map();
export async function withDomainLock(url, fn) {
  let host = 'unknown';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* keep unknown */ }
  const prev = domainLocks.get(host) ?? Promise.resolve();
  let release;
  const gate = new Promise((r) => { release = r; });
  domainLocks.set(host, prev.then(() => gate));
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p; } catch { /* next */ }
  }
  return null;
}

const humanDelay = () => 45 + Math.floor(Math.random() * 75); // 45-120ms per char

async function typeHuman(locator, text) {
  await locator.click({ timeout: 4000 }).catch(() => {});
  for (const ch of String(text)) {
    await locator.pressSequentially(ch, { delay: humanDelay() }).catch(() => {});
  }
}

function splitName(fullName) {
  const parts = String(fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', last: '' };
  if (parts.length === 1) return { first: parts[0], last: parts[0] };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

const FIELD_RULES = [
  { key: 'firstName', re: /first[ _-]?name|given[ _-]?name/i },
  { key: 'lastName', re: /last[ _-]?name|surname|family[ _-]?name/i },
  { key: 'fullName', re: /full[ _-]?name|^name$|your name|candidate name/i },
  { key: 'email', re: /e[ _-]?mail|email address/i },
  { key: 'phone', re: /phone|mobile|telephone|contact number/i },
  { key: 'location', re: /location|city|current city|where are you based|address/i },
  { key: 'linkedin', re: /linkedin/i },
  { key: 'portfolio', re: /portfolio|website|github/i },
  { key: 'currentCompany', re: /current company|employer|organization|organisation/i },
  { key: 'noticePeriod', re: /notice period|when can you (start|join)|earliest start|availability/i },
  { key: 'expectedCtc', re: /expected (ctc|salary|compensation)|salary expectation|desired salary/i },
  { key: 'currentCtc', re: /current (ctc|salary|compensation)/i },
  { key: 'yearsExperience', re: /years? of experience|experience \(years\)|total experience/i },
  { key: 'coverLetter', re: /cover ?letter|cover note|why (are you|do you want)|additional information|message to (hiring|recruiter)/i },
  { key: 'workAuth', re: /work authori[sz]ation|visa|eligible to work|right to work/i },
  { key: 'education', re: /college|university|education|degree|school/i },
];

function classifyField({ name, id, placeholder, label, type }) {
  const hay = [label, name, id, placeholder].filter(Boolean).join(' ');
  if (!hay.trim()) return null;
  for (const rule of FIELD_RULES) {
    if (rule.re.test(hay)) return rule.key;
  }
  if (type === 'email') return 'email';
  if (type === 'tel') return 'phone';
  return null;
}

function valueForField(key, profile, tailoredCoverNote) {
  const { first, last } = splitName(profile?.fullName);
  const exp0 = Array.isArray(profile?.experience) && profile.experience.length > 0 ? profile.experience[0] : null;
  const map = {
    firstName: first,
    lastName: last,
    fullName: profile?.fullName ?? '',
    email: profile?.email ?? '',
    phone: profile?.phone ?? '',
    location: profile?.location ?? '',
    linkedin: profile?.linkedInUrl ?? '',
    portfolio: profile?.portfolioUrl ?? profile?.githubUrl ?? '',
    currentCompany: exp0?.company ?? '',
    noticePeriod: profile?.noticePeriod ?? '',
    expectedCtc: profile?.expectedCtc ?? '',
    currentCtc: profile?.currentCtc ?? '',
    yearsExperience: profile?.yearsExperience ? String(profile.yearsExperience) : '',
    coverLetter: tailoredCoverNote ?? '',
    workAuth: profile?.workAuthorization ?? '',
    education: (() => {
      const raw = String(profile?.education ?? '');
      // "MBA (HR & Finance), Sri Krishna College of Technology, 2019 – 2021; ..." -> institution name
      const first = raw.split(';')[0] ?? '';
      const parts = first.split(',').map((s) => s.trim()).filter(Boolean);
      const institution = parts.find((s) => /college|university|institute|school/i.test(s));
      return institution ?? parts[1] ?? first.trim();
    })(),
  };
  return map[key] ?? '';
}

const OTP_GATE_RE = /verification code|verify your email|enter the (6[- ]?digit )?code|one[- ]time (pass)?code|confirm your email|we sent (you )?a code|check your (inbox|email)/i;
const SUCCESS_RE = /thank you for (applying|your application)|application (has been )?(submitted|received)|we('ll| will) be in touch|application complete|successfully (submitted|applied)/i;
// Anti-bot walls are a hard stop for automation — never bypassed, always surfaced
// to the human. This is a deliberate product boundary, not a limitation.
const CAPTCHA_RE = /click the object that breaks|select all (squares|images)|i'?m not a robot|verify you are human|are you a human|hcaptcha|recaptcha|arkose|funCaptcha|cloudflare (security|ray)|press and hold/i;

async function pageText(page) {
  try {
    return await page.evaluate(() => document.body?.innerText?.slice(0, 8000) ?? '');
  } catch {
    return '';
  }
}

/**
 * Execute a real application in a local browser.
 * Returns a result shape compatible with runStagehandStep consumers plus
 * honest execution evidence. Never throws — automation failures return
 * { mode: 'playwright-local-error', error } so callers can fall back.
 */
export async function executeLocalApplication({
  workflowId,
  job,
  profile,
  tailoredCoverNote,
  tailoredResumePdfPath,
  emailOtpGuard = true,
  otpCode = null,
  headless = true,
  timeoutMs = 150000,
  holdSubmit = false,
}) {
  const out = {
    mode: 'playwright-local',
    actions: [],
    needsEmailVerification: false,
    otpChallenge: null,
    needsHumanInput: false,
    submitted: false,
    fill: {},
    evidence: {},
    error: null,
  };
  const exe = chromePath();
  if (!exe) {
    out.mode = 'playwright-local-error';
    out.error = 'no-chrome-binary-found';
    return out;
  }
  const runDir = path.join(ARTIFACTS_DIR, workflowId ?? 'adhoc');
  fs.mkdirSync(runDir, { recursive: true });

  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch (err) {
    out.mode = 'playwright-local-error';
    out.error = 'playwright-core-unavailable: ' + String(err?.message ?? err);
    return out;
  }

  return withDomainLock(job?.url ?? 'about:blank', async () => {
    let browser = null;
    const startedAt = Date.now();
    try {
      // Persistent per-portal browser identity — the single biggest CAPTCHA
      // reducer. Cookies, localStorage, and any portal login the user completes
      // in a headed session survive across runs, so repeat applications arrive
      // as a returning trusted visitor instead of a fresh anonymous bot-shaped
      // browser every time.
      let host = 'default';
      try { host = new URL(job?.url ?? '').hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '_'); } catch { /* keep default */ }
      const profileDir = path.join(DATA_DIR, 'browser-profiles', host);
      fs.mkdirSync(profileDir, { recursive: true });
      const context = await chromium.launchPersistentContext(profileDir, {
        executablePath: exe,
        headless,
        viewport: { width: 1280, height: 900 },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        locale: 'en-US',
        args: ['--disable-blink-features=AutomationControlled', '--no-first-run', '--disable-extensions'],
      });
      browser = context; // unified close path — persistent context owns the browser process
      out.actions.push(`persistent-profile(${host})`);
      const page = context.pages()[0] ?? await context.newPage();
      page.setDefaultTimeout(15000);

      await page.goto(job?.url ?? 'about:blank', { waitUntil: 'domcontentloaded', timeout: 45000 });
      out.actions.push('goto(real)');
      await page.waitForTimeout(1500 + Math.random() * 1200);

      // Cookie/consent dismiss — best effort, never fatal.
      for (const label of [/accept all/i, /accept cookies/i, /^accept$/i, /agree/i]) {
        try {
          const btn = page.getByRole('button', { name: label }).first();
          if (await btn.count() > 0 && await btn.isVisible().catch(() => false)) {
            await btn.click({ timeout: 2500 });
            out.actions.push('consent_dismissed');
            break;
          }
        } catch { /* non-fatal */ }
      }

      // Reveal application form (Lever/Greenhouse often need an Apply click).
      for (const label of [/apply for this job/i, /^apply$/i, /apply now/i, /apply for this position/i]) {
        try {
          const btn = page.getByRole('button', { name: label }).first()
            .or(page.getByRole('link', { name: label }).first());
          if (await btn.count() > 0 && await btn.isVisible().catch(() => false)) {
            await btn.click({ timeout: 4000 });
            out.actions.push('apply_form_revealed');
            await page.waitForTimeout(1200);
            break;
          }
        } catch { /* non-fatal */ }
      }

      // ---- pick the frame that actually hosts the form (Lever embeds an iframe) ----
      let scope = page;
      let bestCount = await page.locator('input:visible, textarea:visible').count().catch(() => 0);
      for (const frame of page.frames()) {
        if (frame === page.mainFrame()) continue;
        const n = await frame.locator('input:visible, textarea:visible').count().catch(() => 0);
        if (n > bestCount) {
          bestCount = n;
          scope = frame;
        }
      }
      if (scope !== page) out.actions.push('form_frame(iframescope)');
      const allText = async () => {
        const parts = [];
        for (const frame of page.frames()) {
          try { parts.push(await frame.evaluate(() => document.body?.innerText?.slice(0, 8000) ?? '')); } catch { /* detached */ }
        }
        return parts.join('\n');
      };

      // ---- semantic field mapping + human-paced fill ----
      const inputs = await scope.locator('input:visible, textarea:visible').all();
      const filled = {};
      for (const input of inputs) {
        if (Date.now() - startedAt > timeoutMs) break;
        try {
          const type = (await input.getAttribute('type')) ?? 'text';
          if (['hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'password'].includes(type)) continue;
          const name = (await input.getAttribute('name')) ?? '';
          const id = (await input.getAttribute('id')) ?? '';
          const placeholder = (await input.getAttribute('placeholder')) ?? '';
          let label = '';
          if (id) {
            try {
              label = (await scope.locator(`label[for="${id}"]`).first().innerText({ timeout: 800 }).catch(() => '')) ?? '';
            } catch { /* no label */ }
          }
          if (!label) {
            try {
              label = (await input.evaluate((el) => el.closest('label')?.innerText ?? el.closest('.field, .form-field, [class*=field]')?.querySelector('label')?.innerText ?? '')) ?? '';
            } catch { /* no label */ }
          }
          const key = classifyField({ name, id, placeholder, label, type });
          if (!key) continue;
          const value = valueForField(key, profile, tailoredCoverNote);
          if (!value) continue;
          const existing = await input.inputValue().catch(() => '');
          if (existing && existing.trim().length > 0) continue; // never overwrite pre-filled truth
          await typeHuman(input, value);
          filled[key] = value.length > 40 ? value.slice(0, 40) + '…' : value;
          out.actions.push(`fill(${key})`);
        } catch { /* individual field failure is non-fatal */ }
      }
      out.fill = filled;

      // ---- resume upload: the exact tailored PDF bytes persisted at fill time ----
      try {
        const fileInputs = await scope.locator('input[type="file"]').all();
        for (const fi of fileInputs) {
          if (tailoredResumePdfPath && fs.existsSync(tailoredResumePdfPath)) {
            // Employers see the uploaded filename — never leak internal workflow ids.
            const safeName = String(profile?.fullName ?? 'resume').trim().replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') || 'resume';
            const presentable = path.join(runDir, `${safeName}_Resume.pdf`);
            try { fs.copyFileSync(tailoredResumePdfPath, presentable); } catch { /* fall back to original path */ }
            await fi.setInputFiles(fs.existsSync(presentable) ? presentable : tailoredResumePdfPath);
            out.actions.push('attach_resume_pdf(real-bytes)');
            break;
          }
        }
      } catch { /* non-fatal */ }

      // ---- select dropdowns: work authorization / notice / experience ----
      try {
        const selects = await scope.locator('select:visible').all();
        for (const sel of selects) {
          try {
            const name = (await sel.getAttribute('name')) ?? '';
            const id = (await sel.getAttribute('id')) ?? '';
            let label = '';
            if (id) label = (await scope.locator(`label[for="${id}"]`).first().innerText({ timeout: 600 }).catch(() => '')) ?? '';
            const key = classifyField({ name, id, placeholder: '', label, type: 'select' });
            const wanted = key ? valueForField(key, profile, tailoredCoverNote) : '';
            if (!wanted) continue;
            const options = await sel.locator('option').allInnerTexts();
            const match = options.find((o) => wanted.toLowerCase().includes(o.trim().toLowerCase()) && o.trim().length > 1)
              ?? options.find((o) => o.trim().toLowerCase().includes(wanted.toLowerCase().slice(0, 8)));
            if (match) {
              await sel.selectOption({ label: match.trim() });
              out.actions.push(`select(${key})`);
            }
          } catch { /* next select */ }
        }
      } catch { /* non-fatal */ }

      const shot1 = path.join(runDir, 'filled-form.png');
      await page.screenshot({ path: shot1, fullPage: false }).catch(() => {});
      out.evidence.filledForm = shot1;

      // ---- OTP gate BEFORE submit? (account-creation portals) ----
      let text = await allText();
      const preGate = OTP_GATE_RE.test(text);

      // ---- OTP entry when resuming with a user-supplied code ----
      if (otpCode) {
        try {
          const otpInputs = await scope.locator('input:visible').all();
          for (const input of otpInputs) {
            const hay = [(await input.getAttribute('name')) ?? '', (await input.getAttribute('id')) ?? '', (await input.getAttribute('placeholder')) ?? '', (await input.getAttribute('autocomplete')) ?? ''].join(' ');
            if (/otp|code|verification|one-time|token/i.test(hay)) {
              await typeHuman(input, otpCode);
              out.actions.push('fill(otp_code)');
              break;
            }
          }
        } catch { /* non-fatal */ }
      }

      // ---- submit for real ----
      let submitClicked = false;
      if (holdSubmit) {
        out.actions.push('submit(held-for-review)');
      } else
      for (const label of [/submit application/i, /^submit$/i, /^apply$/i, /send application/i, /submit resume/i]) {
        try {
          const btn = scope.getByRole('button', { name: label }).first();
          if (await btn.count() > 0 && await btn.isVisible().catch(() => false) && await btn.isEnabled().catch(() => false)) {
            await btn.click({ timeout: 5000 });
            submitClicked = true;
            out.actions.push('submit(clicked-real)');
            break;
          }
        } catch { /* try next label */ }
      }
      if (!submitClicked && !holdSubmit) {
        // input[type=submit] fallback
        try {
          const btn = scope.locator('input[type="submit"]:visible').first();
          if (await btn.count() > 0) {
            await btn.click({ timeout: 5000 });
            submitClicked = true;
            out.actions.push('submit(input-submit-real)');
          }
        } catch { /* non-fatal */ }
      }

      await page.waitForTimeout(3500);
      text = await allText();
      const shot2 = path.join(runDir, 'after-submit.png');
      await page.screenshot({ path: shot2, fullPage: false }).catch(() => {});
      out.evidence.afterSubmit = shot2;

      const postGate = OTP_GATE_RE.test(text);
      const success = SUCCESS_RE.test(text);
      out.extraction = text.slice(0, 400);

      if (success) {
        out.submitted = true;
        out.actions.push('confirmed(success-text)');
      } else if (CAPTCHA_RE.test(text)) {
        // Deliberate boundary: we never solve or bypass CAPTCHAs. In headed mode
        // the browser belongs to the user — hold it open so they can solve the
        // one visual puzzle, then detect the success confirmation they reach.
        out.captchaDetected = true;
        if (!headless) {
          out.actions.push('captcha-waiting-for-human(headed)');
          const deadline = Date.now() + 180000;
          while (Date.now() < deadline) {
            await page.waitForTimeout(4000);
            let now = '';
            try { now = await allText(); } catch { break; }
            if (SUCCESS_RE.test(now)) {
              out.submitted = true;
              out.actions.push('confirmed(success-after-human-captcha)');
              const shot3 = path.join(runDir, 'success.png');
              await page.screenshot({ path: shot3 }).catch(() => {});
              out.evidence.success = shot3;
              break;
            }
          }
          if (!out.submitted) {
            out.needsHumanInput = true;
            out.actions.push('pause(captcha-human-timeout)');
          }
        } else {
          out.needsHumanInput = true;
          out.actions.push('pause(captcha-human-required)');
        }
      } else if ((preGate || postGate) && emailOtpGuard) {
        out.needsEmailVerification = true;
        out.otpChallenge = {
          provider: job?.source ?? 'Direct ATS',
          targetEmail: profile?.email ?? 'connected-inbox',
          hint: 'Verification code required before final submission',
        };
        out.actions.push('pause(real-otp-gate-detected)');
      } else if (!submitClicked) {
        out.actions.push('submit-control-not-found');
        out.needsHumanInput = true;
      }

      out.evidence.durationMs = Date.now() - startedAt;
      return out;
    } catch (err) {
      out.mode = 'playwright-local-error';
      out.error = String(err?.message ?? err).slice(0, 300);
      out.evidence.durationMs = Date.now() - startedAt;
      return out;
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  });
}
