import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// the module keeps inbox state in module-level memory + a disk store keyed by
// ORBIT_DATA_DIR — each test resets modules so state does not leak between cases
async function freshModule(): Promise<any> {
  vi.resetModules();
  return await import('./tempEmail.mjs');
}

function useTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temp-email-caps-'));
  process.env.ORBIT_DATA_DIR = dir;
  return dir;
}

// create an inbox without touching the mail.tm network: seed the disk store
// directly, exactly as loadStore expects, then let the module pick it up
function seedInbox(id: string, address: string, messageCount = 0) {
  const file = path.join(process.env.ORBIT_DATA_DIR as string, 'temp-emails.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const existing = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  existing.push({
    id,
    address,
    provider: 'local-test-inbox',
    createdAt: new Date().toISOString(),
    localMessages: Array.from({ length: messageCount }, (_, i) => ({ id: `${id}-m${i}`, subject: 's', body: 'b', receivedAt: new Date().toISOString() })),
  });
  fs.writeFileSync(file, JSON.stringify(existing));
}

describe('temp inbox caps', () => {
  afterEach(() => {
    delete process.env.ORBIT_DATA_DIR;
  });

  it('trims message history to the per-inbox cap on delivery', async () => {
    useTempDir();
    seedInbox('inbox-cap', 'captest@temp.resume-scan.local', 105);
    const mod = await freshModule();
    mod.deliverLocalTestMessage('captest@temp.resume-scan.local', { subject: 'new', body: 'x' });
    const inbox = mod.getTempInbox('inbox-cap');
    expect(inbox.localMessages.length).toBeLessThanOrEqual(100);
    // the newest message survives — trimming drops the oldest
    expect(inbox.localMessages.at(-1).subject).toBe('new');
  });

  it('truncates oversized message bodies at delivery', async () => {
    useTempDir();
    seedInbox('inbox-big', 'bigtest@temp.resume-scan.local');
    const mod = await freshModule();
    mod.deliverLocalTestMessage('bigtest@temp.resume-scan.local', { subject: 'big', body: 'y'.repeat(30000) });
    const inbox = mod.getTempInbox('inbox-big');
    expect(inbox.localMessages[0].body.length).toBeLessThan(21000);
    expect(inbox.localMessages[0].body).toContain('truncated');
  });

  it('evicts the oldest inboxes beyond the inbox-count cap', async () => {
    useTempDir();
    for (let i = 0; i < 205; i += 1) seedInbox(`inbox-${i}`, `user${i}@temp.resume-scan.local`);
    const mod = await freshModule();
    mod.deliverLocalTestMessage('user204@temp.resume-scan.local', { subject: 'trigger', body: 'x' });
    const listed = mod.listTempInboxes();
    expect(listed.length).toBeLessThanOrEqual(200);
    // newest inboxes survive eviction
    expect(listed.some((i: any) => i.id === 'inbox-204')).toBe(true);
  });
});
