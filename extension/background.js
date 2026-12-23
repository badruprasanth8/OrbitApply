// OrbitApply Copilot — background service worker.
// Owns the localhost bridge: pairing token storage, profile fetching,
// fill-report posting. Content scripts never talk to the backend directly —
// every call is relayed through here so the token lives in exactly one place.

const BACKEND = 'http://localhost:4177';

async function getToken() {
  const { orbitToken } = await chrome.storage.local.get('orbitToken');
  return orbitToken ?? null;
}

async function apiFetch(path, { method = 'GET', body = null, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) {
    const token = await getToken();
    if (!token) return { ok: false, error: 'not-paired' };
    headers.Authorization = 'Bearer ' + token;
  }
  try {
    const res = await fetch(BACKEND + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : null,
    });
    return await res.json();
  } catch (err) {
    return { ok: false, error: 'backend-unreachable — is OrbitApply running? (' + String(err?.message ?? err).slice(0, 80) + ')' };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg?.type) {
      case 'orbit-pair': {
        const result = await apiFetch('/api/extension/pair', {
          method: 'POST',
          auth: false,
          body: { code: msg.code, deviceName: 'chrome-extension' },
        });
        if (result.ok && result.token) {
          await chrome.storage.local.set({ orbitToken: result.token });
          sendResponse({ ok: true });
        } else {
          sendResponse({ ok: false, error: result.error ?? 'pairing failed' });
        }
        break;
      }
      case 'orbit-unpair': {
        await chrome.storage.local.remove('orbitToken');
        sendResponse({ ok: true });
        break;
      }
      case 'orbit-status': {
        const token = await getToken();
        if (!token) {
          sendResponse({ ok: true, paired: false });
          break;
        }
        const result = await apiFetch('/api/extension/status');
        sendResponse({ ok: true, paired: Boolean(result.ok), profile: result.activeProfileName ?? null, email: result.activeProfileEmail ?? null, error: result.error ?? null });
        break;
      }
      case 'orbit-get-profile': {
        const result = await apiFetch('/api/extension/profile');
        sendResponse(result);
        break;
      }
      case 'orbit-get-resume': {
        const result = await apiFetch('/api/extension/resume');
        sendResponse(result);
        break;
      }
      case 'orbit-prepare': {
        // The broker relay: page context up, tailored payload down. All heavy
        // lifting (JD analysis, resume curation, cover note, PDF generation)
        // happens server-side — this worker is a dumb pipe with a token.
        const result = await apiFetch('/api/extension/prepare', {
          method: 'POST',
          body: { jobUrl: msg.jobUrl, jobTitle: msg.jobTitle, jdText: msg.jdText },
        });
        sendResponse(result);
        break;
      }
      case 'orbit-fill-report': {
        await apiFetch('/api/extension/fill-report', {
          method: 'POST',
          body: { url: msg.url, fieldsFilled: msg.fieldsFilled, timestamp: new Date().toISOString() },
        });
        sendResponse({ ok: true });
        break;
      }
      default:
        sendResponse({ ok: false, error: 'unknown-message' });
    }
  })();
  return true; // async response
});
