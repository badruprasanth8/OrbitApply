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

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(HERE, '..', '..', 'data');
const PAIRING_FILE = path.join(DATA_DIR, 'extension-pairing.json');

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
export function mountExtensionBridge(app, { getActiveProfile }) {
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

  // Extension-side: fill evidence comes back to the dashboard audit trail.
  app.post('/api/extension/fill-report', (req, res) => {
    const device = authed(req, res);
    if (!device) return;
    const { url, fieldsFilled, timestamp } = req.body ?? {};
    const dir = path.join(DATA_DIR, 'extension-fills');
    fs.mkdirSync(dir, { recursive: true });
    const entry = {
      device: device.name,
      url: String(url ?? '').slice(0, 500),
      fieldsFilled: Array.isArray(fieldsFilled) ? fieldsFilled.slice(0, 60) : [],
      timestamp: timestamp ?? new Date().toISOString(),
    };
    fs.appendFileSync(path.join(dir, 'fill-log.jsonl'), JSON.stringify(entry) + '\n');
    res.json({ ok: true });
  });
}
