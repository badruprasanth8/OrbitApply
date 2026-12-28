/**
 * resume-scan Service Manager — pure, dependency-injected service lifecycle
 * logic for the System Tray Control Center. No electron imports: every
 * platform interaction (spawn, exec, fetch, timers) is injected so vitest
 * can drive the full state machine with fakes.
 *
 * Services:
 *   core      — backend engine + SQLite (:4177). Spawned child in packaged
 *               mode; probe-only in dev mode (concurrently owns it).
 *   workspace — the UI surface (:5173 dev / embedded in core for prod).
 *               Probe-only — it is never a separate child we spawn.
 *   model     — local AI inference (:8000). Auto-detects Docker Desktop
 *               (compose `model-server`) or a host `ollama` binary.
 *   bridge    — browser extension pairing state. Probe-only, derived from
 *               the backend's /api/extension/status.
 *
 * States per service: 'stopped' | 'starting' | 'running' | 'error'
 * Aggregate tray status:
 *   green — core running and every enabled service healthy
 *   amber — core running, but the optional model service is not healthy
 *   red   — core not running (error or stopped)
 */

export const SERVICE_KEYS = ['core', 'workspace', 'model', 'bridge'];

export function createRingLog(capacity = 100) {
  const lines = [];
  return {
    push(line) {
      const text = String(line ?? '').replace(/\s+$/, '');
      if (!text) return;
      lines.push({ at: new Date().toISOString(), text });
      if (lines.length > capacity) lines.splice(0, lines.length - capacity);
    },
    last(n = capacity) {
      return lines.slice(-n);
    },
    get size() {
      return lines.length;
    },
  };
}

/**
 * Probe a URL with a timeout. Returns true when the endpoint answers with
 * any 2xx/3xx within the timeout — the service is alive even if the exact
 * payload shape varies across versions.
 */
export async function probeHttp(fetchFn, url, timeoutMs = 2500) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchFn(url, { signal: ctrl.signal });
      return res.ok || (res.status >= 200 && res.status < 400);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

/**
 * Detect which local runtime can serve the AI model on :8000.
 *   exec(cmd, args) → Promise<{code, stdout, stderr}>
 * Returns { kind: 'docker' | 'ollama' | null, dockerVersion?, ollamaVersion? }
 */
export async function detectModelRuntime(exec) {
  let dockerVersion = null;
  let ollamaVersion = null;
  try {
    const r = await exec('docker', ['--version']);
    if (r.code === 0 && /docker/i.test(r.stdout)) dockerVersion = r.stdout.trim();
  } catch { /* not installed */ }
  if (dockerVersion) {
    // Docker Desktop installed — but the daemon must actually answer.
    try {
      const info = await exec('docker', ['info', '--format', '{{.ServerVersion}}']);
      if (info.code !== 0) dockerVersion = null; // installed but daemon down
    } catch {
      dockerVersion = null;
    }
  }
  try {
    const r = await exec('ollama', ['--version']);
    if (r.code === 0) ollamaVersion = (r.stdout || 'ollama').trim() || 'ollama';
  } catch { /* not installed */ }
  if (dockerVersion) return { kind: 'docker', dockerVersion, ollamaVersion };
  if (ollamaVersion) return { kind: 'ollama', dockerVersion, ollamaVersion };
  return { kind: null, dockerVersion, ollamaVersion };
}

export function aggregateTrayStatus(states) {
  // states: { core, workspace, model, bridge } — bridge never affects the light.
  if (states.core !== 'running') return 'red';
  if (states.model !== 'running') return 'amber';
  return 'green';
}

