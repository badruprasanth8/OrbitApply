import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error — plain-JS ESM module without type declarations
import {
  ServiceManager,
  detectModelRuntime,
  aggregateTrayStatus,
  createRingLog,
  probeHttp,
} from '../electron/serviceManager.mjs';

type ExecResult = { code: number; stdout: string; stderr: string };

function fakeExecTable(table: Record<string, ExecResult | Error>) {
  return async (cmd: string, args: string[] = []) => {
    const key = `${cmd} ${args.join(' ')}`.trim();
    for (const [k, v] of Object.entries(table)) {
      if (key.startsWith(k)) {
        if (v instanceof Error) throw v;
        return v;
      }
    }
    return { code: 1, stdout: '', stderr: 'unknown command' };
  };
}

function okFetch(responders: Record<string, { ok: boolean; body?: unknown }>) {
  return async (url: string) => {
    for (const [frag, r] of Object.entries(responders)) {
      if (url.includes(frag)) {
        return {
          ok: r.ok,
          status: r.ok ? 200 : 500,
          json: async () => r.body ?? {},
        } as unknown as Response;
      }
    }
    throw new Error('connection refused');
  };
}

function fakeChild() {
  const handlers: Record<string, Array<(...a: unknown[]) => void>> = {};
  return {
    pid: 4321,
    killed: false,
    stdout: { on: (ev: string, fn: (...a: unknown[]) => void) => { (handlers[`stdout:${ev}`] ??= []).push(fn); } },
    stderr: { on: (ev: string, fn: (...a: unknown[]) => void) => { (handlers[`stderr:${ev}`] ??= []).push(fn); } },
    on: (ev: string, fn: (...a: unknown[]) => void) => { (handlers[ev] ??= []).push(fn); },
    emit(ev: string, ...args: unknown[]) { (handlers[ev] ?? []).forEach((f) => f(...args)); },
    kill() { this.killed = true; this.emit('exit', 0); },
  };
}

describe('ring log', () => {
  it('caps at capacity and returns last N lines', () => {
    const log = createRingLog(5);
    for (let i = 0; i < 8; i++) log.push(`line-${i}`);
    expect(log.size).toBe(5);
    expect(log.last(3).map((l: { text: string }) => l.text)).toEqual(['line-5', 'line-6', 'line-7']);
  });
  it('ignores blank lines', () => {
    const log = createRingLog();
    log.push('   ');
    expect(log.size).toBe(0);
  });
});

describe('probeHttp', () => {
  it('true for 2xx, false on network error', async () => {
    expect(await probeHttp(async () => ({ ok: true, status: 200 }) as Response, 'http://x')).toBe(true);
    expect(await probeHttp(async () => { throw new Error('refused'); }, 'http://x')).toBe(false);
  });
});

describe('detectModelRuntime', () => {
  it('prefers docker when daemon answers', async () => {
    const exec = fakeExecTable({
      'docker --version': { code: 0, stdout: 'Docker version 27.0.3', stderr: '' },
      'docker info': { code: 0, stdout: '27.0.3', stderr: '' },
      'ollama --version': { code: 0, stdout: 'ollama version 0.5.1', stderr: '' },
    });
    const r = await detectModelRuntime(exec);
    expect(r.kind).toBe('docker');
  });
  it('falls back to ollama when docker daemon is down', async () => {
    const exec = fakeExecTable({
      'docker --version': { code: 0, stdout: 'Docker version 27.0.3', stderr: '' },
      'docker info': { code: 1, stdout: '', stderr: 'cannot connect to daemon' },
      'ollama --version': { code: 0, stdout: 'ollama version 0.5.1', stderr: '' },
    });
    const r = await detectModelRuntime(exec);
    expect(r.kind).toBe('ollama');
  });
  it('null when neither installed', async () => {
    const exec = fakeExecTable({
      'docker --version': new Error('ENOENT'),
      'ollama --version': new Error('ENOENT'),
    });
    const r = await detectModelRuntime(exec);
    expect(r.kind).toBeNull();
  });
});

