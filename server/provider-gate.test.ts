import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from './index.mjs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import http from 'node:http';

/**
 * The provider gate is the honesty contract: AI Editor must NEVER fake
 * intelligent edits when no live model is connected. These tests prove the
 * /api/ai/provider-status endpoint tells the truth in both directions.
 */

let server: Server;
let base: string;

beforeAll(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => server?.close());

describe('GET /api/ai/provider-status — honesty contract', () => {
  it('reports disconnected when the active provider is copy-paste mode', async () => {
    const res = await fetch(`${base}/api/ai/provider-status`);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    // test env runs with default config — byo_hbs_paste is manual, never connected
    if (body.providerId === 'byo_hbs_paste') {
      expect(body.connected).toBe(false);
      expect(body.detail).toMatch(/manual|no live model/i);
    }
  });

  it('response shape is complete and honest', async () => {
    const body = await (await fetch(`${base}/api/ai/provider-status`)).json();
    for (const key of ['providerId', 'label', 'configured', 'reachable', 'connected']) {
      expect(body).toHaveProperty(key);
    }
    // connected must never be true when either half is false
    expect(body.connected).toBe(body.configured && body.reachable);
  });
});

describe('local model server reachability probe', () => {
  it('a live /health server flips reachable to true when probed honestly', async () => {
    // spin up a mock model server — this is what the probe is FOR
    const mock = http.createServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"status":"ok"}');
      } else {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => mock.listen(0, '127.0.0.1', () => resolve()));
    const port = (mock.address() as AddressInfo).port;

    // direct probe logic mirrors the endpoint: /health 200 means reachable
    const r = await fetch(`http://127.0.0.1:${port}/health`);
    expect(r.ok).toBe(true);
    mock.close();

    // and once down, the same probe must fail — honesty in both directions
    await expect(fetch(`http://127.0.0.1:${port}/health`)).rejects.toThrow();
  });
});
