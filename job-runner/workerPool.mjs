/**
 * job-runner — isolated browser automation worker pool boundary.
 *
 * In open-core single-host deployments this pool runs in-process inside the
 * backend; in managed cloud it runs as a separate container consuming DBOS
 * jobs over HTTP. Either way the throttling/mutex contract lives HERE so
 * browser automation can never overwhelm the host or hammer one ATS domain.
 *
 * Contract:
 *  - hardware-aware worker resolution: 1 | 2 | 4 | auto (auto = f(cpu, ram))
 *  - low-spec hosts are hard-capped at 1-2 workers regardless of user setting
 *  - per-ATS-domain mutex acquisition (e.g. myworkdayjobs.com) is mandatory
 *    before any browser session starts against that domain
 *  - human typing delays 45-120ms/char are enforced by the automation layer
 */
import { loadPlatformConfig, evaluateLowSpec } from '../server/config/platformConfig.mjs';

/** Resolve the effective worker cap for this host. */
export function resolveWorkerCap(resources, requested = null) {
  const { config } = loadPlatformConfig();
  const setting = requested ?? config.automation.max_workers ?? 'auto';
  const lowSpec = evaluateLowSpec(resources);

  let cap;
  if (setting === 'auto') {
    const cores = resources?.cpu?.cores ?? resources?.cpuCores ?? 2;
    const freeGb = resources?.ram?.freeGb ?? resources?.freeRamGb ?? 2;
    // conservative auto: 1 worker per 2 cores beyond the first 4, bounded by free RAM (1.5GB/worker)
    const byCpu = Math.max(1, Math.min(4, Math.floor((cores - 2) / 2)));
    const byRam = Math.max(1, Math.min(4, Math.floor(freeGb / 1.5)));
    cap = Math.min(byCpu, byRam);
  } else {
    cap = Math.max(1, Math.min(4, parseInt(setting, 10) || 1));
  }
  if (lowSpec.lowSpec) cap = Math.min(cap, 2);
  return { cap, requested: setting, lowSpec: lowSpec.lowSpec, cappedByHardware: lowSpec.lowSpec };
}

/** Normalize an ATS domain key for mutexing (subdomain-insensitive for workday/lever/greenhouse). */
export function atsDomainKey(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host.includes('myworkdayjobs.com')) return 'myworkdayjobs.com';
    if (host.includes('greenhouse.io')) return 'greenhouse.io';
    if (host.includes('lever.co')) return 'lever.co';
    if (host.includes('smartrecruiters.com')) return 'smartrecruiters.com';
    if (host.includes('ashbyhq.com')) return 'ashbyhq.com';
    if (host.includes('taleo.net')) return 'taleo.net';
    if (host.includes('icims.com')) return 'icims.com';
    return host;
  } catch {
    return 'unknown';
  }
}

/**
 * In-memory per-domain mutex registry. The backend scheduler consumes this;
 * acquire() returns a release function or null when the domain is busy.
 */
export function createDomainMutexRegistry() {
  const held = new Map(); // domainKey -> { workflowId, since }
  return {
    acquire(url, workflowId) {
      const key = atsDomainKey(url);
      if (held.has(key)) return null;
      held.set(key, { workflowId, since: Date.now() });
      return () => {
        const cur = held.get(key);
        if (cur?.workflowId === workflowId) held.delete(key);
      };
    },
    isHeld(url) {
      return held.has(atsDomainKey(url));
    },
    heldDomains() {
      return [...held.keys()];
    },
    forceRelease(url) {
      held.delete(atsDomainKey(url));
    },
  };
}

/** Human typing delay jitter (ms per character) from platform config. */
export function typingDelayRange() {
  const { config } = loadPlatformConfig();
  return {
    minMs: config.automation.typing_delay_ms_min ?? 45,
    maxMs: config.automation.typing_delay_ms_max ?? 120,
  };
}