describe('aggregateTrayStatus', () => {
  it('red when core down, amber when core ok but model down, green when both up', () => {
    expect(aggregateTrayStatus({ core: 'stopped', model: 'stopped' })).toBe('red');
    expect(aggregateTrayStatus({ core: 'error', model: 'running' })).toBe('red');
    expect(aggregateTrayStatus({ core: 'running', model: 'stopped' })).toBe('amber');
    expect(aggregateTrayStatus({ core: 'running', model: 'error' })).toBe('amber');
    expect(aggregateTrayStatus({ core: 'running', model: 'running' })).toBe('green');
  });
});

describe('ServiceManager state machine', () => {
  function makeManager(overrides: Record<string, unknown> = {}) {
    const child = fakeChild();
    const spawnFn = vi.fn(() => child);
    const deps = {
      spawnFn,
      exec: fakeExecTable({
        'docker --version': { code: 0, stdout: 'Docker version 27', stderr: '' },
        'docker info': { code: 0, stdout: '27', stderr: '' },
        'docker compose': { code: 0, stdout: 'ok', stderr: '' },
      }),
      fetchFn: okFetch({
        '/api/health': { ok: true },
        'localhost:5173': { ok: true },
        '127.0.0.1:8000': { ok: false },
        '/api/extension/status': { ok: true, body: { devices: [{ name: 'chrome', lastSeenAt: new Date().toISOString() }] } },
      }),
      serverEntry: 'server/index.mjs',
      dataDir: '/tmp/orbit-test',
      ...overrides,
    };
    return { mgr: new ServiceManager(deps), child, spawnFn };
  }

  it('core transitions stopped → starting → running when probe healthy', async () => {
    const { mgr } = makeManager();
    expect(mgr.snapshot().services.core.state).toBe('stopped');
    await mgr.startCore();
    expect(mgr.snapshot().services.core.state).toBe('starting');
    await mgr.refresh();
    expect(mgr.snapshot().services.core.state).toBe('running');
  });

  it('spawning core passes ORBIT_DATA_DIR and PORT', async () => {
    const { mgr, spawnFn } = makeManager();
    await mgr.startCore();
    const [, args, opts] = spawnFn.mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }];
    expect(args).toContain('server/index.mjs');
    expect(opts.env.PORT).toBe('4177');
    expect(opts.env.ORBIT_DATA_DIR).toBe('/tmp/orbit-test');
  });

  it('core crash flips state to error via exit handler', async () => {
    const { mgr, child } = makeManager();
    await mgr.startCore();
    await mgr.refresh();
    expect(mgr.snapshot().services.core.state).toBe('running');
    child.emit('exit', 1);
    expect(mgr.snapshot().services.core.state).toBe('error');
    expect(mgr.snapshot().services.core.detail).toContain('exited');
  });

  it('unhealthy probe with no child means stopped, not error', async () => {
    const { mgr } = makeManager({
      fetchFn: okFetch({ '/api/health': { ok: false }, 'localhost:5173': { ok: false } }),
    });
    await mgr.refresh();
    expect(mgr.snapshot().services.core.state).toBe('stopped');
  });

  it('stopCore kills the child and resets state', async () => {
    const { mgr, child } = makeManager();
    await mgr.startCore();
    await mgr.stopCore();
    expect(child.killed).toBe(true);
    const s = mgr.snapshot().services.core;
    expect(s.state).toBe('stopped');
    expect(s.pid).toBeNull();
    expect(s.uptimeSec).toBe(0);
  });

  it('restartCore is stop+start in sequence', async () => {
    const { mgr, spawnFn } = makeManager();
    await mgr.startCore();
    await mgr.restartCore();
    expect(spawnFn).toHaveBeenCalledTimes(2);
  });

  it('crash-loop guard: 3 fast crashes refuse further relaunches until manual restart', async () => {
    // fresh child per spawn — production spawns a distinct process each time,
    // and reusing one emitter would stack exit listeners across iterations
    const children: ReturnType<typeof fakeChild>[] = [];
    const spawnFn = vi.fn(() => { const c = fakeChild(); children.push(c); return c; });
    const { mgr } = makeManager({ spawnFn });
    for (let i = 0; i < 3; i++) {
      await mgr.startCore();
      children[i].emit('exit', 1); // dies instantly — inside the 10s fast-crash window
    }
    expect(spawnFn).toHaveBeenCalledTimes(3);
    await mgr.startCore(); // 4th attempt must be refused
    expect(spawnFn).toHaveBeenCalledTimes(3);
    expect(mgr.snapshot().services.core.detail).toContain('crash loop');
    // manual restart clears the guard
    await mgr.restartCore();
    expect(spawnFn).toHaveBeenCalledTimes(4);
  });

  it('a long-lived core child resets the fast-crash counter', async () => {
    const { mgr, spawnFn, child } = makeManager();
    vi.useFakeTimers();
    try {
      await mgr.startCore();
      vi.advanceTimersByTime(30_000); // survives 30s — not a fast crash
      child.emit('exit', 1);
      await mgr.startCore();
      child.emit('exit', 1); // fast crash #1 only
      await mgr.startCore(); // must still be allowed
      expect(spawnFn).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stale exit of a replaced core does not clobber the replacement', async () => {
    const children: ReturnType<typeof fakeChild>[] = [];
    const spawnFn = vi.fn(() => { const c = fakeChild(); children.push(c); return c; });
    const { mgr } = makeManager({ spawnFn });
    await mgr.startCore();
    // simulate the operator-visible state that triggers replacement: the child
    // is still alive but the core has been marked error (hung/unresponsive)
    (mgr as unknown as { services: { core: { state: string } } }).services.core.state = 'error';
    await mgr.startCore();
    expect(spawnFn).toHaveBeenCalledTimes(2);
    // the old process exits late — must not clear the replacement's reference or state
    children[0].emit('exit', 1);
    await mgr.restartCore(); // kill target must be the replacement, not a null ref
    expect(children[1].killed).toBe(true);
  });

  it('late exit of a superseded long-lived core does not erase newer fast crashes', async () => {
    const children: ReturnType<typeof fakeChild>[] = [];
    const spawnFn = vi.fn(() => { const c = fakeChild(); children.push(c); return c; });
    const { mgr } = makeManager({ spawnFn });
    vi.useFakeTimers();
    try {
      // child A spawns and lives; gets replaced while still alive
      await mgr.startCore();
      vi.advanceTimersByTime(30_000);
      (mgr as unknown as { services: { core: { state: string } } }).services.core.state = 'error';
      await mgr.startCore(); // replacement B — A still lingering
      // B crashes fast twice; THEN A's long-delayed exit event finally arrives
      children[1].emit('exit', 1);
      vi.advanceTimersByTime(100);
      const mgr2state = (mgr as unknown as { services: { core: { state: string } } }).services.core;
      mgr2state.state = 'error';
      await mgr.startCore(); // child C
      children[2].emit('exit', 1);
      // now A's stale slow exit lands — chronological log must not wipe the two fast crashes
      children[0].emit('exit', 0);
      const count = (mgr as unknown as { _fastExitCount: number })._fastExitCount;
      expect(count).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('dev mode never spawns core and reports honestly', async () => {
    const { mgr, spawnFn } = makeManager({ ownsCore: false });
    await mgr.startCore();
    expect(spawnFn).not.toHaveBeenCalled();
    expect(mgr.snapshot().services.core.detail).toContain('dev mode');
  });

  it('model start with docker runtime issues compose up', async () => {
    const execCalls: string[] = [];
    const exec = async (cmd: string, args: string[] = []) => {
      execCalls.push(`${cmd} ${args.join(' ')}`);
      if (args[0] === '--version') return { code: 0, stdout: 'Docker version 27', stderr: '' };
      return { code: 0, stdout: 'ok', stderr: '' };
    };
    const { mgr } = makeManager({ exec });
    await mgr.startModel();
    expect(mgr.snapshot().services.model.state).toBe('starting');
    await new Promise((r) => setTimeout(r, 10));
    expect(execCalls.some((c) => c.includes('compose') && c.includes('model-server') && c.includes('up'))).toBe(true);
  });

  it('model start with no runtime is an honest error, never a silent no-op', async () => {
    const exec = fakeExecTable({
      'docker --version': new Error('ENOENT'),
      'ollama --version': new Error('ENOENT'),
    });
    const { mgr } = makeManager({ exec });
    await mgr.startModel();
    const s = mgr.snapshot().services.model;
    expect(s.state).toBe('error');
    expect(s.detail).toContain('setup guide');
  });

  it('model falls back to spawning ollama serve bound to :8000 when docker absent', async () => {
    const exec = fakeExecTable({
      'docker --version': new Error('ENOENT'),
      'ollama --version': { code: 0, stdout: 'ollama 0.5.1', stderr: '' },
    });
    const { mgr, spawnFn } = makeManager({ exec });
    await mgr.startModel();
    const ollamaCall = (spawnFn.mock.calls as unknown as Array<[string, string[], { env: Record<string, string> }]>)
      .find(([cmd]) => cmd === 'ollama');
    expect(ollamaCall).toBeTruthy();
    expect(ollamaCall![1]).toContain('serve');
    expect(ollamaCall![2].env.OLLAMA_HOST).toBe('0.0.0.0:8000');
  });

  it('stopModel with docker runtime issues compose stop', async () => {
    const execCalls: string[] = [];
    const exec = async (cmd: string, args: string[] = []) => {
      execCalls.push(`${cmd} ${args.join(' ')}`);
      return { code: 0, stdout: args[0] === '--version' ? 'Docker version 27' : 'ok', stderr: '' };
    };
    const { mgr } = makeManager({ exec });
    await mgr.startModel();
    await mgr.stopModel();
    expect(execCalls.some((c) => c.includes('stop model-server'))).toBe(true);
    expect(mgr.snapshot().services.model.state).toBe('stopped');
  });

  it('bridge reflects paired devices with active tab count', async () => {
    const { mgr } = makeManager();
    await mgr.refresh();
    const b = mgr.snapshot().services.bridge;
    expect(b.state).toBe('running');
    expect(b.detail).toMatch(/Paired \(1 active tab\)/);
  });

  it('bridge shows Not Paired when no devices', async () => {
    const { mgr } = makeManager({
      fetchFn: okFetch({
        '/api/health': { ok: true },
        'localhost:5173': { ok: true },
        '/api/extension/status': { ok: true, body: { devices: [] } },
      }),
    });
    await mgr.refresh();
    expect(mgr.snapshot().services.bridge.detail).toBe('Not Paired');
  });

  it('tray aggregate is amber with core up but model down, green when model up', async () => {
    const { mgr } = makeManager();
    await mgr.refresh();
    expect(mgr.snapshot().tray).toBe('amber'); // model probe false in default fixture
    const { mgr: mgr2 } = makeManager({
      fetchFn: okFetch({
        '/api/health': { ok: true },
        'localhost:5173': { ok: true },
        '127.0.0.1:8000': { ok: true },
        '/api/extension/status': { ok: true, body: { devices: [] } },
      }),
    });
    await mgr2.refresh();
    expect(mgr2.snapshot().tray).toBe('green');
  });

  it('shutdown never throws even when children misbehave', async () => {
    const { mgr, child } = makeManager();
    await mgr.startCore();
    child.kill = () => { throw new Error('boom'); };
    await expect(mgr.shutdown()).resolves.toBeUndefined();
  });

  it('log ring captures child stdout lines for the log drawer', async () => {
    const { mgr, child } = makeManager();
    await mgr.startCore();
    child.emit('stdout:data', 'booting\nlistening on 4177\n');
    const lines = mgr.logsFor('core').map((l: { text: string }) => l.text);
    expect(lines).toContain('booting');
    expect(lines).toContain('listening on 4177');
  });
});

describe('multi-runtime detection', () => {
  it('prefers a running LM Studio server over everything spawnable', async () => {
    const exec = fakeExecTable({
      'docker --version': { code: 0, stdout: 'Docker version 27.0.3', stderr: '' },
      'docker info': { code: 0, stdout: '27.0.3', stderr: '' },
      'ollama --version': { code: 0, stdout: 'ollama version 0.5.1', stderr: '' },
    });
    const fetchFn = okFetch({
      '127.0.0.1:1234/v1/models': { ok: true, body: { data: [{ id: 'qwen2.5-1.5b-instruct' }] } },
    });
    const r = await detectModelRuntime(exec, fetchFn);
    expect(r.kind).toBe('lmstudio');
    expect(r.available).toContain('lmstudio');
    expect(r.available).toContain('docker');
    expect(r.lmstudioModel).toBe('qwen2.5-1.5b-instruct');
  });
  it('detects an already-running ollama on 11434 as connect-only', async () => {
    const exec = fakeExecTable({
      'ollama --version': { code: 0, stdout: 'ollama version 0.5.1', stderr: '' },
    });
    const fetchFn = okFetch({
      '127.0.0.1:11434/api/tags': { ok: true, body: { models: [{ name: 'qwen2.5:1.5b' }] } },
    });
    const r = await detectModelRuntime(exec, fetchFn);
    expect(r.kind).toBe('ollama-running');
    expect(r.available).not.toContain('ollama');
  });
  it('exposes available runtimes in the snapshot for the picker', async () => {
    const exec = fakeExecTable({
      'ollama --version': { code: 0, stdout: 'ollama version 0.5.1', stderr: '' },
    });
    const mgr = new ServiceManager({ exec, fetchFn: okFetch({}) });
    await mgr.detectRuntime(true);
    const snap = mgr.snapshot();
    expect(snap.modelRuntimes.probed).toBe(true);
    expect(snap.modelRuntimes.available.map((a: { kind: string }) => a.kind)).toEqual(['ollama']);
  });
});

describe('runtime selection', () => {
  it('persists the selection and rejects unknown kinds', async () => {
    const exec = fakeExecTable({});
    const dir = mkdtempSync(join(tmpdir(), 'rs-runtime-test-'));
    const mgr = new ServiceManager({
      exec,
      fetchFn: okFetch({}),
      settingsFile: join(dir, 'runtime.json'),
    });
    await mgr.setModelRuntime('bogus');
    expect(mgr.activeRuntimeKind()).toBeFalsy();
    await mgr.setModelRuntime('lmstudio');
    expect(mgr.activeRuntimeKind()).toBe('lmstudio');
    // round-trip: a fresh manager over the same file sees the persisted pick
    const mgr2 = new ServiceManager({ exec, fetchFn: okFetch({}), settingsFile: join(dir, 'runtime.json') });
    expect(mgr2.activeRuntimeKind()).toBe('lmstudio');
    // inherited prototype keys must not validate as runtime ids
    await mgr.setModelRuntime('constructor');
    expect(mgr.activeRuntimeKind()).toBe('lmstudio');
  });
  it('pins core env at the active runtime endpoint', async () => {
    const mgr = new ServiceManager({ exec: fakeExecTable({}), fetchFn: okFetch({}) });
    await mgr.setModelRuntime('lmstudio');
    const env = mgr._llmEnvForCore();
    expect(env.RESUMESCAN_LLM_PROVIDER).toBe('local_model_server');
    expect(env.RESUMESCAN_LLM_BASE_URL).toBe('http://127.0.0.1:1234');
    await mgr.setModelRuntime('ollama');
    expect(mgr._llmEnvForCore().RESUMESCAN_LLM_BASE_URL).toBe('http://127.0.0.1:8000');
    await mgr.setModelRuntime('ollama-running');
    expect(mgr._llmEnvForCore().RESUMESCAN_LLM_BASE_URL).toBe('http://127.0.0.1:11434');
  });
  it('lmstudio start is connect-only — never spawns, never kills', async () => {
    const spawned: string[] = [];
    const mgr = new ServiceManager({
      exec: fakeExecTable({}),
      fetchFn: okFetch({ '127.0.0.1:1234': { ok: true, body: { data: [{ id: 'm' }] } } }),
      spawnFn: (cmd: string) => { spawned.push(cmd); return fakeChild(); },
    });
    await mgr.setModelRuntime('lmstudio');
    const snap = await mgr.startModel();
    expect(snap.services.model.state).toBe('running');
    expect(spawned.length).toBe(0);
  });
  it('lmstudio start errors honestly when the server is not serving', async () => {
    const mgr = new ServiceManager({
      exec: fakeExecTable({}),
      fetchFn: async () => { throw new Error('refused'); },
      spawnFn: () => fakeChild(),
    });
    await mgr.setModelRuntime('lmstudio');
    const snap = await mgr.startModel();
    expect(snap.services.model.state).toBe('error');
    expect(snap.services.model.detail).toMatch(/LM Studio/);
  });
  it('model health probes follow the selected runtime port', async () => {
    const probed: string[] = [];
    const baseFetch = okFetch({
      '127.0.0.1:4177/api/health': { ok: true },
      'localhost:5173': { ok: true },
      '127.0.0.1:1234': { ok: true, body: { data: [{ id: 'loaded-model' }] } },
    });
    const mgr = new ServiceManager({
      exec: fakeExecTable({}),
      fetchFn: async (url: string) => { probed.push(url); return baseFetch(url); },
    });
    await mgr.setModelRuntime('lmstudio');
    await mgr.refresh();
    expect(probed.some((u) => u.includes('127.0.0.1:1234'))).toBe(true);
    expect(mgr.snapshot().services.model.state).toBe('running');
  });
});

describe('runtime-switch consistency (review round 1)', () => {
  it('switching runtimes restarts a running core so inference follows', async () => {
    const child = fakeChild();
    const mgr = new ServiceManager({
      exec: fakeExecTable({ 'ollama --version': { code: 0, stdout: 'ollama 0.5.1', stderr: '' } }),
      fetchFn: okFetch({ '127.0.0.1:4177/api/health': { ok: true } }),
      spawnFn: () => child,
      serverEntry: '/fake/server.mjs',
    });
    await mgr.startCore();
    let restarts = 0;
    const orig = mgr.restartCore.bind(mgr);
    mgr.restartCore = async () => { restarts += 1; return orig(); };
    await mgr.setModelRuntime('lmstudio');
    expect(restarts).toBe(1);
  });
  it('stopModel tears down docker based on what was started, not what is now selected', async () => {
    const execCalls: string[] = [];
    const exec = async (cmd: string, args: string[] = []) => {
      execCalls.push(`${cmd} ${args.join(' ')}`);
      if (`${cmd} ${args[0]}` === 'docker --version') return { code: 0, stdout: 'Docker version 27', stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    };
    const mgr = new ServiceManager({ exec, fetchFn: okFetch({}), spawnFn: () => fakeChild() });
    await mgr.setModelRuntime('docker');
    execCalls.length = 0;
    await mgr.startModel();
    // user switches away — the container the tray started must still be stopped
    await mgr.setModelRuntime('lmstudio');
    expect(execCalls.some((c) => c.startsWith('docker compose stop'))).toBe(true);
  });
});

describe('review round 2 fixes', () => {
  it('a cloud provider chosen in Settings is not overridden by runtime pinning', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rs-cfg-test-'));
    mkdirSync(join(dir, 'server'), { recursive: true });
    writeFileSync(join(dir, 'resume-scan.config.toml'), '[llm]\nactive_provider = "openai"\n');
    const mgr = new ServiceManager({
      exec: fakeExecTable({ 'ollama --version': { code: 0, stdout: 'ollama 0.5.1', stderr: '' } }),
      fetchFn: okFetch({}),
      serverEntry: join(dir, 'server', 'index.mjs'),
    });
    await mgr.setModelRuntime('ollama');
    expect(mgr._llmEnvForCore()).toEqual({});
  });
  it('local_model_server in Settings still gets pinned', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rs-cfg-test-'));
    mkdirSync(join(dir, 'server'), { recursive: true });
    writeFileSync(join(dir, 'resume-scan.config.toml'), '[llm]\nactive_provider = "local_model_server"\n');
    const mgr = new ServiceManager({
      exec: fakeExecTable({}),
      fetchFn: okFetch({}),
      serverEntry: join(dir, 'server', 'index.mjs'),
    });
    await mgr.setModelRuntime('ollama');
    expect(mgr._llmEnvForCore().RESUMESCAN_LLM_PROVIDER).toBe('local_model_server');
  });
  it('Stop All during runtime detection prevents the core spawn', async () => {
    let spawned = 0;
    const mgr = new ServiceManager({
      exec: fakeExecTable({}),
      fetchFn: okFetch({}),
      spawnFn: () => { spawned += 1; return fakeChild(); },
      serverEntry: '/fake/server.mjs',
    });
    const start = mgr.startCore();
    await mgr.stopCore(); // lands while detection is in flight
    await start;
    expect(spawned).toBe(0);
    expect(mgr.snapshot().services.core.state).toBe('stopped');
  });
  it('lmstudio model id refreshes across core starts', async () => {
    let served = 'model-a';
    const dynamicFetch = async (url: string) => {
      if (url.includes('1234/v1/models')) return { ok: true, status: 200, json: async () => ({ data: [{ id: served }] }) } as unknown as Response;
      throw new Error('refused');
    };
    const mgr = new ServiceManager({ exec: fakeExecTable({}), fetchFn: dynamicFetch, serverEntry: '/fake/server.mjs' });
    await mgr.setModelRuntime('lmstudio');
    await mgr.detectRuntime(true);
    expect(mgr._llmEnvForCore().RESUMESCAN_LLM_MODEL).toBe('model-a');
    served = 'model-b';
    await mgr.detectRuntime(true);
    expect(mgr._llmEnvForCore().RESUMESCAN_LLM_MODEL).toBe('model-b');
  });
});

describe('configurable backend port', () => {
  it('validates, persists, and round-trips the port override', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rs-port-test-'));
    const mgr = new ServiceManager({ exec: fakeExecTable({}), fetchFn: okFetch({}), portsFile: join(dir, 'ports.json') });
    await mgr.setBackendPort(80); // too low — rejected
    expect(mgr.backendUrl()).toBe('http://127.0.0.1:4177');
    await mgr.setBackendPort(4277);
    expect(mgr.backendUrl()).toBe('http://127.0.0.1:4277');
    const mgr2 = new ServiceManager({ exec: fakeExecTable({}), fetchFn: okFetch({}), portsFile: join(dir, 'ports.json') });
    expect(mgr2.backendUrl()).toBe('http://127.0.0.1:4277');
    await mgr2.setBackendPort(null); // reset
    expect(mgr2.backendUrl()).toBe('http://127.0.0.1:4177');
  });
  it('health probes follow the overridden port', async () => {
    const probed: string[] = [];
    const base = okFetch({ '127.0.0.1:4299/api/health': { ok: true }, 'localhost:5173': { ok: true } });
    const dir = mkdtempSync(join(tmpdir(), 'rs-port-test-'));
    const mgr = new ServiceManager({
      exec: fakeExecTable({}),
      fetchFn: async (url: string) => { probed.push(url); return base(url); },
      portsFile: join(dir, 'ports.json'),
    });
    await mgr.setBackendPort(4299);
    await mgr.refresh();
    expect(probed.some((u) => u.includes('4299/api/health'))).toBe(true);
    expect(mgr.snapshot().services.core.state).toBe('running');
    expect(mgr.snapshot().backendPort).toBe(4299);
    expect(mgr.snapshot().backendPortCustom).toBe(true);
  });
  it('changing the port restarts a running core', async () => {
    const mgr = new ServiceManager({
      exec: fakeExecTable({}),
      fetchFn: okFetch({ '127.0.0.1:4177/api/health': { ok: true } }),
      spawnFn: () => fakeChild(),
      serverEntry: '/fake/server.mjs',
    });
    await mgr.startCore();
    let restarts = 0;
    const orig = mgr.restartCore.bind(mgr);
    mgr.restartCore = async () => { restarts += 1; return orig(); };
    await mgr.setBackendPort(4277);
    expect(restarts).toBe(1);
  });
});

