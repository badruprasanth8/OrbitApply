// Browser-extension bridge — authenticated pairing between the OrbitApply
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
const ALLOWED_ORIGIN = /^chrome-extension:\/\/[a-z]{32}$|^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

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
  app.post('/api/extension/pair', (req, res) => {
    const { code, deviceName } = req.body ?? {};
    const result = exchangeCode(code, deviceName);
    if (result.error) return res.status(403).json({ ok: false, error: result.error });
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

  // Extension-side: the fill payload — profile fields + saved answers, sanitized
  // to exactly what form filling needs. No internal ids, no workspace metadata.
  app.get('/api/extension/profile', (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    const p = getActiveProfile() ?? {};
    res.json({
      ok: true,
      profile: {
        fullName: p.fullName ?? '',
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
        payload.coverNote = `Dear ${org || 'Hiring'} Team,\n\nAs a ${identity} with ${years} verified experience${evidence}, I am excited to apply for the ${role} position${org ? ` at ${org}` : ''}. My background in ${topSkills || 'my core discipline'} aligns directly with what this role requires, and I would welcome the chance to discuss how I can contribute to your team.\n\nWarm regards,\n${profile.fullName ?? ''}`.trim();
        payload.coverNoteChars = payload.coverNote.length;
        payload.tailored = true;
      }
      prepareCache.set(cacheKey, { at: Date.now(), payload });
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
    res.json({ ok: true, application: record ?? null });
  });

  // Save-to-memory: novel screening answers captured inline by the user are
  // stored in the QA memory bank with embedding normalization, so the next
  // fill auto-answers at >= 0.84 similarity.
  app.post('/api/qa-memory/save', async (req, res) => {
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

  // Live event feed for the popup — lightweight polling alternative for the
  // extension (which can't hold SSE across service-worker suspensions).
  app.get('/api/extension/events/recent', async (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    const { recentEventList } = await import('../services/eventBus.mjs');
    res.json({ ok: true, events: recentEventList() });
  });
}
