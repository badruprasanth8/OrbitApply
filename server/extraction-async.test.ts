import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';

// the async extraction contract: validation is synchronous, inference is not.
// the endpoint must answer in seconds regardless of model latency — the whole
// point is that no edge-proxy ceiling can bite a request that already answered.
describe('async extraction jobs', () => {
  let server: Server;
  let port: number;

  beforeAll(async () => {
    process.env.PORT = '0';
    const { createApp } = await import('./index.mjs');
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    port = (server.address() as { port: number }).port;
  }, 15000);

  afterAll(() => server?.close());

  it('rejects junk input synchronously — no job created for invalid requests', async () => {
    const res = await fetch(`http://localhost:${port}/api/resume/extract`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'short', async: true }),
    });
    expect(res.status).toBe(400);
  });

  it('async requests return a job id immediately rather than holding the connection', async () => {
    const started = Date.now();
    const res = await fetch(`http://localhost:${port}/api/resume/extract`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Jane Doe — engineer with a decade of experience across platform teams, infrastructure, and developer tooling at scale.',
        async: true,
      }),
    });
    const elapsed = Date.now() - started;
    // 202 means the provider check passed and the job was accepted; 503 means
    // no model configured in this environment — either way the response must
    // be immediate, never inference-paced
    expect([202, 503]).toContain(res.status);
    expect(elapsed).toBeLessThan(5000);
    if (res.status === 202) {
      const body = await res.json();
      expect(body.jobId).toMatch(/^xj-/);
    }
  });

  it('unknown job ids are honest 404s, not fabricated pending states', async () => {
    const res = await fetch(`http://localhost:${port}/api/resume/extraction-job/xj-fake-id`);
    expect(res.status).toBe(404);
  });
});