describe('port override edge cases (review round 1)', () => {
  it('clearing the override returns to 4177 even when booted with an override baked into deps', async () => {
    // reproduces the launch-with-saved-override path: main.cjs constructs
    // backendBaseUrl from the persisted port, so the dep string itself
    // carries a non-default port
    const dir = mkdtempSync(join(tmpdir(), 'rs-port-test-'));
    const portsFile = join(dir, 'ports.json');
    writeFileSync(portsFile, JSON.stringify({ backendPort: 4299 }));
    const mgr = new ServiceManager({
      exec: fakeExecTable({}),
      fetchFn: okFetch({}),
      backendBaseUrl: 'http://127.0.0.1:4299', // baked at boot
      portsFile,
    });
    expect(mgr.backendUrl()).toBe('http://127.0.0.1:4299'); // persisted override wins
    await mgr.setBackendPort(null); // user clears the override
    expect(mgr.backendUrl()).toBe('http://127.0.0.1:4177'); // default, not the boot-time dep port
  });
  it('without a portsFile the dep base URL is respected as-is', async () => {
    const mgr = new ServiceManager({
      exec: fakeExecTable({}),
      fetchFn: okFetch({}),
      backendBaseUrl: 'http://127.0.0.1:9090',
    });
    expect(mgr.backendUrl()).toBe('http://127.0.0.1:9090');
  });
});
