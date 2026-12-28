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

import fs from 'node:fs';
import path from 'node:path';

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
 * Runtime profiles — every supported way to serve local inference. All of
 * them expose an OpenAI-compatible /v1/chat/completions, so the core only
 * needs a base URL + model name per runtime.
 *   managed: true  — the tray spawns/stops this runtime itself
 *   managed: false — the user owns the process (LM Studio, a running ollama);
 *                    the tray only connects and never kills it
 */
export const RUNTIME_PROFILES = {
  docker: { baseUrl: 'http://127.0.0.1:8000', managed: true, label: 'Docker Desktop' },
  ollama: { baseUrl: 'http://127.0.0.1:8000', managed: true, label: 'Ollama (auto-start)' },
  'ollama-running': { baseUrl: 'http://127.0.0.1:11434', managed: false, label: 'Ollama (already running)' },
  lmstudio: { baseUrl: 'http://127.0.0.1:1234', managed: false, label: 'LM Studio' },
};

/** The model the tray pulls into runtimes it manages. Small enough for CPU laptops. */
export const DEFAULT_LOCAL_MODEL = 'qwen2.5:1.5b';

async function probeJson(fetchFn, url, timeoutMs = 1500) {
  if (!fetchFn) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchFn(url, { signal: ctrl.signal });
      if (!res.ok) return null;
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/**
 * Detect which local runtimes can serve the AI model.
 *   exec(cmd, args) → Promise<{code, stdout, stderr}>
 *   fetchFn — optional; when given, also probes already-running servers
 *             (LM Studio on :1234, ollama on :11434)
 * Returns {
 *   kind: preferred runtime key or null,
 *   available: array of runtime keys the user can pick from,
 *   dockerVersion?, ollamaVersion?,
 *   lmstudioModel?: first loaded model id when LM Studio is serving,
 * }
 */
export async function detectModelRuntime(exec, fetchFn = null) {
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

  // already-running servers win over anything we would have to spawn — zero
  // extra RAM cost, zero startup wait
  let lmstudioModel = null;
  let ollamaRunning = false;
  if (fetchFn) {
    const lms = await probeJson(fetchFn, 'http://127.0.0.1:1234/v1/models');
    if (lms && Array.isArray(lms.data)) {
      lmstudioModel = lms.data[0]?.id ?? '';
    }
    const tags = await probeJson(fetchFn, 'http://127.0.0.1:11434/api/tags');
    ollamaRunning = Boolean(tags && Array.isArray(tags.models));
  }

  const available = [];
  if (lmstudioModel !== null) available.push('lmstudio');
  if (ollamaRunning) available.push('ollama-running');
  if (dockerVersion) available.push('docker');
  if (ollamaVersion && !ollamaRunning) available.push('ollama');

  const kind = available[0] ?? null;
  return { kind, available, dockerVersion, ollamaVersion, lmstudioModel: lmstudioModel || undefined };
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
      settingsFile: deps.settingsFile ?? null,
      portsFile: deps.portsFile ?? null,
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
    this._selectedRuntime = this._loadRuntimeSelection();
    this._startedKind = null; // runtime the tray actually brought up — stopModel keys off this
    this._pullInFlight = false;
    this._backendPort = this._loadBackendPort();
  }

  /** Persisted backend port override — null means the default 4177. */
  _loadBackendPort() {
    if (!this.deps.portsFile) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.deps.portsFile, 'utf8'));
      const port = Number(parsed?.backendPort);
      return Number.isInteger(port) && port > 1024 && port < 65536 ? port : null;
    } catch {
      return null;
    }
  }

  _persistBackendPort() {
    if (!this.deps.portsFile) return;
    try {
      fs.mkdirSync(path.dirname(this.deps.portsFile), { recursive: true });
      fs.writeFileSync(this.deps.portsFile, JSON.stringify({ backendPort: this._backendPort }));
    } catch { /* best effort */ }
  }

  /**
   * Effective backend base URL. When a portsFile is in play the file is the
   * single source of truth and null means the app default 4177 — the dep
   * string may carry a boot-time override baked in, so it is never trusted
   * for the port in that mode.
   */
  backendUrl() {
    if (!this.deps.portsFile && !this._backendPort) return this.deps.backendBaseUrl;
    const port = this._backendPort ?? 4177;
    return this.deps.backendBaseUrl.replace(/:\d+$/, `:${port}`);
  }

  /**
   * Change the backend port (e.g. 4177 is taken by another app). Persists,
   * restarts a running core onto the new port, and all health probes follow.
   */
  async setBackendPort(port) {
    const core = this.services.core;
    const n = port === null || port === undefined || port === '' ? null : Number(port);
    if (n !== null && (!Number.isInteger(n) || n <= 1024 || n >= 65536)) {
      core.log.push(`invalid port: ${port} — pick 1025–65535`);
      return this.snapshot();
    }
    if (n === this._backendPort) return { ...this.snapshot(), portChanged: false };
    this._backendPort = n;
    this._persistBackendPort();
    core.log.push(n ? `backend port set to ${n}` : 'backend port reset to default 4177');
    if (core.state === 'running' || this._coreChild) {
      core.log.push('restarting core onto the new port…');
      await this.restartCore();
    }
    return { ...this.snapshot(), portChanged: true };
  }

  /** Persisted runtime choice (userData json) — null means auto-detect. */
  _loadRuntimeSelection() {
    if (!this.deps.settingsFile) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.deps.settingsFile, 'utf8'));
      // hasOwnProperty, not truthiness: inherited keys like 'constructor'
      // must not validate as runtimes
      return Object.prototype.hasOwnProperty.call(RUNTIME_PROFILES, parsed?.kind) ? parsed.kind : null;
    } catch {
      return null;
    }
  }

  _persistRuntimeSelection() {
    if (!this.deps.settingsFile) return;
    try {
      fs.mkdirSync(path.dirname(this.deps.settingsFile), { recursive: true });
      fs.writeFileSync(this.deps.settingsFile, JSON.stringify({ kind: this._selectedRuntime }));
    } catch { /* settings persistence is best-effort */ }
  }

  /** The runtime key currently in effect: user selection, else auto-detected. */
  activeRuntimeKind() {
    return this._selectedRuntime ?? this._modelRuntime?.kind ?? null;
  }

  /** Base URL of the active runtime — drives both health probes and core env. */
  modelUrl() {
    const kind = this.activeRuntimeKind();
    return RUNTIME_PROFILES[kind]?.baseUrl ?? this.deps.modelBaseUrl;
  }

  /**
   * User picked a runtime in the Control Center. Persists the choice, stops
   * any tray-managed runtime we own, and leaves the model service stopped —
   * the operator presses Start (or Start All) to bring it up on the new runtime.
   */
  async setModelRuntime(kind) {
    const model = this.services.model;
    if (kind !== null && !Object.prototype.hasOwnProperty.call(RUNTIME_PROFILES, kind)) {
      model.log.push(`unknown runtime: ${kind}`);
      return this.snapshot();
    }
    this._selectedRuntime = kind;
    this._persistRuntimeSelection();
    model.log.push(kind ? `runtime selected: ${RUNTIME_PROFILES[kind].label}` : 'runtime selection reset to auto-detect');
    await this.stopModel();
    // the core's LLM endpoint is fixed at spawn time — a runtime switch only
    // reaches inference if the core restarts onto the new env
    if (this.services.core.state === 'running' || this._coreChild) {
      model.log.push('restarting core engine onto the new runtime…');
      await this.restartCore();
    }
    return this.snapshot();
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
    return {
      services: out,
      tray: aggregateTrayStatus({ core: out.core.state, model: out.model.state }),
      backendPort: this._backendPort ?? 4177,
      backendPortCustom: this._backendPort !== null,
      modelRuntimes: {
        selected: this._selectedRuntime,
        active: this.activeRuntimeKind(),
        available: (this._modelRuntime?.available ?? []).map((kind) => ({ kind, label: RUNTIME_PROFILES[kind]?.label ?? kind })),
        probed: this._modelRuntime !== undefined,
      },
    };
  }

  logsFor(key, n = 100) {
    return this.services[key]?.log.last(n) ?? [];
  }

  /** Re-probe every service once. Safe to call on a 3s interval. */
  async refresh() {
    const { fetchFn, backendBaseUrl, workspaceUrl, modelBaseUrl } = this.deps;
    // core
    const coreOk = await probeHttp(fetchFn, `${this.backendUrl()}/api/health`);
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
    const activeModelUrl = this.modelUrl();
    const modelOk = await probeHttp(fetchFn, activeModelUrl);
    const model = this.services.model;
    if (model.runtime === null || model.runtime === undefined) {
      // cheap detection cache — re-probed on demand by detectRuntime()
    }
    if (modelOk) {
      model.state = 'running';
      if (!model.startedAt) model.startedAt = Date.now();
      // an ollama server answering without the default model is not actually
      // usable — kick the pull from the probe loop too, since refresh flips
      // state to running before startModel ever runs (Start All would
      // otherwise skip setup entirely). Idempotent: returns early once the
      // model is present.
      const probeKind = this.activeRuntimeKind();
      if (probeKind === 'ollama-running') this._ensureOllamaModel('http://127.0.0.1:11434');
      else if (probeKind === 'ollama') this._ensureOllamaModel('http://127.0.0.1:8000');
      // Report the model the runtime actually loaded (ollama /api/tags), never
      // a hardcoded name — a user-served model can differ from the compose pull.
      let modelName = '';
      try {
        const kind = this.activeRuntimeKind();
        if (kind === 'lmstudio') {
          const body = await probeJson(fetchFn, `${activeModelUrl}/v1/models`);
          modelName = Array.isArray(body?.data) ? (body.data[0]?.id ?? '') : '';
        } else {
          const res = await fetchFn(`${activeModelUrl}/api/tags`);
          if (res.ok) {
            const body = await res.json();
            modelName = Array.isArray(body?.models) ? (body.models[0]?.name ?? '') : '';
          }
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
      const res = await fetchFn(`${this.backendUrl()}/api/extension/status`, { signal: ctrl.signal });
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
    this._modelRuntime = await detectModelRuntime(this.deps.exec, this.deps.fetchFn);
    this.services.model.runtime = this.activeRuntimeKind();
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
    // the LLM env depends on detection — probe before spawning so the core
    // never boots pinned at a guess. Forced refresh, not cached: LM Studio
    // users swap served models, and a stale model id pinned into the env
    // breaks inference until the next restart.
    const stopGen = this._coreStopGeneration ?? 0;
    await this.detectRuntime(true);
    if ((this._coreStopGeneration ?? 0) !== stopGen) {
      // Stop All landed while detection was in flight — without this guard
      // the core would spawn AFTER the stop command returned
      core.state = 'stopped';
      core.detail = '';
      core.log.push('start cancelled — stopped during runtime detection');
      return this.snapshot();
    }
    const child = this.deps.spawnFn(this.deps.nodeBin, [this.deps.serverEntry], {
      env: {
        ...this.deps.env,
        PORT: String(this._backendPort ?? 4177),
        ELECTRON_RUN_AS_NODE: '1',
        ...(this.deps.dataDir ? { ORBIT_DATA_DIR: this.deps.dataDir } : {}),
        ...this._llmEnvForCore(),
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

  /**
   * LLM env for the spawned core. When a local runtime is selected/detected,
   * pin the core's OpenAI-compatible endpoint at it — but ONLY when the user
   * has not deliberately chosen a different provider in Settings. The env
   * pin outranks the TOML in platformConfig, so pinning unconditionally
   * would make a cloud-provider choice impossible to stick.
   */
  _llmEnvForCore() {
    const kind = this.activeRuntimeKind();
    if (!kind) return {};
    const profile = RUNTIME_PROFILES[kind];
    if (!profile) return {};
    const configured = this._configuredProvider();
    if (configured && configured !== 'local_model_server') return {};
    let model = DEFAULT_LOCAL_MODEL;
    if (kind === 'lmstudio') model = this._modelRuntime?.lmstudioModel || model;
    return {
      RESUMESCAN_LLM_PROVIDER: 'local_model_server',
      RESUMESCAN_LLM_BASE_URL: profile.baseUrl,
      RESUMESCAN_LLM_MODEL: model,
    };
  }

  /**
   * The provider the user picked in Settings (AI Lab), read straight from
   * the TOML beside the server entry. Null when absent/unparseable — the
   * safe default, meaning local inference pinning is allowed.
   */
  _configuredProvider() {
    if (!this.deps.serverEntry) return null;
    for (const name of ['resume-scan.config.toml', 'orbitapply.config.toml']) {
      try {
        const toml = fs.readFileSync(path.join(path.dirname(this.deps.serverEntry), '..', name), 'utf8');
        const m = toml.match(/^\s*active_provider\s*=\s*"([^"]+)"/m);
        if (m) return m[1];
      } catch { /* missing file — try the next name */ }
    }
    return null;
  }

  async stopCore() {
    const core = this.services.core;
    this._coreStopGeneration = (this._coreStopGeneration ?? 0) + 1;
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
    const runtime = await this.detectRuntime(true);
    const kind = this.activeRuntimeKind();
    model.runtime = kind;
    if (!kind || !RUNTIME_PROFILES[kind]) {
      model.state = 'error';
      model.detail = 'no local AI runtime — see setup guide';
      model.log.push('no model runtime detected: install Ollama, LM Studio or Docker Desktop, or use Cloud API mode');
      return this.snapshot();
    }
    const profile = RUNTIME_PROFILES[kind];

    // user-owned runtimes: nothing to spawn — the tray connects, never kills
    if (!profile.managed) {
      const up = await probeHttp(this.deps.fetchFn, profile.baseUrl);
      if (up) {
        model.state = 'running';
        model.startedAt = Date.now();
        model.detail = profile.label;
        model.log.push(`connected to ${profile.label} at ${profile.baseUrl}`);
        if (kind === 'ollama-running') this._ensureOllamaModel('http://127.0.0.1:11434');
      } else {
        model.state = 'error';
        model.detail = kind === 'lmstudio'
          ? 'LM Studio not serving — start its local server (port 1234)'
          : 'selected runtime not answering';
        model.log.push(`${profile.label} not reachable at ${profile.baseUrl}`);
      }
      return this.snapshot();
    }

    model.state = 'starting';
    model.detail = kind === 'docker' ? 'docker compose up…' : 'ollama serve…';
    model.log.push(`starting model server via ${kind}…`);
    this._startedKind = kind;
    if (kind === 'docker') {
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
      this._ensureOllamaModel('http://127.0.0.1:8000');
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

  /**
   * Pull the default model into an ollama server if it isn't there yet.
   * Fire-and-forget: the pull streams for minutes on first run; the health
   * probe loop flips the row green as soon as the server answers regardless.
   */
  _ensureOllamaModel(baseUrl) {
    const model = this.services.model;
    const fetchFn = this.deps.fetchFn;
    if (!fetchFn || this._pullInFlight) return;
    this._pullInFlight = true;
    (async () => {
      try {
        for (let attempt = 0; attempt < 20; attempt += 1) {
          await new Promise((r) => setTimeout(r, 3000));
          const tags = await probeJson(fetchFn, `${baseUrl}/api/tags`);
          if (!tags) continue; // server not up yet
          const present = Array.isArray(tags.models)
            && tags.models.some((m) => String(m?.name ?? '').startsWith(DEFAULT_LOCAL_MODEL));
          if (present) return;
          model.log.push(`pulling ${DEFAULT_LOCAL_MODEL} — first run downloads ~1 GB…`);
          try {
            await fetchFn(`${baseUrl}/api/pull`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ name: DEFAULT_LOCAL_MODEL, stream: false }),
            });
            model.log.push(`${DEFAULT_LOCAL_MODEL} pull finished`);
          } catch (e) {
            model.log.push(`model pull failed: ${e?.message ?? e} — pull manually: ollama pull ${DEFAULT_LOCAL_MODEL}`);
          }
          return;
        }
      } finally {
        this._pullInFlight = false;
      }
    })().catch(() => { this._pullInFlight = false; });
  }

  async stopModel() {
    const model = this.services.model;
    model.log.push('stopping model server…');
    // stop what the tray actually started, not what is currently selected —
    // after a runtime switch the two differ, and a docker container left
    // running keeps :8000 occupied so the replacement cannot bind
    if (this._startedKind === 'docker') {
      try {
        await this.deps.exec('docker', ['compose', 'stop', 'model-server'], { cwd: this.deps.composeDir });
        model.log.push('model-server container stopped');
      } catch (e) {
        model.log.push(`compose stop error: ${e?.message ?? e}`);
      }
    }
    this._startedKind = null;
    // user-owned runtimes (lmstudio, ollama-running): never killed — just detach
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