export class ServiceManager {
  /**
   * @param {object} deps
   *   spawnFn(cmd, args, opts) → child proc-ish {pid, kill(), on(), stdout?, stderr?}
   *   exec(cmd, args) → Promise<{code, stdout, stderr}>
   *   fetchFn(url, opts) — probe HTTP
   *   backendBaseUrl — e.g. http://127.0.0.1:4177
   *   workspaceUrl — e.g. http://localhost:5173 (dev) or backend base (prod)
   *   modelBaseUrl — e.g. http://127.0.0.1:8000
   *   composeDir — repo root holding docker-compose.yml
   *   serverEntry — path to server/index.mjs for spawning core
   *   dataDir — ORBIT_DATA_DIR for the spawned core child
   *   nodeBin — executable used to run the server entry
   *   ownsCore — false in dev mode: probe-only, never spawn/kill
   */
  constructor(deps = {}) {
    this.deps = {
      spawnFn: deps.spawnFn ?? null,
      exec: deps.exec ?? (async () => ({ code: 1, stdout: '', stderr: 'exec-unavailable' })),
      fetchFn: deps.fetchFn ?? globalThis.fetch?.bind(globalThis),
      backendBaseUrl: deps.backendBaseUrl ?? 'http://127.0.0.1:4177',
      workspaceUrl: deps.workspaceUrl ?? 'http://localhost:5173',
      modelBaseUrl: deps.modelBaseUrl ?? 'http://127.0.0.1:8000',
      composeDir: deps.composeDir ?? process.cwd(),
      serverEntry: deps.serverEntry ?? null,
      dataDir: deps.dataDir ?? null,
      nodeBin: deps.nodeBin ?? process.execPath,
      ownsCore: deps.ownsCore !== false,
      env: deps.env ?? process.env,
    };
    this.services = {
      core: { key: 'core', label: 'Core Engine & Database', state: 'stopped', pid: null, startedAt: null, detail: '', log: createRingLog() },
      workspace: { key: 'workspace', label: 'Workspace UI', state: 'stopped', pid: null, startedAt: null, detail: '', log: createRingLog() },
      model: { key: 'model', label: 'Local AI Model Server', state: 'stopped', pid: null, startedAt: null, detail: '', log: createRingLog(), runtime: null },
      bridge: { key: 'bridge', label: 'Browser Extension Bridge', state: 'stopped', pid: null, startedAt: null, detail: '', log: createRingLog() },
    };
    this._coreChild = null;
    this._ollamaChild = null;
    this._modelRuntime = undefined; // undefined = not yet probed
  }

  snapshot() {
    const out = {};
    for (const key of SERVICE_KEYS) {
      const s = this.services[key];
      out[key] = {
        key,
        label: s.label,
        state: s.state,
        pid: s.pid,
        startedAt: s.startedAt,
        uptimeSec: s.startedAt ? Math.max(0, Math.floor((Date.now() - s.startedAt) / 1000)) : 0,
        detail: s.detail,
        runtime: s.runtime ?? undefined,
      };
    }
    return { services: out, tray: aggregateTrayStatus({ core: out.core.state, model: out.model.state }) };
  }

  logsFor(key, n = 100) {
    return this.services[key]?.log.last(n) ?? [];
  }

