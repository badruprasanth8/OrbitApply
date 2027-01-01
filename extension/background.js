// resume-scan Form Fill — background service worker (MV3).
// Owns the localhost bridge: pairing token storage, profile fetching,
// fill-report posting. Content scripts never talk to the backend directly —
// every call is relayed through here so the token lives in exactly one place.
//
// MV3 resilience: service workers are suspended after ~30s idle. We use
// chrome.alarms (minimum granularity ~30s in practice) as a heartbeat that
// re-verifies backend reachability and keeps a cached connection state in
// chrome.storage so the popup/content scripts render instantly even while
// the worker was asleep. Exponential backoff on failure, fast recovery on
// success — the user sees a calm offline state, never errors.

const DEFAULT_BACKEND = 'http://127.0.0.1:4177';
const HEARTBEAT_ALARM = 'orbit-heartbeat';

async function getBackend() {
  const { orbitBackendUrl } = await chrome.storage.local.get('orbitBackendUrl');
  return orbitBackendUrl || DEFAULT_BACKEND;
}

async function getToken() {
  const { orbitToken } = await chrome.storage.local.get('orbitToken');
  return orbitToken ?? null;
}

async function setConnState(patch) {
  const { orbitConn } = await chrome.storage.local.get('orbitConn');
  await chrome.storage.local.set({ orbitConn: { ...(orbitConn ?? {}), ...patch, checkedAt: Date.now() } });
}

async function apiFetch(path, { method = 'GET', body = null, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) {
    const token = await getToken();
    if (!token) return { ok: false, error: 'not-paired' };
    headers.Authorization = 'Bearer ' + token;
  }
  try {
    const backend = await getBackend();
    const res = await fetch(backend + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : null,
    });
    if (res.status === 401) {
      // genuinely unpaired — the only state that should ever surface the pair card
      return { ok: false, error: 'unpaired' };
    }
    const json = await res.json().catch(() => null);
    if (!json) {
      // unparsable response (proxy error page, truncated body) — transient, not auth
      return { ok: false, error: 'backend-error' };
    }
    if (res.status >= 500) {
      // cloud-layer 'workspace unreachable / timed out' json carries no ok flag —
      // classify by status, not body shape. transient by definition.
      return { ok: false, error: 'backend-error' };
    }
    if (json?.ok !== false) {
      await setConnState({ online: true });
    } else if (typeof json.error === 'string' && !/unpaired/i.test(json.error)) {
      // server reachable but unhappy (tenant restarting, 502 json from the cloud
      // layer) — transient. NEVER conflate with an expired pairing: dogfooding
      // showed fleet upgrades flipping the panel to 'Pairing expired' while the
      // device token was valid the whole time.
      return { ok: false, error: 'backend-error' };
    }
    return json;
  } catch (err) {
    await setConnState({ online: false });
    return { ok: false, error: 'backend-offline' };
  }
}

// ---- per-tab job correlation: opening 3 job links in 3 tabs must attach
// each company's own tailored PDF, never a mixup. The content script keys
// its prepare call by tabId; prepared payloads are cached per tab here. ----
const tabJobs = new Map(); // tabId -> { jobId, applyUrl, pdfHash, jobTitle, company, at }

async function saveTabJob(tabId, info) {
  tabJobs.set(tabId, { ...info, at: Date.now() });
  // persist so a suspended worker restart doesn't lose correlation
  const { orbitTabJobs } = await chrome.storage.local.get('orbitTabJobs');
  const all = { ...(orbitTabJobs ?? {}), [tabId]: { ...info, at: Date.now() } };
  // prune entries older than 2h
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const k of Object.keys(all)) if ((all[k].at ?? 0) < cutoff) delete all[k];
  await chrome.storage.local.set({ orbitTabJobs: all });
}

async function loadTabJob(tabId) {
  if (tabJobs.has(tabId)) return tabJobs.get(tabId);
  const { orbitTabJobs } = await chrome.storage.local.get('orbitTabJobs');
  return orbitTabJobs?.[tabId] ?? null;
}

chrome.tabs?.onRemoved?.addListener((tabId) => {
  tabJobs.delete(tabId);
  chrome.storage.local.get('orbitTabJobs').then(({ orbitTabJobs }) => {
    if (orbitTabJobs?.[tabId]) {
      delete orbitTabJobs[tabId];
      chrome.storage.local.set({ orbitTabJobs });
    }
  });
});

