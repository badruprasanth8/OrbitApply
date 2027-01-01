// Browser-extension bridge — authenticated pairing between the resume-scan
// dashboard and the copilot extension running in the user's own browser.
//
// Trust model: the backend runs on localhost with no other auth today, so the
// extension proves itself with a device token. Pairing is a one-time exchange:
// the dashboard displays a short-lived 6-character code, the user types it
// into the extension popup once, and the extension receives a long-lived
// random device token in return. Tokens are stored in data/extension-pairing.json
// (never committed — data/ is gitignored).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { emitEvent } from '../services/eventBus.mjs';
import { logActivityEvent } from '../services/activityEvents.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORBIT_DATA_DIR
  ? path.resolve(process.env.ORBIT_DATA_DIR)
  : path.join(HERE, '..', '..', 'data');
const PAIRING_FILE = path.join(DATA_DIR, 'extension-pairing.json');
const TAILORED_DIR = path.join(DATA_DIR, 'tailored');

// Origins the extension bridge will serve. Extension service-worker fetches
// carry `Origin: chrome-extension://<id>`; the local dashboard carries its
// localhost origin. Anything else is refused. Requests with no Origin header
// at all (same-machine CLI probes/tests) are allowed through token auth anyway.
// Managed/hosted deployments (cloud tenants behind a reverse proxy) serve the
// SPA from a real domain, so browser Origins are no longer loopback. Operators
// extend the allowlist with RESUMESCAN_ALLOWED_ORIGINS="app.example.com,…" —
// hostnames only, regex-escaped here so a misconfigured value can't widen the
// gate beyond exact host matches. Local-first default is unchanged.
const extraOriginHosts = (process.env.RESUMESCAN_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter((h) => /^[a-z0-9.-]+$/.test(h))
  .map((h) => h.replace(/[.]/g, '\\.'));
const originBasePattern = String.raw`^chrome-extension:\/\/[a-z]{32}$|^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$`;
const extraOriginPattern = extraOriginHosts.length
  ? String.raw`|^https?:\/\/(` + extraOriginHosts.join('|') + String.raw`)(:\d+)?$`
  : '';
export const ALLOWED_ORIGIN = new RegExp(originBasePattern + extraOriginPattern);

function loadPairing() {
  try {
    return JSON.parse(fs.readFileSync(PAIRING_FILE, 'utf8'));
  } catch {
    return { pairingCode: null, pairingExpiresAt: 0, devices: [] };
  }
}

function savePairing(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PAIRING_FILE, JSON.stringify(state, null, 2));
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no ambiguous 0/O/1/I/L
export function rotatePairingCode() {
  const state = loadPairing();
  const code = Array.from(crypto.randomBytes(6)).map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  state.pairingCode = code;
  state.pairingExpiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes
  savePairing(state);
  return { code, expiresAt: state.pairingExpiresAt };
}

export function currentPairingCode() {
  const state = loadPairing();
  if (!state.pairingCode || state.pairingExpiresAt < Date.now()) return rotatePairingCode();
  return { code: state.pairingCode, expiresAt: state.pairingExpiresAt };
}

function exchangeCode(code, deviceName) {
  const state = loadPairing();
  if (!state.pairingCode || state.pairingExpiresAt < Date.now()) {
    return { error: 'pairing code expired — generate a fresh one in Settings' };
  }
  if (String(code ?? '').trim().toUpperCase() !== state.pairingCode) {
    return { error: 'incorrect pairing code' };
  }
  const token = 'orbxt_' + crypto.randomBytes(24).toString('hex');
  state.devices = (state.devices ?? []).filter((d) => d.name !== deviceName);
  state.devices.push({ name: deviceName ?? 'chrome-extension', token, pairedAt: new Date().toISOString(), lastSeenAt: null });
  // pairing code is single-use — rotate it away immediately
  state.pairingCode = null;
  state.pairingExpiresAt = 0;
  savePairing(state);
  return { token };
}

function deviceForToken(token) {
  if (!token) return null;
  const state = loadPairing();
  return (state.devices ?? []).find((d) => d.token === token) ?? null;
}

function touchDevice(device) {
  const state = loadPairing();
  const d = (state.devices ?? []).find((x) => x.token === device.token);
  if (d) {
    d.lastSeenAt = new Date().toISOString();
    savePairing(state);
  }
}

export function listDevices() {
  const state = loadPairing();
  return (state.devices ?? []).map((d) => ({ name: d.name, pairedAt: d.pairedAt, lastSeenAt: d.lastSeenAt, tokenSuffix: d.token.slice(-6) }));
}

export function revokeDevice(tokenSuffix) {
  const state = loadPairing();
  const before = (state.devices ?? []).length;
  state.devices = (state.devices ?? []).filter((d) => !d.token.endsWith(tokenSuffix));
  savePairing(state);
  return before !== state.devices.length;
}

/**
 * Mount extension bridge routes on the express app.
 * getActiveProfile: () => profile object — injected by the server so the bridge
 * never reaches into state internals directly.
 */
export function mountExtensionBridge(app, { getActiveProfile, onConfirmSubmitted = null }) {
  // Strict origin gate on every extension-bridge route.
  app.use('/api/extension', (req, res, next) => {
    const origin = String(req.headers.origin ?? '');
    if (origin && !ALLOWED_ORIGIN.test(origin)) {
      return res.status(403).json({ ok: false, error: 'origin-not-allowed' });
    }
    next();
  });

  const authed = (req, res) => {
    const header = String(req.headers.authorization ?? '');
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    const device = deviceForToken(token);
    if (!device) {
      res.status(401).json({ ok: false, error: 'unpaired — enter the pairing code from Settings in the extension popup' });
      return null;
    }
    touchDevice(device);
    return device;
  };

  // Pairing exchange — no auth, the code IS the auth (single-use, 10-min expiry).
  // Brute-force protection is per-IP throttling, NOT lockout: burning the code
  // after failures would hand any untrusted caller a pairing DoS (spam five
  // wrong codes, destroy the user's code). 5 guesses/minute/ip leaves at most
  // ~50 tries inside the 10-minute window against the 31^6 space.
  const pairAttempts = new Map(); // ip -> { count, resetAt }
  const PAIR_ATTEMPT_LIMIT = 5;
  const PAIR_ATTEMPT_WINDOW_MS = 60_000;
  app.post('/api/extension/pair', (req, res) => {
    // strict per-IP throttle BEFORE the exchange. The 'failures-only' variant
    // was no protection at all: a correct guess still issued a token when the
    // bucket was full, so brute force was merely inconvenienced, never
    // stopped. The tradeoff is accepted honestly — behind the hosted proxy,
    // attack traffic can transiently starve a real pairing attempt for up to
    // a minute; the user retries. That cost is minute compared to unlimited
    // grinding of the 31^6 space (~50 guesses/window at 5/min).
    const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const now = Date.now();
    const bucket = pairAttempts.get(ip);
    const count = (!bucket || now >= bucket.resetAt) ? 1 : bucket.count + 1;
    pairAttempts.set(ip, { count, resetAt: (!bucket || now >= bucket.resetAt) ? now + PAIR_ATTEMPT_WINDOW_MS : bucket.resetAt });
    if (count > PAIR_ATTEMPT_LIMIT) {
      return res.status(429).json({ ok: false, error: 'too many pairing attempts — wait a minute and try again' });
    }
    const { code, deviceName } = req.body ?? {};
    const result = exchangeCode(code, deviceName);
    if (result.error) {
      return res.status(403).json({ ok: false, error: result.error });
    }
    emitEvent('EXTENSION_PAIRED', { device: deviceName ?? 'chrome-extension' });
    res.json({ ok: true, token: result.token });
  });

  // Dashboard-side: current pairing code (local dashboard is trusted already).
  app.get('/api/extension/pairing-code', (req, res) => {
    res.json({ ok: true, ...currentPairingCode() });
  });
  app.post('/api/extension/pairing-code/rotate', (req, res) => {
    res.json({ ok: true, ...rotatePairingCode() });
  });
  app.get('/api/extension/devices', (req, res) => {
    res.json({ ok: true, devices: listDevices() });
  });
  app.post('/api/extension/devices/revoke', (req, res) => {
    res.json({ ok: true, revoked: revokeDevice(String(req.body?.tokenSuffix ?? '')) });
  });

  // Extension-side: connection check + who am I filling as.
  app.get('/api/extension/status', (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    const profile = getActiveProfile();
    res.json({
      ok: true,
      device: device.name,
      activeProfileName: profile?.fullName ?? null,
      activeProfileEmail: profile?.email ?? null,
    });
  });

  // fullName decontamination: extraction historically merged headline words into
  // the name field ('Badru Prasanth  Principal Enterprise Architect  Cloud  AI')
  // and downstream consumers split on whitespace — so the legal family name on a
  // real application became the headline blob. a wrong legal name is worse than
  // an empty one. strip exact headline tokens (and pipe/dash-separated headline
  // fragments) when they trail the name; never invent, only subtract.
  const cleanFullName = (p) => {
    let name = String(p.fullName ?? '').replace(/\s+/g, ' ').trim();
    const headline = String(p.headline ?? '');
    if (!name || !headline) return name;
    const headTokens = headline.toLowerCase().split(/[|—–\/,·]+/).map((s) => s.trim()).filter(Boolean);
    for (const frag of headTokens) {
      const esc = frag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // remove the fragment wherever it appears as a trailing/inner phrase —
        // only when surrounded by word boundaries, so genuine name parts survive
      name = name.replace(new RegExp('\\s*\\b' + esc + '\\b\\s*', 'gi'), ' ').replace(/\s+/g, ' ').trim();
    }
    // second pass — trailing tokens that are ALL headline vocabulary. catches
    // fragment mismatch ('Cloud & AI' vs a name ending 'Cloud AI' with no
    // ampersand). never strips below two tokens: a one-word residue is more
    // likely a real mononym than contamination, and an empty name is the worst
    // outcome of all.
    const headWords = new Set(headline.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1));
    if (headWords.size > 0) {
      const tokens = name.split(' ');
      while (tokens.length > 2 && headWords.has(tokens[tokens.length - 1].toLowerCase().replace(/[^a-z0-9]/g, ''))) {
        tokens.pop();
      }
      name = tokens.join(' ');
    }
    return name;
  };

  // Extension-side: the fill payload — profile fields + saved answers, sanitized
  // to exactly what form filling needs. No internal ids, no workspace metadata.
  app.get('/api/extension/profile', (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    const p = getActiveProfile() ?? {};
    res.json({
      ok: true,
      profile: {
        fullName: cleanFullName(p),
        headline: p.headline ?? '',
        email: p.email ?? '',
        phone: p.phone ?? '',
        location: p.location ?? '',
        linkedInUrl: p.linkedInUrl ?? '',
        portfolioUrl: p.portfolioUrl ?? '',
        yearsExperience: p.yearsExperience ?? null,
        noticePeriod: p.noticePeriod ?? '',
        currentCtc: p.currentCtc ?? '',
        expectedCtc: p.expectedCtc ?? '',
        workAuthorization: p.workAuthorization ?? '',
        education: p.education ?? '',
        summary: p.summary ?? '',
        skills: Array.isArray(p.skills) ? p.skills : [],
        experience: (Array.isArray(p.experience) ? p.experience : []).map((e) => ({
          role: e.role ?? '',
          company: e.company ?? '',
          start: e.start ?? '',
          end: e.end ?? '',
        })),
      },
    });
  });

  // Extension-side: the tailored resume PDF as base64. The content script
  // rebuilds a real File object in-page (DataTransfer technique) and assigns it
  // to the portal's upload input — the exact same bytes the durable pipeline uses.
  app.get('/api/extension/resume', async (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    const profile = getActiveProfile();
    if (!profile) return res.status(404).json({ ok: false, error: 'no active profile' });
    try {
      const { persistTailoredResumePdf } = await import('../workflows/recovery.mjs');
      const artifact = persistTailoredResumePdf({ workflowId: 'copilot-active', profile, tailoredCoverNote: '' });
      const safeName = String(profile.fullName ?? 'resume').trim().replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') || 'resume';
      res.json({ ok: true, fileName: safeName + '_Resume.pdf', base64: artifact.pdfBase64, byteLength: artifact.byteLength });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err?.message ?? err).slice(0, 200) });
    }
  });

  // Extension-side: the broker endpoint — the heavy lifter. The content script
  // posts the job context it can see in the page (url, title, company, and the
  // job description text); the backend runs the full tailoring pipeline
  // (JD analysis against the knowledge graph → curated resume ordering →
  // evidence-bound cover note → tailored PDF bytes) and returns everything the
  // fill needs in one shot. Results are cached per job-url+profile so repeated
  // fills cost nothing. The extension stays a thin broker; all intelligence
  // lives here.
  const prepareCache = new Map(); // key -> { at, payload }
  const prepareHandler = async (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    const profile = getActiveProfile();
    if (!profile) return res.status(404).json({ ok: false, error: 'no active profile' });
    const { jobUrl = '', jobTitle = '', company = '', jdText = '' } = req.body ?? {};
    const cacheKey = `${profile.fullName}|${jobUrl}|${jdText.length}`;
    const hit = prepareCache.get(cacheKey);
    if (hit && Date.now() - hit.at < 30 * 60 * 1000) {
      return res.json({ ok: true, cached: true, ...hit.payload });
    }
    try {
      const { analyzeJdAgainstProfile, curateResumeFromGraph } = await import('../ai/jdCurator.mjs');
      const { persistTailoredResumePdf } = await import('../workflows/recovery.mjs');

      let tailoredCoverNote = '';
      let curatedProfile = profile;
      let matchedSkills = [];
      if (jdText.trim().length > 80 || jobUrl) {
        const jdAnalysis = await analyzeJdAgainstProfile({ jdText, jdUrl: jobUrl, profile });
        // Caller-supplied truth wins over extraction guesses — the extension reads
        // the actual posting title in-page, while URL-derived guesses can be garbage.
        if (jobTitle) {
          const cleanTitle = String(jobTitle).split(/[|—–-]/)[0].trim().slice(0, 90);
          // caller truth (the title rendered in the page) always beats extraction —
          // URL-slug fallbacks can degrade to hex ids on Lever-style urls
          if (cleanTitle.length > 4 && !/^\d+$/.test(cleanTitle)) jdAnalysis.title = cleanTitle;
        }
        if (company) {
          const cleanCompany = String(company).trim().slice(0, 60);
          // caller truth wins — the extension reads the real employer name in-page,
          // while extraction can truncate ("Acme" for "Acme Corp") or guess garbage
          if (cleanCompany.length > 1) jdAnalysis.company = cleanCompany;
        }
        const result = curateResumeFromGraph({ profile, jdAnalysis });
        curatedProfile = result.curatedProfile ?? profile;
        tailoredCoverNote = result.tailoredCoverNote ?? '';
        matchedSkills = (jdAnalysis?.matchedGraphSkills ?? []).map((m) => m.skill ?? m).slice(0, 12);
      }
      const artifact = persistTailoredResumePdf({
        workflowId: 'copilot-' + crypto.randomBytes(4).toString('hex'),
        profile: curatedProfile,
        tailoredCoverNote,
      });
      // Content-addressed dedupe: identical tailoring output shares one file.
      const pdfHash = crypto.createHash('sha256').update(Buffer.from(artifact.pdfBase64, 'base64')).digest('hex');
      try {
        fs.mkdirSync(TAILORED_DIR, { recursive: true });
        const hashPath = path.join(TAILORED_DIR, `${pdfHash}.pdf`);
        if (!fs.existsSync(hashPath)) fs.writeFileSync(hashPath, Buffer.from(artifact.pdfBase64, 'base64'));
      } catch { /* dedupe write is best-effort */ }
      const jobId = crypto.createHash('sha256').update(String(jobUrl || jobTitle || 'job')).digest('hex').slice(0, 16);
      const safeName = String(profile.fullName ?? 'resume').trim().replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') || 'resume';
      const payload = {
        jobId,
        pdfHash,
        fileName: safeName + '_Resume.pdf',
        pdfBase64: artifact.pdfBase64,
        byteLength: artifact.byteLength,
        coverNote: tailoredCoverNote,
        coverNoteChars: tailoredCoverNote.length,
        matchedSkills,
        tailored: Boolean(tailoredCoverNote),
        profile: {
          fullName: profile.fullName ?? '',
          headline: curatedProfile.headline ?? profile.headline ?? '',
          email: profile.email ?? '',
          phone: profile.phone ?? '',
          location: profile.location ?? '',
          linkedInUrl: profile.linkedInUrl ?? '',
          portfolioUrl: profile.portfolioUrl ?? '',
          yearsExperience: profile.yearsExperience ?? null,
          noticePeriod: profile.noticePeriod ?? '',
          currentCtc: profile.currentCtc ?? '',
          expectedCtc: profile.expectedCtc ?? '',
          workAuthorization: profile.workAuthorization ?? '',
          education: profile.education ?? '',
          summary: curatedProfile.summary ?? profile.summary ?? '',
          skills: Array.isArray(curatedProfile.skills) ? curatedProfile.skills : [],
          experience: (Array.isArray(profile.experience) ? profile.experience : []).map((e) => ({
            role: e.role ?? '', company: e.company ?? '', duration: e.duration ?? '',
          })),
        },
      };
      // Honesty floor: a cover note must never ship empty. If curation produced
      // nothing (thin JD, extraction gaps), synthesize a minimal evidence-bound
      // note from the profile's real experience rather than sending whitespace.
      if (!payload.coverNote || payload.coverNote.trim().length < 20) {
        const role = String(jobTitle || 'this role').split(/[|—–-]/)[0].trim().slice(0, 80) || 'this role';
        const org = String(company || '').trim().slice(0, 60);
        const exp = (Array.isArray(profile.experience) ? profile.experience : [])[0];
        const years = profile.yearsExperience ? `${profile.yearsExperience}+ years of` : '';
        const evidence = exp?.role && exp?.company ? `, most recently as ${exp.role} at ${exp.company}` : '';
        const identity = String(profile.headline ?? exp?.role ?? 'professional').split(/[|—–,]/)[0].trim().slice(0, 60) || 'professional';
        const topSkills = (Array.isArray(profile.skills) ? profile.skills : []).slice(0, 4).join(', ');
        // Evidence anchor: weave one real achievement fragment from the most
        // recent experience so every note is distinct and grounded — never
        // invented metrics, only the user's own verified bullet text.
        const firstBullet = (Array.isArray(exp?.highlights) ? exp.highlights : []).map((h) => String(h ?? '').trim()).find((h) => h.length > 25);
        const fragment = firstBullet
          ? firstBullet.replace(/^[•\-\*\s]+/, '').replace(/[.\s]+$/, '').slice(0, 180)
          : '';
        const evidenceSentence = fragment
          ? ` In my recent work, I ${fragment.charAt(0).toLowerCase()}${fragment.slice(1)}.`
          : '';
        payload.coverNote = `Dear ${org || 'Hiring'} Team,\n\nAs a ${identity} with ${years} verified experience${evidence}, I am applying for the ${role} position${org ? ` at ${org}` : ''}.${evidenceSentence} My background in ${topSkills || 'my core discipline'} matches the core of what this role requires, and I would welcome the chance to discuss how I can contribute to your team.\n\nWarm regards,\n${profile.fullName ?? ''}`.trim();
        payload.coverNoteChars = payload.coverNote.length;
        payload.tailored = true;
      }
      prepareCache.set(cacheKey, { at: Date.now(), payload });
      logActivityEvent('DRAFT_TAILORED_FOR_JOB', {
        jobTitle, company, url: jobUrl,
        detail: `Tailored resume + cover note prepared · ${matchedSkills.length} verified strengths prioritized`,
        throttleMs: 30 * 60 * 1000,
      });
      res.json({ ok: true, cached: false, ...payload });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err?.message ?? err).slice(0, 200) });
    }
  };
  app.post('/api/extension/prepare', prepareHandler);
  app.post('/api/extension/prepare-fill', prepareHandler); // spec alias — same broker pipeline

  // Extension-side: fill evidence comes back to the dashboard audit trail.
  app.post('/api/extension/fill-report', (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    const { url, fieldsFilled, timestamp, jobId, phase } = req.body ?? {};
    const dir = path.join(DATA_DIR, 'extension-fills');
    fs.mkdirSync(dir, { recursive: true });
    const entry = {
      device: device.name,
      url: String(url ?? '').slice(0, 500),
      jobId: jobId ?? null,
      fieldsFilled: Array.isArray(fieldsFilled) ? fieldsFilled.slice(0, 60) : [],
      timestamp: timestamp ?? new Date().toISOString(),
    };
    fs.appendFileSync(path.join(dir, 'fill-log.jsonl'), JSON.stringify(entry) + '\n');
    const count = entry.fieldsFilled.length;
    emitEvent(phase === 'started' ? 'FILL_STARTED' : 'FIELDS_POPULATED', {
      url: entry.url, jobId: entry.jobId, fieldsFilled: count, device: device.name,
    });
    if (count > 0) {
      emitEvent('AWAITING_USER_SUBMIT', { url: entry.url, jobId: entry.jobId });
      // the human-in-the-loop gate is the load-bearing promise of the whole
      // copilot — it is a durable audit event, not just a transient signal
      logActivityEvent('GUIDED_FILL_PAUSED_FOR_USER', {
        url: entry.url,
        detail: `${count} fields populated · paused for final human review — extension never auto-submits`,
        throttleMs: 10 * 60 * 1000,
      });
    }
    res.json({ ok: true });
  });

  // The honesty gate's other half: an application row is written ONLY when the
  // human explicitly confirms they clicked submit and saw the outcome. Never
  // before. This is the copilot-path equivalent of the executor's success-page
  // detection — user attestation instead of DOM detection.
  app.post('/api/extension/confirm-submitted', (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    const { jobUrl = '', jobTitle = '', company = '', coverNote = '', matchScore = null } = req.body ?? {};
    if (!jobUrl && !jobTitle) {
      return res.status(400).json({ ok: false, error: 'jobUrl or jobTitle required — refusing to record an application with no target' });
    }
    // Practice targets are never real applications. Sandbox portals and
    // example.com must not pollute the honest ledger even when confirmed.
    const urlStr = String(jobUrl);
    if (urlStr.includes('/api/test-ats') || /\bexample\.(com|org|net)\b/.test(urlStr) || urlStr.includes('127.0.0.1') || urlStr.includes('localhost')) {
      emitEvent('PRACTICE_FILL_CONFIRMED', { url: urlStr.slice(0, 200) });
      return res.json({ ok: true, practice: true, application: null });
    }
    const profile = getActiveProfile();
    const record = typeof onConfirmSubmitted === 'function'
      ? onConfirmSubmitted({ jobUrl, jobTitle, company, coverNote, matchScore, device: device.name, profile })
      : null;
    emitEvent('USER_CONFIRMED_SUBMITTED', { url: String(jobUrl).slice(0, 500), jobTitle, company, applicationId: record?.id ?? null });
    logActivityEvent('USER_CONFIRMED_SUBMITTED', {
      jobTitle, company, url: jobUrl,
      detail: 'Human confirmed submission on the portal — application recorded',
    });
    res.json({ ok: true, application: record ?? null });
  });

  // Save-to-memory: novel screening answers captured inline by the user are
  // stored in the QA memory bank with embedding normalization, so the next
  // fill auto-answers at >= 0.84 similarity.
  app.post('/api/extension/qa-memory/save', async (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    const { question = '', answer = '', category = null } = req.body ?? {};
    if (!question.trim() || !answer.trim()) {
      return res.status(400).json({ ok: false, error: 'question and answer both required' });
    }
    try {
      const { saveAnswer } = await import('../services/qaMemoryBank.mjs');
      const saved = await saveAnswer(String(question).slice(0, 500), String(answer).slice(0, 2000), { category });
      emitEvent('QA_MEMORY_SAVED', { question: String(question).slice(0, 120) });
      res.json({ ok: true, saved: Boolean(saved) });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err?.message ?? err).slice(0, 200) });
    }
  });

  // Guided fill step 3: the content script pulls the memory bank so saved
  // screening answers can be applied to matching questions on the page.
  app.get('/api/extension/qa-memory', async (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    try {
      const { listMemory } = await import('../services/qaMemoryBank.mjs');
      const entries = await listMemory();
      res.json({
        ok: true,
        entries: (entries ?? []).slice(0, 200).map((e) => ({ question: e.questionText ?? '', answer: e.answerText ?? '', category: e.category ?? null })),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err?.message ?? err).slice(0, 200) });
    }
  });

  // Live event feed for the popup — lightweight polling alternative for the
  // extension (which can't hold SSE across service-worker suspensions).
  app.get('/api/extension/events/recent', async (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    const { recentEventList } = await import('../services/eventBus.mjs');
    res.json({ ok: true, events: recentEventList() });
  });

  /* ------------------------------------------------------------------ */
  /* Ambient job-session analysis — the side panel's live brain.         */
  /* The content script streams whatever it can see on the posting; we   */
  /* score it against the active profile's verified evidence graph and   */
  /* return an honest, invention-free assessment plus next best actions. */
  /* ------------------------------------------------------------------ */

  // parse "Posted 18 mins ago" / "3 days ago" / "Reposted 2 weeks ago" into hours
  function parsePostedAgeHours(raw) {
    const t = String(raw ?? '').toLowerCase();
    if (!t) return null;
    const m = t.match(/(\d+)\s*\+?\s*(min|minute|hour|hr|day|week|month)/);
    if (!m) {
      if (/just now|today|new\b/.test(t)) return 1;
      return null;
    }
    const n = parseInt(m[1], 10);
    const unit = m[2];
    if (unit.startsWith('min')) return Math.max(1, Math.round(n / 60));
    if (unit.startsWith('hour') || unit === 'hr') return n;
    if (unit.startsWith('day')) return n * 24;
    if (unit.startsWith('week')) return n * 24 * 7;
    if (unit.startsWith('month')) return n * 24 * 30;
    return null;
  }

  app.post('/api/extension/analyze-session', async (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    const profile = getActiveProfile();
    if (!profile) return res.status(404).json({ ok: false, error: 'no active profile' });
    const { jobUrl = '', jobTitle = '', company = '', location = '', postedAge = '', jdText = '' } = req.body ?? {};
    try {
      let matchScore = null;
      let matchedSkills = [];
      let missingSkills = [];
      if (String(jdText).trim().length > 80) {
        const { analyzeJdAgainstProfile } = await import('../ai/jdCurator.mjs');
        const analysis = await analyzeJdAgainstProfile({
          jdText: String(jdText).slice(0, 8000),
          jdUrl: jobUrl,
          profile,
        });
        matchScore = analysis.matchScoreBefore ?? null;
        // strictly verified strengths — evidence-backed only, nothing invented
        matchedSkills = (analysis.matchedGraphSkills ?? [])
          .filter((m) => (m.evidence ?? []).length > 0 || (profile.skills ?? []).includes(m.skill))
          .map((m) => ({ skill: m.skill, evidenceCount: (m.evidence ?? []).length }))
          .slice(0, 8);
        missingSkills = (analysis.missingSkills ?? []).slice(0, 8);
      }

      // freshness / early-bird window — honest reading of the posting age
      const ageHours = parsePostedAgeHours(postedAge);
      const isRepost = /repost/i.test(String(postedAge));
      let freshness;
      if (isRepost) {
        freshness = { band: 'repost-warning', label: 'Repost warning — listing recycled', hours: ageHours };
      } else if (ageHours != null && ageHours <= 24) {
        freshness = { band: 'early-bird', label: 'Early-bird window — posted within 24h', hours: ageHours };
      } else if (ageHours != null && ageHours >= 24 * 30) {
        freshness = { band: 'ghost-warning', label: 'Ghost-job warning — over 30 days old', hours: ageHours };
      } else if (ageHours != null) {
        freshness = { band: 'active', label: `Posted ~${Math.round(ageHours / 24)}d ago`, hours: ageHours };
      } else {
        freshness = { band: 'unknown', label: 'Posting age not visible on this page', hours: null };
      }

      // one scale across surfaces (#451): the main product treats 55-74 as
      // moderate/apply-worthy (the fit-gate modal even coaches apply-anyway
      // there) — the extension calling a 62% 'Low-Fit Warning' contradicts
      // the product the user trusts. warning copy belongs below 55 only,
      // exactly where fitBand flips to 'low'.
      const strong = matchScore != null && matchScore >= 75;
      const lowFit = matchScore != null && matchScore < 55;
      const fitBand = matchScore == null ? 'unscored' : strong ? 'strong' : matchScore >= 55 ? 'moderate' : 'low';

      // next best actions — tailored to what this exact session can do
      const actions = [
        { id: 'pin', order: 1, label: 'Pin to Jobs Board', hint: 'Save this posting into your pipeline in one click' },
      ];
      if (!lowFit) {
        actions.push({ id: 'tailor', order: 2, label: 'Tailor Resume & Cover Note', hint: strong ? 'Strong fit — sharpen the summary for this exact JD' : 'Close the gap emphasis before applying' });
        actions.push({ id: 'guided-fill', order: 3, label: 'Start Guided Form Fill', hint: 'Step-by-step walkthrough — you always click submit' });
      } else {
        actions.push({ id: 'tailor', order: 2, label: 'Review Gaps Before Applying', hint: 'Low fit — consider whether tailoring can honestly close it' });
      }

      logActivityEvent('JOB_PAGE_SCANNED', {
        jobTitle, company, url: jobUrl,
        detail: matchScore != null ? `Match ${matchScore}% (${fitBand}) · ${freshness.label}` : freshness.label,
        throttleMs: 10 * 60 * 1000,
      });

      res.json({
        ok: true,
        matchScore,
        fitBand,
        fitLabel: matchScore == null ? 'Not enough job text to score' : strong ? `${matchScore}% Strong Fit` : lowFit ? `${matchScore}% Low-Fit Warning` : `${matchScore}% Moderate Fit`,
        freshness,
        matchedSkills,
        missingSkills,
        actions,
        profileName: profile.fullName ?? '',
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err?.message ?? err).slice(0, 200) });
    }
  });

  /* ------------------------------------------------------------------ */
  /* Pinterest-style pin — one click saves the posting into the durable  */
  /* jobs pipeline. Stored in its own JSON journal so pins survive       */
  /* scanner refreshes; exposed read-only at /api/jobs/pinned.           */
  /* ------------------------------------------------------------------ */
  const PIN_FILE = path.join(DATA_DIR, 'pinned-jobs.json');
  const loadPins = () => {
    try { return JSON.parse(fs.readFileSync(PIN_FILE, 'utf8')); } catch { return []; }
  };
  const savePins = (pins) => {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(PIN_FILE, JSON.stringify(pins, null, 2));
  };

  const pinHandler = (req, res) => {
    // token auth when the caller is the extension; the local dashboard is
    // trusted already (same machine, no auth) — both paths converge here.
    // foreign web pages are refused either way.
    const origin = String(req.headers.origin ?? '');
    if (origin && !ALLOWED_ORIGIN.test(origin)) {
      return res.status(403).json({ ok: false, error: 'origin-not-allowed' });
    }
    const header = String(req.headers.authorization ?? '');
    if (header.startsWith('Bearer ') && !deviceForToken(header.slice(7))) {
      return res.status(401).json({ ok: false, error: 'unpaired' });
    }
    const { jobUrl = '', jobTitle = '', company = '', location = '', source = '', postedAge = '', matchScore = null, jdText = '' } = req.body ?? {};
    if (!jobUrl && !jobTitle) return res.status(400).json({ ok: false, error: 'jobUrl or jobTitle required' });
    const pins = loadPins();
    const dedupeKey = jobUrl || `${jobTitle}|${company}`;
    if (pins.some((p) => (p.jobUrl || `${p.jobTitle}|${p.company}`) === dedupeKey)) {
      return res.json({ ok: true, alreadyPinned: true });
    }
    const pin = {
      id: 'pin-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex'),
      jobUrl: String(jobUrl).slice(0, 500),
      jobTitle: String(jobTitle).slice(0, 200),
      company: String(company).slice(0, 120),
      location: String(location).slice(0, 120),
      source: String(source || 'extension-pin').slice(0, 60),
      postedAge: String(postedAge).slice(0, 80),
      matchScore,
      jdSnippet: String(jdText).slice(0, 1200),
      status: 'saved',
      pinnedAt: new Date().toISOString(),
    };
    pins.unshift(pin);
    savePins(pins.slice(0, 500));
    logActivityEvent('JOB_PINNED', {
      jobTitle: pin.jobTitle, company: pin.company, url: pin.jobUrl,
      detail: `Pinned to Jobs Board${matchScore != null ? ` · match ${matchScore}%` : ''}`,
    });
    res.json({ ok: true, pin });
  };
  app.post('/api/jobs/pin', pinHandler);
  app.post('/api/extension/pin', pinHandler); // extension-origin alias

  app.get('/api/jobs/pinned', (req, res) => {
    res.json({ ok: true, pins: loadPins() });
  });
  app.post('/api/jobs/pinned/unpin', (req, res) => {
    const id = String(req.body?.id ?? '');
    const pins = loadPins();
    const next = pins.filter((p) => p.id !== id);
    savePins(next);
    res.json({ ok: true, removed: pins.length !== next.length });
  });
}