  /** Re-probe every service once. Safe to call on a 3s interval. */
  async refresh() {
    const { fetchFn, backendBaseUrl, workspaceUrl, modelBaseUrl } = this.deps;
    // core
    const coreOk = await probeHttp(fetchFn, `${backendBaseUrl}/api/health`);
    const core = this.services.core;
    if (coreOk) {
      if (core.state !== 'running') {
        core.state = 'running';
        if (!core.startedAt) core.startedAt = Date.now();
      }
      core.detail = 'SQLite WAL · healthy';
    } else {
      core.state = core.state === 'starting' ? 'starting' : (this._coreChild || core.state === 'running' ? 'error' : 'stopped');
      core.detail = core.state === 'error' ? 'not answering /api/health' : '';
      if (core.state !== 'running') core.startedAt = this._coreChild ? core.startedAt : null;
    }
    // workspace
    const wsOk = await probeHttp(fetchFn, workspaceUrl);
    const ws = this.services.workspace;
    ws.state = wsOk ? 'running' : 'stopped';
    if (wsOk && !ws.startedAt) ws.startedAt = Date.now();
    if (!wsOk) ws.startedAt = null;
    ws.detail = wsOk ? 'serving' : '';
    // model
    const modelOk = await probeHttp(fetchFn, modelBaseUrl);
    const model = this.services.model;
    if (model.runtime === null || model.runtime === undefined) {
      // cheap detection cache — re-probed on demand by detectRuntime()
    }
    if (modelOk) {
      model.state = 'running';
      if (!model.startedAt) model.startedAt = Date.now();
      // Report the model the runtime actually loaded (ollama /api/tags), never
      // a hardcoded name — a user-served model can differ from the compose pull.
      let modelName = '';
      try {
        const res = await fetchFn(`${modelBaseUrl}/api/tags`);
        if (res.ok) {
          const body = await res.json();
          modelName = Array.isArray(body?.models) ? (body.models[0]?.name ?? '') : '';
        }
      } catch { /* tags probe is best-effort */ }
      model.detail = [model.runtime, modelName].filter(Boolean).join(' · ') || 'running';
    } else if (model.state === 'starting') {
      // keep starting — model pull/boot can take minutes on first run
    } else {
      model.state = model.state === 'error' ? 'error' : 'stopped';
      model.startedAt = null;
      model.detail = '';
    }
    // bridge
    const bridge = this.services.bridge;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 2500);
      const res = await fetchFn(`${backendBaseUrl}/api/extension/status`, { signal: ctrl.signal });
      clearTimeout(t);
      if (res.ok) {
        const body = await res.json();
        const devices = Array.isArray(body.devices) ? body.devices : [];
        const active = devices.filter((d) => d.lastSeenAt && Date.now() - new Date(d.lastSeenAt).getTime() < 10 * 60 * 1000).length;
        bridge.state = devices.length > 0 ? 'running' : 'stopped';
        bridge.detail = devices.length > 0 ? `Paired (${active} active tab${active === 1 ? '' : 's'})` : 'Not Paired';
        if (bridge.state === 'running' && !bridge.startedAt) bridge.startedAt = Date.now();
      } else {
        bridge.state = 'stopped';
        bridge.detail = 'Not Paired';
      }
    } catch {
      bridge.state = 'stopped';
      bridge.detail = coreOk ? 'Not Paired' : 'backend offline';
    }
    return this.snapshot();
  }

  async detectRuntime(force = false) {
    if (this._modelRuntime !== undefined && !force) return this._modelRuntime;
    this._modelRuntime = await detectModelRuntime(this.deps.exec);
    this.services.model.runtime = this._modelRuntime.kind;
    return this._modelRuntime;
  }

  // ---- core engine -------------------------------------------------------

  async startCore() {
    const core = this.services.core;
    if (core.state === 'running' || core.state === 'starting') return this.snapshot();
    if (!this.deps.ownsCore) {
      core.log.push('dev mode — core is owned by the dev runner; start it with npm run dev:api');
      core.state = 'error';
      core.detail = 'dev mode — not owned by tray';
      return this.snapshot();
    }
    if (!this.deps.spawnFn || !this.deps.serverEntry) {
      core.state = 'error';
      core.detail = 'no spawn configured';
      return this.snapshot();
    }
    // Crash-loop guard: if the core keeps dying within seconds of spawn,
    // stop relaunching — each attempt costs RAM and a wedged config would
    // otherwise churn processes until the machine falls over. Manual
    // restart from the tray clears the counter.
    if ((this._fastExitCount ?? 0) >= 3) {
      core.state = 'error';
      core.detail = 'crash loop — core exited within seconds 3 times; check logs before retrying';
      core.log.push('refusing to relaunch: 3 fast crashes in a row');
      return this.snapshot();
    }
    // never overlap two core children — kill a lingering predecessor first
    if (this._coreChild) {
      try { this._coreChild.kill(); } catch { /* already dead */ }
      this._coreChild = null;
    }
    core.state = 'starting';
    core.detail = 'booting…';
    core.log.push('starting core engine…');
    const child = this.deps.spawnFn(this.deps.nodeBin, [this.deps.serverEntry], {
      env: {
        ...this.deps.env,
        PORT: '4177',
        ELECTRON_RUN_AS_NODE: '1',
        ...(this.deps.dataDir ? { ORBIT_DATA_DIR: this.deps.dataDir } : {}),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this._coreChild = child;
    core.pid = child.pid ?? null;
    child.stdout?.on?.('data', (d) => String(d).split(/\r?\n/).forEach((l) => core.log.push(l)));
    child.stderr?.on?.('data', (d) => String(d).split(/\r?\n/).forEach((l) => core.log.push(l)));
    const spawnedAt = Date.now();
    // Crash-streak model: the streak increments when the CURRENT child dies
    // within 10s of spawn, and resets at the moment a child crosses 10s of
    // life — survival time, not exit timing. Exit-order-based resets are
    // unsound in both directions (a superseded long-lived child exiting late
    // would erase newer crashes; bailing on stale exits would preserve stale
    // ones). Survival-as-reset is unambiguous: a child alive at 10s is proof
    // the launch was healthy, regardless of how or when it eventually ends.
    const survivalTimer = setTimeout(() => {
      if (this._coreChild === child) this._fastExitCount = 0;
    }, 10_000);
    survivalTimer.unref?.();
    child.on?.('exit', (code) => {
      clearTimeout(survivalTimer);
      // stale-exit guard: when startCore replaces an unresponsive core, the old
      // process exits AFTER the replacement spawned. Without this check the old
      // handler would clear the replacement's reference (leaking it from Stop
      // All / tray Quit) and clobber the replacement's state. Deliberate stops
      // land here too — a killed child is not a crash and never counts.
      if (this._coreChild !== child) {
        core.log.push('previous core instance exited (superseded or stopped)');
        return;
      }
      core.log.push(`core engine exited (code ${code})`);
      // lifespan is the source of truth: a child reaching 10s proved the launch
      // healthy even if its exit lands in the race before the survival timer
      // callback runs (which clearTimeout above would otherwise cancel)
      const lifespanMs = Date.now() - spawnedAt;
      if (lifespanMs >= 10_000) this._fastExitCount = 0;
      else this._fastExitCount = (this._fastExitCount ?? 0) + 1;
      if (core.state !== 'stopped') core.state = 'error';
      core.detail = `exited code ${code}`;
      core.pid = null;
      this._coreChild = null;
    });
    child.on?.('error', (err) => {
      core.log.push(`spawn error: ${err?.message ?? err}`);
      core.state = 'error';
      core.detail = 'spawn failed';
    });
    core.startedAt = Date.now();
    return this.snapshot();
  }

  async stopCore() {
    const core = this.services.core;
    if (this._coreChild) {
      core.log.push('stopping core engine…');
      try { this._coreChild.kill(); } catch { /* already dead */ }
      this._coreChild = null;
    }
    core.state = 'stopped';
    core.pid = null;
    core.startedAt = null;
    core.detail = '';
    return this.snapshot();
  }

  async restartCore() {
    // manual restart = the operator has seen the crash-loop error and chosen
    // to retry — clear the guard streak
    this._fastExitCount = 0;
    await this.stopCore();
    return this.startCore();
  }

  // ---- model server ------------------------------------------------------

  async startModel() {
    const model = this.services.model;
    if (model.state === 'running' || model.state === 'starting') return this.snapshot();
    const runtime = await this.detectRuntime();
    if (!runtime.kind) {
      model.state = 'error';
      model.detail = 'no Docker or Ollama — see setup guide';
      model.log.push('no model runtime detected: install Docker Desktop or Ollama, or use Cloud API mode');
      return this.snapshot();
    }
    model.state = 'starting';
    model.detail = runtime.kind === 'docker' ? 'docker compose up…' : 'ollama serve…';
    model.log.push(`starting model server via ${runtime.kind}…`);
    if (runtime.kind === 'docker') {
      // fire-and-forget: compose up blocks while pulling; run detached and let probes flip state
      this.deps.exec('docker', ['compose', '--profile', 'full', 'up', '-d', 'model-server'], { cwd: this.deps.composeDir })
        .then((r) => {
          if (r.code === 0) model.log.push('model-server container up');
          else {
            model.log.push(`compose up failed: ${r.stderr || r.stdout}`.slice(0, 400));
            if (model.state === 'starting') { model.state = 'error'; model.detail = 'compose up failed'; }
          }
        })
        .catch((e) => {
          model.log.push(`compose up error: ${e?.message ?? e}`);
          if (model.state === 'starting') { model.state = 'error'; model.detail = 'compose up failed'; }
        });
    } else {
      if (!this.deps.spawnFn) {
        model.state = 'error';
        model.detail = 'no spawn configured';
        return this.snapshot();
      }
      const child = this.deps.spawnFn('ollama', ['serve'], {
        env: { ...this.deps.env, OLLAMA_HOST: '0.0.0.0:8000', OLLAMA_KEEP_ALIVE: '24h' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this._ollamaChild = child;
      model.pid = child.pid ?? null;
      child.stdout?.on?.('data', (d) => String(d).split(/\r?\n/).forEach((l) => model.log.push(l)));
      child.stderr?.on?.('data', (d) => String(d).split(/\r?\n/).forEach((l) => model.log.push(l)));
      child.on?.('exit', (code) => {
        model.log.push(`ollama exited (code ${code})`);
        if (model.state !== 'stopped') model.state = 'error';
        model.pid = null;
        this._ollamaChild = null;
      });
      model.startedAt = Date.now();
    }
    return this.snapshot();
  }

  async stopModel() {
    const model = this.services.model;
    model.log.push('stopping model server…');
    if (model.runtime === 'docker' || this._modelRuntime?.kind === 'docker') {
      try {
        await this.deps.exec('docker', ['compose', 'stop', 'model-server'], { cwd: this.deps.composeDir });
        model.log.push('model-server container stopped');
      } catch (e) {
        model.log.push(`compose stop error: ${e?.message ?? e}`);
      }
    }
    if (this._ollamaChild) {
      try { this._ollamaChild.kill(); } catch { /* already dead */ }
      this._ollamaChild = null;
    }
    model.state = 'stopped';
    model.pid = null;
    model.startedAt = null;
    model.detail = '';
    return this.snapshot();
  }

  async restartModel() {
    await this.stopModel();
    return this.startModel();
  }

  // ---- global ------------------------------------------------------------

  async startAll() {
    await this.startCore();
    await this.startModel();
    return this.refresh();
  }

  async stopAll() {
    await this.stopModel();
    await this.stopCore();
    return this.refresh();
  }

  async restartAll() {
    // like restartCore, Restart All is a deliberate operator action — it must
    // clear the crash-loop guard too, or the core stays locked out even after
    // the operator fixed the underlying fault
    this._fastExitCount = 0;
    await this.stopAll();
    await this.startAll();
    return this.refresh();
  }

  /** Graceful shutdown for app quit — never throws. */
  async shutdown() {
    try { await this.stopModel(); } catch { /* best effort */ }
    try { await this.stopCore(); } catch { /* best effort */ }
  }
}