// ---- MV3 heartbeat: alarms survive service-worker suspension. ----
async function heartbeat() {
  const token = await getToken();
  if (!token) return; // unpaired — nothing to keep alive
  const result = await apiFetch('/api/extension/status');
  await setConnState({
    online: Boolean(result?.ok),
    paired: Boolean(result?.ok),
    profileName: result?.activeProfileName ?? null,
  });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms?.create(HEARTBEAT_ALARM, { periodInMinutes: 0.5 });
  // Toolbar click opens the docked side panel rather than a popup (Chrome ≥114).
  chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});
});

// Fallback for browsers where setPanelBehavior is unavailable or disabled:
// clicking the toolbar icon explicitly opens the panel on the current window.
chrome.action?.onClicked?.addListener((tab) => {
  chrome.sidePanel?.open?.({ windowId: tab.windowId }).catch(() => {});
});

// ---- side-panel session correlation: the content script publishes the job
// context it reads off the page; we cache it per tab so the panel can pull
// the freshest context even after a service-worker restart, and re-broadcast
// so an already-open panel updates live. ----
const tabContexts = new Map(); // tabId -> { jobUrl, jobTitle, company, location, postedAge, jdText, at }

async function saveTabContext(tabId, ctx) {
  tabContexts.set(tabId, { ...ctx, at: Date.now() });
  const { orbitTabContexts } = await chrome.storage.local.get('orbitTabContexts');
  const all = { ...(orbitTabContexts ?? {}), [tabId]: { ...ctx, at: Date.now() } };
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const k of Object.keys(all)) if ((all[k].at ?? 0) < cutoff) delete all[k];
  await chrome.storage.local.set({ orbitTabContexts: all });
}

async function loadTabContext(tabId) {
  if (tabContexts.has(tabId)) return tabContexts.get(tabId);
  const { orbitTabContexts } = await chrome.storage.local.get('orbitTabContexts');
  return orbitTabContexts?.[tabId] ?? null;
}

function broadcast(msg) {
  // Panel and other extension pages receive this; content scripts don't need it.
  chrome.runtime.sendMessage(msg, () => void chrome.runtime.lastError);
}
chrome.runtime.onStartup?.addListener(() => {
  chrome.alarms?.create(HEARTBEAT_ALARM, { periodInMinutes: 0.5 });
  heartbeat();
});
chrome.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name === HEARTBEAT_ALARM) heartbeat();
});
// immediate check when the worker spins up for any reason
heartbeat();


chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'orbit-mainworld-iti-setnumber') {
    // content scripts live in an isolated world: intl-tel-input's instance
    // (input.iti) is invisible to them. execute it here in the MAIN world.
    const tabId = sender.tab?.id;
    if (tabId == null) { sendResponse({ ok: false, reason: 'no-tab' }); return false; }
    const target = { tabId };
    if (sender.frameId != null) target.frameIds = [sender.frameId];
    chrome.scripting.executeScript({
      target,
      world: 'MAIN',
      args: [msg.number],
      func: (number) => {
        const input = document.querySelector('[data-orbit-iti-target]');
        if (!input) return { ok: false, reason: 'marker-missing' };
        input.removeAttribute('data-orbit-iti-target');
        const instance = window.intlTelInputGlobals?.getInstance?.(input) ?? input.iti ?? null;
        if (!instance) return { ok: false, reason: 'no-instance' };
        try {
          instance.setNumber(number);
          input.dispatchEvent(new Event('change', { bubbles: true }));
          return { ok: true };
        } catch (err) {
          return { ok: false, reason: String(err).slice(0, 120) };
        }
      },
    }).then((results) => {
      sendResponse(results?.[0]?.result ?? { ok: false, reason: 'no-result' });
    }).catch((err) => {
      sendResponse({ ok: false, reason: String(err).slice(0, 120) });
    });
    return true;
  }
  return undefined;
});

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
          await setConnState({ online: true, paired: true });
          sendResponse({ ok: true });
        } else {
          sendResponse({ ok: false, error: result.error ?? 'pairing failed' });
        }
        break;
      }
      case 'orbit-unpair': {
        await chrome.storage.local.remove('orbitToken');
        await setConnState({ online: false, paired: false });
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
        sendResponse({
          ok: true,
          paired: Boolean(result.ok),
          online: result.error !== 'backend-offline',
          profile: result.activeProfileName ?? null,
          email: result.activeProfileEmail ?? null,
          error: result.error ?? null,
        });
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
        const tabId = sender?.tab?.id ?? msg.tabId ?? null;
        const result = await apiFetch('/api/extension/prepare-fill', {
          method: 'POST',
          body: { jobUrl: msg.jobUrl, jobTitle: msg.jobTitle, company: msg.company, jdText: msg.jdText },
        });
        if (result?.ok && tabId != null) {
          await saveTabJob(tabId, {
            jobId: result.jobId ?? null,
            applyUrl: msg.jobUrl,
            pdfHash: result.pdfHash ?? null,
            jobTitle: msg.jobTitle ?? '',
            company: msg.company ?? '',
          });
        }
        sendResponse(result);
        break;
      }
      case 'orbit-tab-context': {
        const tabId = sender?.tab?.id ?? msg.tabId ?? null;
        sendResponse({ ok: true, context: tabId != null ? await loadTabJob(tabId) : null });
        break;
      }
      case 'orbit-fill-report': {
        await apiFetch('/api/extension/fill-report', {
          method: 'POST',
          body: {
            url: msg.url,
            fieldsFilled: msg.fieldsFilled,
            jobId: msg.jobId ?? null,
            phase: msg.phase ?? 'completed',
            timestamp: new Date().toISOString(),
          },
        });
        sendResponse({ ok: true });
        break;
      }
      case 'orbit-confirm-submitted': {
        const tabId = sender?.tab?.id ?? msg.tabId ?? null;
        const ctx = tabId != null ? await loadTabJob(tabId) : null;
        const result = await apiFetch('/api/extension/confirm-submitted', {
          method: 'POST',
          body: {
            jobUrl: msg.jobUrl ?? ctx?.applyUrl ?? '',
            jobTitle: msg.jobTitle ?? ctx?.jobTitle ?? '',
            company: msg.company ?? ctx?.company ?? '',
            coverNote: msg.coverNote ?? '',
            matchScore: msg.matchScore ?? null,
          },
        });
        sendResponse(result);
        break;
      }
      case 'orbit-session-context': {
        // Ambient detection: the content script read a job posting off the
        // page. Cache per tab, re-broadcast so the open side panel refreshes.
        const tabId = sender?.tab?.id ?? null;
        if (tabId != null && msg.context?.jobUrl) {
          await saveTabContext(tabId, msg.context);
          broadcast({ type: 'orbit-context-updated', context: msg.context, tabId });
        }
        sendResponse({ ok: true });
        break;
      }
      case 'orbit-active-tab-context': {
        const tabId = msg.tabId ?? null;
        sendResponse({ ok: true, context: tabId != null ? await loadTabContext(tabId) : null });
        break;
      }
      case 'orbit-fill-step': {
        // Walkthrough milestones from the content script — relay to the panel.
        if (!sender?.tab) { sendResponse({ ok: true }); break; } // ignore our own re-broadcast
        broadcast({ type: 'orbit-fill-step', step: msg.step, status: msg.status, detail: msg.detail });
        sendResponse({ ok: true });
        break;
      }
      case 'orbit-frame-form-present': {
        // a frame found an application form — echo to the tab so the TOP
        // frame can mount the pill even when the form lives in a cross-origin
        // embed it cannot inspect (elastic/databricks/greenhouse-embed class)
        if (sender?.tab?.id) {
          chrome.tabs.sendMessage(sender.tab.id, { type: 'orbit-embed-form-present' }, () => void chrome.runtime.lastError);
        }
        sendResponse({ ok: true });
        break;
      }
      case 'orbit-broadcast-fill': {
        // the top-frame pill triggers the fill in whichever frame holds the
        // form — tabs.sendMessage without a frameId reaches every frame, and
        // frames without forms no-op on the formPresent gate
        if (sender?.tab?.id) {
          chrome.tabs.sendMessage(sender.tab.id, { type: 'orbit-start-guided-fill' }, () => void chrome.runtime.lastError);
        }
        sendResponse({ ok: true });
        break;
      }
      case 'orbit-fill-complete-relay': {
        if (sender?.tab?.id) {
          chrome.tabs.sendMessage(sender.tab.id, { type: 'orbit-fill-complete', summary: msg.summary }, () => void chrome.runtime.lastError);
        }
        sendResponse({ ok: true });
        break;
      }
      case 'orbit-get-memory': {
        const result = await apiFetch('/api/extension/qa-memory');
        sendResponse(result);
        break;
      }
      case 'orbit-open-panel': {
        // FAB "Panel" button — content scripts can't reach the sidePanel API
        try {
          await chrome.sidePanel?.open?.({ windowId: sender?.tab?.windowId });
          sendResponse({ ok: true });
        } catch {
          sendResponse({ ok: false, error: 'side panel unsupported in this browser' });
        }
        break;
      }
      case 'orbit-save-memory': {
        const result = await apiFetch('/api/extension/qa-memory/save', {
          method: 'POST',
          body: { question: msg.question, answer: msg.answer, category: msg.category ?? 'screening' },
        });
        sendResponse(result);
        break;
      }
      default:
        sendResponse({ ok: false, error: 'unknown-message' });
    }
  })();
  return true; // async response
});
