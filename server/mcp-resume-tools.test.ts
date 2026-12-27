import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createApp } from './index.mjs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// The session-scoped MCP registry is the ONLY path through which AI edits a
// resume. These tests prove: strict per-session isolation (two concurrent
// sessions never share undo/redo state), optimistic-concurrency revision
// checking, JSON-RPC MCP compliance, Zod validation, and the deterministic
// offline router.

describe('session-scoped MCP resume tools', () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const app = await createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 20000);

  afterAll(async () => {
    await new Promise((r) => server.close(r));
  });

  const copilot = async (body: Record<string, unknown>) => {
    const res = await fetch(`${base}/api/ai/resume-copilot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };

  const mcp = async (method: string, params: Record<string, unknown> = {}, id = 1) => {
    const res = await fetch(`${base}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    return { status: res.status, json: await res.json() };
  };

  it('JSON-RPC initialize + tools/list expose the full registry', async () => {
    const init = await mcp('initialize');
    expect(init.json.result.serverInfo.name).toBe('resume-scan-resume-tools');

    const list = await mcp('tools/list');
    const names = list.json.result.tools.map((t: { name: string }) => t.name);
    for (const required of ['set_resume_theme', 'update_layout', 'add_or_edit_experience', 'add_skill_with_evidence', 'polish_bullets_grounded', 'toggle_ats_photo', 'autofit_single_page']) {
      expect(names).toContain(required);
    }
  });

  it('isolates revisions and undo stacks across two concurrent sessionIds', async () => {
    const a = { sessionId: `iso-a-${Date.now()}`, profileId: 'p1' };
    const b = { sessionId: `iso-b-${Date.now()}`, profileId: 'p1' };

    // Session A applies two changes.
    const r1 = await copilot({ ...a, message: 'change accent color to emerald' });
    expect(r1.json.ok).toBe(true);
    expect(r1.json.results[0].patch.design.accentColor).toBe('#047857');
    const r2 = await copilot({ ...a, message: 'switch to serif font' });
    expect(r2.json.ok).toBe(true);

    // Session B is untouched — still at revision 0, so its first undo is a no-op.
    const ub = await copilot({ ...b, message: 'undo' });
    expect(ub.json.results[0].noOp).toBe(true);

    // Session A CAN undo — proving its stack is intact and independent.
    const ua = await copilot({ ...a, message: 'undo' });
    expect(ua.json.results[0].noOp).toBeUndefined();
    expect(ua.json.results[0].summary).toContain('Undid');
  });

  it('same profileId under different sessionIds never shares state', async () => {
    const baseSession = { profileId: 'shared-profile' };
    const r1 = await copilot({ ...baseSession, sessionId: `x-${Date.now()}`, message: 'change accent color to navy' });
    expect(r1.json.results[0].revision).toBe(1);
    // A second brand-new session on the SAME profile starts at revision 1 too
    // (its own independent counter) — revision counters are per-session.
    const r2 = await copilot({ ...baseSession, sessionId: `y-${Date.now()}`, message: 'change accent color to teal' });
    expect(r2.json.results[0].revision).toBe(1);
  });

  it('rejects stale expectedRevision with 409 instead of clobbering', async () => {
    const s = { sessionId: `rev-${Date.now()}`, profileId: 'p1' };
    await copilot({ ...s, message: 'change accent color to emerald' });
    const stale = await copilot({ ...s, expectedRevision: 0, message: 'change accent color to teal' });
    expect(stale.status).toBe(409);
    expect(stale.json.error).toBe('revision conflict');
  });

  it('validates tool arguments with Zod — bad hex rejected', async () => {
    const res = await mcp('tools/call', {
      name: 'set_resume_theme',
      arguments: { accentColor: 'emerald' },
      sessionId: `val-${Date.now()}`,
      profileId: 'p1',
    });
    expect(res.json.error).toBeTruthy();
    expect(res.json.error.message).toContain('invalid arguments');
  });

  it('MCP tools/call executes and returns summary content', async () => {
    const res = await mcp('tools/call', {
      name: 'update_layout',
      arguments: { columns: 'two' },
      sessionId: `mcp-${Date.now()}`,
      profileId: 'p1',
    });
    expect(res.json.error).toBeUndefined();
    expect(res.json.result.data.patch.design.columns).toBe('two');
    expect(res.json.result.content[0].text).toContain('Updated layout');
  });

  it('unknown MCP methods get a JSON-RPC method-not-found error', async () => {
    const res = await mcp('resources/read');
    expect(res.json.error.code).toBe(-32601);
  });

  it('local router handles compound commands deterministically', async () => {
    const res = await copilot({
      sessionId: `compound-${Date.now()}`,
      profileId: 'p1',
      message: 'Change accent color to Emerald and font to Serif',
    });
    expect(res.json.ok).toBe(true);
    expect(res.json.engine).toBe('local-router');
    const patches = res.json.results.map((r: { patch: { design?: Record<string, unknown> } }) => r.patch.design ?? {});
    const merged = Object.assign({}, ...patches);
    expect(merged.accentColor).toBe('#047857');
    expect(merged.headingFontFamily).toBeTruthy();
  });

  it('gibberish honestly reports no-understanding — never invents edits', async () => {
    // Pin the zero-cost paste-back provider so the deterministic no-understanding
    // path is exercised without network — with a live LLM the same message is
    // legitimately interpreted by the model instead.
    const prev = process.env.ORBITAPPLY_LLM_PROVIDER;
    process.env.ORBITAPPLY_LLM_PROVIDER = 'byo_hbs_paste';
    try {
      const res = await copilot({
        sessionId: `gib-${Date.now()}`,
        profileId: 'p1',
        message: 'xyzzy foobarbaz quantum banana',
      });
      expect(res.json.results).toEqual([]);
      expect(res.json.message).toContain('restyle');
    } finally {
      if (prev === undefined) delete process.env.ORBITAPPLY_LLM_PROVIDER;
      else process.env.ORBITAPPLY_LLM_PROVIDER = prev;
    }
  });

  it('requires sessionId and profileId — no anonymous mutation', async () => {
    const res = await copilot({ message: 'change accent color to emerald' });
    expect(res.status).toBe(400);
  });
});
