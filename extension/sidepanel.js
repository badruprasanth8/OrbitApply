// resume-scan Form Fill — side panel controller.
// The persistent session surface: live job analysis, Pinterest-style pinning,
// tailoring summary, and the 4-step guided walkthrough — all synced with the
// local dashboard (:4177). Talks to the backend DIRECTLY with the device
// token (extension pages may fetch localhost per host_permissions); the
// background worker is only used for tab context correlation.

const $ = (id) => document.getElementById(id);

async function getBackend() {
  const { orbitBackendUrl } = await chrome.storage.local.get('orbitBackendUrl');
  return orbitBackendUrl || 'http://127.0.0.1:4177';
}

async function getToken() {
  const { orbitToken } = await chrome.storage.local.get('orbitToken');
  return orbitToken ?? null;
}

async function api(path, { method = 'GET', body = null, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = await getToken();
  if (auth) {
    if (!token) return { ok: false, error: 'not-paired' };
    headers.Authorization = 'Bearer ' + token;
  }
  try {
    const res = await fetch((await getBackend()) + path, {
      method, headers, body: body ? JSON.stringify(body) : null,
    });
    return await res.json();
  } catch {
    return { ok: false, error: 'backend-offline' };
  }
}

/* ---------------- connection state ---------------- */

let sessionContext = null; // latest job-page context for the active tab
let analysis = null;

async function refreshConnection() {
  const token = await getToken();
  if (!token) {
    $('connDot').className = 'dot warn';
    $('connText').textContent = 'Not paired — enter the code below';
    $('pairCard').classList.remove('hidden');
    return false;
  }
  const st = await api('/api/extension/status');
  if (st.ok) {
    $('connDot').className = 'dot on';
    // always name the backend: a silent wrong-backend pairing fills applications
    // as a STRANGER (dogfooding: localhost dev fixtures produced cover notes
    // citing fictional employers). the origin is the only way a user can tell
    // production from a leftover local server. local backends get the loud
    // label they deserve.
    const backend = await getBackend();
    let host = '';
    try { host = new URL(backend).host; } catch { host = backend; }
    const isLocal = /^(localhost|127\.|\[::1\])/.test(host);
    const where = isLocal ? `LOCAL DEV (${host}) — not your cloud data` : host;
    $('connText').textContent = `Connected · filling as ${st.activeProfileName || 'active profile'} · ${where}`;
    $('unpairLink').style.display = 'inline';
    $('connText').style.color = isLocal ? '#B45309' : '';
    $('pairCard').classList.add('hidden');
    return true;
  }
  $('connDot').className = 'dot off';
  if (st.error === 'backend-offline') {
    $('connText').textContent = 'Dashboard offline — launch resume-scan';
  } else if (st.error === 'backend-error') {
    // transient (workspace restarting during an upgrade, proxy blip) — say so
    // honestly and let the 30s refresh recover on its own. the pair card must
    // NOT appear: the pairing is fine.
    $('connText').textContent = 'Workspace unreachable — retrying automatically';
    return false;
  } else {
    $('connText').textContent = 'Pairing expired';
    $('pairCard').classList.remove('hidden');
  }
  return false;
}

// prefill the backend address from storage so a custom-port user edits, not types
(async () => {
  const input = $('backendInput');
  if (input) input.value = await getBackend();
})();

$('unpairLink').addEventListener('click', async (ev) => {
  ev.preventDefault();
  // the action click opens this panel, so popup.html's disconnect button is
  // unreachable in practice — this link is the only working unpair path (#452)
  await chrome.runtime.sendMessage({ type: 'orbit-unpair' });
  $('unpairLink').style.display = 'none';
  $('connDot').className = 'dot warn';
  $('connText').textContent = 'Not paired — enter the code below';
  $('pairCard').classList.remove('hidden');
});

$('pairBtn').addEventListener('click', async () => {
  const code = $('codeInput').value.trim().toUpperCase();
  if (code.length !== 6) { $('pairError').textContent = 'Enter the 6-character code from Settings'; return; }
  // pair against the typed address — but persist NOTHING until the pair
  // succeeds. Saving first would aim the existing bearer token at whatever
  // address was typed (attacker-controlled or mistyped) via the heartbeat.
  const typed = ($('backendInput')?.value ?? '').trim().replace(/\/+$/, '');
  const base = (typed && /^https?:\/\//.test(typed)) ? typed : await getBackend();
  let res;
  try {
    const r = await fetch(base + '/api/extension/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, deviceName: 'chrome-sidepanel' }),
    });
    res = { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    res = { ok: false, error: 'backend-offline' };
  }
  if (res.ok && res.token) {
    // remember the address that actually worked — every later request follows it
    await chrome.storage.local.set({ orbitToken: res.token, orbitBackendUrl: base });
    $('pairError').textContent = '';
    refreshConnection();
    bootstrap();
  } else {
    $('pairError').textContent = res.error || 'Pairing failed';
  }
});

/* ---------------- live job session ---------------- */

function renderContext(ctx) {
  // artifact invalidation (#453): tailored payloads are per-job — keyed by the
  // posting url they were generated against. navigating to a different posting
  // with the old job's cover note still showing is how a user submits the wrong
  // company's letter. clear everything the moment the context's url changes.
  const prevUrl = sessionContext?.jobUrl ?? null;
  const nextUrl = ctx?.jobUrl ?? null;
  if (prevUrl && nextUrl && prevUrl !== nextUrl) {
    window.__preparedPayload = null;
    $('tailorCard').classList.add('hidden');
    const cn = $('coverNote');
    if (cn) { cn.textContent = ''; cn.classList.add('hidden'); }
    const btn = $('tailorBtn');
    if (btn) btn.disabled = false;
  }
  sessionContext = ctx;
  $('emptyCard').classList.add('hidden');
  $('jobCard').classList.remove('hidden');
  $('actionsCard').classList.remove('hidden');
  $('jobTitle').textContent = ctx.jobTitle || 'Job posting';
  $('jobMeta').textContent = [ctx.company, ctx.location, ctx.postedAge].filter(Boolean).join(' · ') || new URL(ctx.jobUrl).hostname;
  $('pinDone').classList.add('hidden');
  // a dead posting gets the truth, not a numeric match: analyzing a 404 page
  // as '50% low-fit' tells the user the wrong story entirely — the most
  // useful thing the extension can say here is STOP.
  if (ctx.dead) {
    $('fitBadge').textContent = 'Posting appears dead — don\'t waste your time';
    $('fitBadge').className = 'badge low';
    return;
  }
  $('fitBadge').textContent = 'Analyzing…';
  $('fitBadge').className = 'badge unscored';
}

function renderAnalysis(a) {
  analysis = a;
  if (sessionContext?.dead) return; // death verdict stands — a numeric match on a 404 is a lie
  if (!a?.ok) {
    $('fitBadge').textContent = 'Analysis unavailable';
    return;
  }
  const fit = $('fitBadge');
  fit.textContent = a.fitLabel;
  fit.className = 'badge ' + (a.fitBand === 'strong' ? 'strong' : a.fitBand === 'moderate' ? 'moderate' : a.fitBand === 'low' ? 'low' : 'unscored');

  // match ring (#512): numeric score as a circular gauge — same thresholds
  // as the app's MatchRing so the two surfaces never disagree visually.
  const ring = $('matchRing');
  if (typeof a.matchScore === 'number' && a.matchScore > 0) {
    const s = Math.max(0, Math.min(100, a.matchScore));
    const color = s >= 75 ? '#34D399' : s >= 55 ? '#22D3EE' : s >= 40 ? '#FBBF24' : '#64748B';
    const arc = $('matchRingArc');
    arc.setAttribute('stroke', color);
    arc.setAttribute('stroke-dashoffset', String(106.8 * (1 - s / 100)));
    $('matchRingVal').textContent = String(Math.round(s));
    ring.classList.remove('hidden');
  } else {
    ring.classList.add('hidden');
  }

  const fb = $('freshBadge');
  if (a.freshness && a.freshness.band !== 'unknown') {
    fb.textContent = a.freshness.label;
    fb.className = 'badge ' + (a.freshness.band === 'early-bird' ? 'fresh-early' : a.freshness.band === 'active' ? 'fresh-active' : 'fresh-warn');
    fb.classList.remove('hidden');
  }

  if ((a.matchedSkills ?? []).length) {
    $('strengthsBlock').classList.remove('hidden');
    $('strengthChips').innerHTML = a.matchedSkills.map((m) => `<span class="chip">${escapeHtml(m.skill)}${m.evidenceCount ? ` ·${m.evidenceCount}` : ''}</span>`).join('');
  }
  if ((a.missingSkills ?? []).length) {
    $('gapsBlock').classList.remove('hidden');
    $('gapChips').innerHTML = a.missingSkills.map((s) => `<span class="chip miss">${escapeHtml(s)}</span>`).join('');
  }

  // low-fit honesty: guided fill is hidden when the backend says the gap is real
  const guided = (a.actions ?? []).find((x) => x.id === 'guided-fill');
  $('fillBtn').classList.toggle('hidden', !guided);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// bootstrap and the broadcast can race into two concurrent analyses of the
// same posting — the panel is the single client, so dedupe client-side
const recentAnalyses = new Map(); // url -> timestamp
async function analyzeCurrentContext() {
  if (!sessionContext) return;
  const url = sessionContext.jobUrl;
  if (Date.now() - (recentAnalyses.get(url) ?? 0) < 5 * 60 * 1000) return;
  recentAnalyses.set(url, Date.now());
  const a = await api('/api/extension/analyze-session', {
    method: 'POST',
    body: {
      jobUrl: sessionContext.jobUrl,
      jobTitle: sessionContext.jobTitle,
      company: sessionContext.company,
      location: sessionContext.location,
      postedAge: sessionContext.postedAge,
      jdText: sessionContext.jdText,
    },
  });
  renderAnalysis(a);
  refreshFeed();
}

/* ---------------- actions ---------------- */

$('pinBtn').addEventListener('click', async () => {
  if (!sessionContext) return;
  $('pinBtn').disabled = true;
  const res = await api('/api/extension/pin', {
    method: 'POST',
    body: { ...sessionContext, matchScore: analysis?.matchScore ?? null, source: 'extension-pin' },
  });
  $('pinBtn').disabled = false;
  if (res.ok) {
    $('pinDone').classList.remove('hidden');
    refreshFeed();
  }
});

$('tailorBtn').addEventListener('click', async () => {
  if (!sessionContext) return;
  const btn = $('tailorBtn');
  btn.disabled = true;
  btn.querySelector('span:nth-child(2)').firstChild.textContent = 'Tailoring…';
  const res = await api('/api/extension/prepare-fill', {
    method: 'POST',
    body: {
      jobUrl: sessionContext.jobUrl,
      jobTitle: sessionContext.jobTitle,
      company: sessionContext.company,
      jdText: sessionContext.jdText,
    },
  });
  btn.disabled = false;
  btn.querySelector('span:nth-child(2)').firstChild.textContent = 'Tailor Resume & Cover Note';
  if (res.ok) {
    $('tailorCard').classList.remove('hidden');
    const strengths = (res.matchedSkills ?? []).slice(0, 6).join(', ');
    $('tailorSummary').innerHTML =
      `<b>${res.byteLength ? Math.round(res.byteLength / 1024) + ' KB' : ''} tailored PDF</b> prepared` +
      (strengths ? ` — prioritized verified strengths: <b>${escapeHtml(strengths)}</b>` : '') +
      '. Bullets and skills were reordered against this exact job description; nothing was invented.';
    const cn = $('coverNote');
    cn.textContent = res.coverNote ?? '';
    cn.classList.toggle('hidden', !res.coverNote);
    window.__preparedPayload = res; // reused by the guided fill if started next
    refreshFeed();
  }
});

$('fillBtn').addEventListener('click', async () => {
  $('stepsCard').classList.remove('hidden');
  setStep(1, 'active', 'Asking the form-fill script to start…');
  // tell the content script in the active job tab to run its guided fill
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  chrome.tabs.sendMessage(tab.id, { type: 'orbit-start-guided-fill' }, () => {
    if (chrome.runtime.lastError) {
      setStep(1, 'active', 'Form-fill script not detected — click the floating resume-scan button on the page instead');
    }
  });
});

/* ---------------- walkthrough checklist ---------------- */

function setStep(n, state, detail) {
  const el = $('step' + n);
  if (!el) return;
  el.classList.remove('done', 'active', 'gate');
  if (state) el.classList.add(state);
  const bubble = el.querySelector('.bubble');
  bubble.textContent = state === 'done' ? '✓' : String(n);
  if (detail) {
    const d = $('step' + n + 'Detail');
    if (d) d.textContent = detail;
  }
}

function resetSteps() {
  for (const n of [1, 2, 3, 4]) setStep(n, '', 'Waiting…');
  $('step3Detail').textContent = 'New fields offer “+ Save Answer” capture';
  $('step4Detail').textContent = 'The extension never clicks final submit — you do';
}

// content script broadcasts milestones; background relays tab activation
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'orbit-context-updated' && msg.context) {
    resetSteps();
    renderContext(msg.context);
    analyzeCurrentContext();
  }
  if (msg?.type === 'orbit-fill-step') {
    $('stepsCard').classList.remove('hidden');
    const { step, status, detail } = msg;
    if (step >= 1 && step <= 4) {
      setStep(step, status, detail);
      // completing a step marks all previous steps done — the walkthrough is sequential
      for (let p = 1; p < step; p++) {
        if (!$('step' + p).classList.contains('done')) setStep(p, 'done');
      }
    }
  }
  if (msg?.type === 'orbit-fill-submitted-confirmed') {
    setStep(4, 'done', 'You confirmed the submission — application recorded');
    refreshFeed();
  }
});

