import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../index.mjs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

let server: Server;
let base: string;

beforeAll(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function request(path: string, method = 'GET', data?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  return { response, body: await response.json() };
}

describe('Hiring structure and requisition API', () => {
  it('creates, filters, pages and archives clients without gaps', async () => {
    const prefix = `paging-${Date.now()}-`;
    const created = await request('/api/hiring/clients', 'POST', { name: `${prefix}selected` });
    expect(created.response.status).toBe(201);
    const selectedId = created.body.client.id as string;
    await Promise.all(Array.from({ length: 120 }, (_, index) =>
      request('/api/hiring/clients', 'POST', { name: `${prefix}${String(index).padStart(3, '0')}` })));

    const names: string[] = [];
    let cursor = '';
    do {
      const query = new URLSearchParams({ q: prefix, limit: '37', ...(cursor ? { cursor } : {}) });
      const page = await request(`/api/hiring/clients?${query}`);
      expect(page.response.status).toBe(200);
      names.push(...page.body.items.map((item: { name: string }) => item.name));
      cursor = page.body.nextCursor ?? '';
    } while (cursor);
    expect(names).toHaveLength(121);
    expect(new Set(names).size).toBe(121);

    const archived = await request(`/api/hiring/clients/${selectedId}`, 'PATCH', { archived: true });
    expect(archived.body.client.archivedAt).toBeTruthy();
    const hidden = await request(`/api/hiring/clients?q=${encodeURIComponent(`${prefix}selected`)}`);
    expect(hidden.body.items).toHaveLength(0);
    const visible = await request(`/api/hiring/clients?q=${encodeURIComponent(`${prefix}selected`)}&includeArchived=1`);
    expect(visible.body.items).toHaveLength(1);
  });

  it('returns structured validation and missing-row responses', async () => {
    expect((await request('/api/hiring/clients', 'POST', { name: ' ' })).response.status).toBe(400);
    const missing = await request('/api/hiring/clients/client_does_not_exist', 'PATCH', { name: 'No client' });
    expect(missing.response.status).toBe(404);
    expect(missing.body.code).toBe('not-found');
  });

  it('suggests requirements, bumps JD revision, and rejects an unrelated team', async () => {
    const client = (await request('/api/hiring/clients', 'POST', { name: `JD Client ${Date.now()}` })).body.client;
    const project = (await request('/api/hiring/projects', 'POST', { clientId: client.id, name: 'Project A' })).body.project;
    const otherProject = (await request('/api/hiring/projects', 'POST', { clientId: client.id, name: 'Project B' })).body.project;
    const team = (await request('/api/hiring/teams', 'POST', { projectId: otherProject.id, name: 'Other team' })).body.team;
    const created = await request('/api/hiring/requisitions', 'POST', {
      projectId: project.id,
      title: 'Platform Engineer',
      jdText: 'Platform Engineer\nRequired: React and Kafka\nNice to have: Terraform',
    });
    expect(created.response.status).toBe(201);
    expect(created.body.suggested).toBe(true);
    expect(created.body.requisition.requirements).toEqual([
      { skill: 'react', level: 'must' },
      { skill: 'kafka', level: 'must' },
      { skill: 'terraform', level: 'nice' },
    ]);
    const reqId = created.body.requisition.id;
    const changed = await request(`/api/hiring/requisitions/${reqId}`, 'PATCH', {
      requirements: [{ skill: 'React', level: 'must' }],
    });
    expect(changed.body.requisition.revision).toBe(2);
    const invalid = await request(`/api/hiring/requisitions/${reqId}`, 'PATCH', { teamId: team.id });
    expect(invalid.response.status).toBe(400);
  });
});
