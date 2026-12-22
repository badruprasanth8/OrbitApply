/* OrbitApply Companion — MV3 service worker.
 * Talks ONLY to the local OrbitApply backend on localhost:4177.
 * No data ever leaves the machine through this extension. */

const ORBIT_LOCAL = 'http://localhost:4177';

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'ORBIT_FILL_REQUEST') {
    (async () => {
      try {
        const health = await fetch(`${ORBIT_LOCAL}/api/health`, { signal: AbortSignal.timeout(2000) });
        if (!health.ok) throw new Error('local engine unreachable');
        const res = await fetch(`${ORBIT_LOCAL}/api/extension/field-map`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: sender.tab?.url ?? '', fields: msg.fields }),
        });
        if (!res.ok) throw new Error(`engine responded ${res.status}`);
        sendResponse({ ok: true, mapping: await res.json() });
      } catch (err) {
        sendResponse({ ok: false, error: String(err?.message || err) });
      }
    })();
    return true; // async response
  }
  return false;
});
