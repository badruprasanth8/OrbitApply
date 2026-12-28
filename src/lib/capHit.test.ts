import { afterEach, describe, expect, it } from 'vitest';
import { CAP_HIT_EVENT, installCapHitObserver } from './capHit';

// node has no event-target interface on globalThis — browsers do. polyfill
// the three methods so the observer's dispatch and the test's listeners meet.
if (typeof (globalThis as Record<string, unknown>).addEventListener !== 'function') {
  const target = new EventTarget();
  const g = globalThis as unknown as Record<string, unknown>;
  g.addEventListener = target.addEventListener.bind(target);
  g.removeEventListener = target.removeEventListener.bind(target);
  g.dispatchEvent = target.dispatchEvent.bind(target);
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('cap-hit observer', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete (globalThis as unknown as Record<string, unknown>).__capHitInstalled;
  });

  function installWith(stub: (typeof fetch)) {
    globalThis.fetch = stub;
    installCapHitObserver();
    return globalThis.fetch;
  }

  it('dispatches the event for cap-shaped 429s and leaves the body readable', async () => {
    const capBody = { error: 'Daily free-tier limit reached (10 AI operations/day).', used: 11, limit: 10 };
    const wrapped = installWith(async () => jsonResponse(429, capBody));
    const hits: Array<{ message: string; limit?: number }> = [];
    const listener = (ev: Event) => hits.push((ev as CustomEvent).detail);
    globalThis.addEventListener(CAP_HIT_EVENT, listener);

    const res = await wrapped('/api/ai/test');
    expect(hits).toHaveLength(1);
    expect(hits[0].message).toContain('free-tier');
    expect(hits[0].limit).toBe(10);
    // caller's body must remain consumable — the clone protected it
    const parsed = (await res.json()) as Record<string, unknown>;
    expect(parsed.error).toBe(capBody.error);
    globalThis.removeEventListener(CAP_HIT_EVENT, listener);
  });

  it('ignores plain rate-limit 429s', async () => {
    const wrapped = installWith(async () => jsonResponse(429, { error: 'rate limit exceeded — slow down' }));
    const hits: unknown[] = [];
    const listener = (ev: Event) => hits.push(ev);
    globalThis.addEventListener(CAP_HIT_EVENT, listener);
    await wrapped('/api/state');
    expect(hits).toHaveLength(0);
    globalThis.removeEventListener(CAP_HIT_EVENT, listener);
  });

  it('ignores non-429 responses entirely', async () => {
    const wrapped = installWith(async () => jsonResponse(200, { ok: true }));
    const hits: unknown[] = [];
    const listener = (ev: Event) => hits.push(ev);
    globalThis.addEventListener(CAP_HIT_EVENT, listener);
    const res = await wrapped('/api/health');
    expect(res.status).toBe(200);
    expect(hits).toHaveLength(0);
    globalThis.removeEventListener(CAP_HIT_EVENT, listener);
  });

  it('is idempotent — installing twice wraps only once', () => {
    installCapHitObserver();
    const first = globalThis.fetch;
    installCapHitObserver();
    expect(globalThis.fetch).toBe(first);
  });
});