/* ---------------- session activity feed ---------------- */

const EVENT_LABELS = {
  JOB_PAGE_SCANNED: 'Page scanned',
  JOB_PINNED: 'Pinned to Jobs Board',
  DRAFT_TAILORED_FOR_JOB: 'Resume tailored',
  GUIDED_FILL_PAUSED_FOR_USER: 'Paused for your review',
  USER_CONFIRMED_SUBMITTED: 'Submission confirmed',
  FILL_STARTED: 'Fill started',
  FIELDS_POPULATED: 'Fields populated',
  QA_MEMORY_SAVED: 'Answer remembered',
};

async function refreshFeed() {
  const res = await api('/api/extension/events/recent');
  if (!res?.ok || !res.events?.length) return;
  const items = res.events
    .filter((e) => EVENT_LABELS[e.type])
    .slice(-12)
    .reverse();
  if (!items.length) return;
  $('feedCard').classList.remove('hidden');
  $('feed').innerHTML = items.map((e) => {
    const t = new Date(e.at);
    const time = t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const target = [e.payload?.jobTitle, e.payload?.company].filter(Boolean).join(' · ');
    return `<div class="feed-item"><span class="fi-dot"></span><div><span class="fi-type">${EVENT_LABELS[e.type]}</span>${target ? ' — ' + escapeHtml(target) : ''}${e.payload?.detail ? `<div class="hint">${escapeHtml(e.payload.detail)}</div>` : ''}<div class="fi-time">${time}</div></div></div>`;
  }).join('');
}

/* ---------------- bootstrap: pull the active tab's job context ---------------- */

async function bootstrap() {
  const paired = await refreshConnection();
  if (!paired) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  // ask the content script directly — freshest possible read of the page
  chrome.tabs.sendMessage(tab.id, { type: 'orbit-read-context' }, (ctx) => {
    if (chrome.runtime.lastError || !ctx?.jobUrl) {
      // fall back to the background worker's stored per-tab context
      chrome.runtime.sendMessage({ type: 'orbit-active-tab-context', tabId: tab.id }, (res) => {
        if (res?.context?.jobUrl) {
          renderContext(res.context);
          analyzeCurrentContext();
        }
      });
      return;
    }
    renderContext(ctx);
    analyzeCurrentContext();
  });
  refreshFeed();
  setInterval(refreshFeed, 20000); // calm polling — SSE can't survive in a panel either
}

bootstrap();
setInterval(refreshConnection, 30000);
