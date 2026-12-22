// Per-ATS-domain apply scheduler: domain mutexes, human pacing, and daily caps.
// The module is intentionally small and synchronous at its core so concurrent
// Express lanes cannot interleave lock acquisition in surprising ways.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setDeferredWorkflowCount } from './engineStatus.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KNOWN_ATS_HOSTS = [
  'myworkdayjobs.com',
  'greenhouse.io',
  'lever.co',
  'taleo.net',
  'oraclecloud.com',
  'servicenow.com',
  'successfactors.com',
  'icims.com',
  'ashbyhq.com',
  'smartrecruiters.com',
];

function dataDir() {
  return process.env.ORBIT_DATA_DIR
    ? path.resolve(process.env.ORBIT_DATA_DIR)
    : path.join(__dirname, '..', '..', 'data');
}

function configFile() {
  return path.join(dataDir(), 'apply-config.json');
}

function dayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function defaultConfig() {
  return {
    dailyCap: 40,
    pacing: { minMsPerChar: 45, maxMsPerChar: 120 },
    usageByDay: {},
    reservationsByDay: {},
  };
}

export function getApplyConfig() {
  const base = defaultConfig();
  try {
    const file = configFile();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      return {
        ...base,
        ...parsed,
        pacing: { ...base.pacing, ...(parsed.pacing ?? {}) },
        usageByDay: { ...(parsed.usageByDay ?? {}) },
        reservationsByDay: { ...(parsed.reservationsByDay ?? {}) },
      };
    }
  } catch {
    // corrupted config — fall back to safe defaults
  }
  return base;
}

export function saveApplyConfig(update = {}) {
  const current = getApplyConfig();
  const next = {
    ...current,
    ...update,
    pacing: { ...current.pacing, ...(update.pacing ?? {}) },
    usageByDay: update.resetUsage ? {} : { ...current.usageByDay, ...(update.usageByDay ?? {}) },
    reservationsByDay: update.resetUsage ? {} : { ...current.reservationsByDay, ...(update.reservationsByDay ?? {}) },
  };
  delete next.resetUsage;
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = `${configFile()}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
  fs.renameSync(tmp, configFile());
  return next;
}

/** Randomized per-character pacing delay, default 45–120ms. */
export function humanTypingDelay() {
  const cfg = getApplyConfig();
  const min = Math.max(1, Number(cfg.pacing?.minMsPerChar ?? 45));
  const max = Math.max(min, Number(cfg.pacing?.maxMsPerChar ?? 120));
  return Math.floor(min + Math.random() * (max - min + 1));
}

export function humanTypingPlan(text = '') {
  const chars = String(text).length;
  const samples = Array.from({ length: Math.min(3, Math.max(1, chars)) }, () => humanTypingDelay());
  return {
    msPerCharMin: Math.min(...samples),
    msPerCharMax: Math.max(...samples),
    estimatedMs: chars * Math.round((Math.min(...samples) + Math.max(...samples)) / 2),
    policy: 'randomized-human-typing-45-120ms-per-char',
  };
}

/** Extract the registrable ATS host used for mutex scoping. */
export function extractAtsDomain(jobUrl = '', fallbackSource = '') {
  const raw = String(jobUrl ?? '').trim();
  if (raw.startsWith('/api/test-ats/')) {
    const portal = raw.split('/')[3] ?? 'sandbox';
    return `${portal}.sandbox.local`;
  }
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
    for (const known of KNOWN_ATS_HOSTS) {
      if (host === known || host.endsWith(`.${known}`)) return known;
    }
    const parts = host.split('.').filter(Boolean);
    if (parts.length <= 2) return host || 'unknown.invalid';
    // lightweight registrable-domain heuristic incl. common two-part suffixes
    const twoPartSuffixes = new Set(['co.uk', 'com.au', 'co.in', 'com.br', 'co.jp']);
    const suffix2 = parts.slice(-2).join('.');
    if (twoPartSuffixes.has(suffix2) && parts.length >= 3) return parts.slice(-3).join('.');
    return suffix2;
  } catch {
    const source = String(fallbackSource ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return source ? `${source}.invalid` : 'unknown.invalid';
  }
}

// domain -> { active, queue: [tickets] }
const domainLocks = new Map();

function lockState(domain) {
  if (!domainLocks.has(domain)) {
    domainLocks.set(domain, { domain, active: null, queue: [], updatedAt: new Date().toISOString() });
  }
  return domainLocks.get(domain);
}

function refreshQueuePositions(state) {
  state.queue.forEach((ticket, index) => {
    ticket.position = index + 1;
  });
  state.updatedAt = new Date().toISOString();
}

/**
 * Serialize an arbitrary async operation per ATS domain. While one operation
 * is active, all others are queued FIFO and their positions are visible via
 * getSchedulerStatus().
 */
export async function runWithDomainMutex(options, fn) {
  return withDomainMutex(options, fn);
}

export async function withDomainMutex(domainOrOptions, fn) {
  const options = typeof domainOrOptions === 'string' ? { jobUrl: `https://${domainOrOptions}` } : domainOrOptions;
  const domain = extractAtsDomain(options.jobUrl, options.fallbackSource);
  const state = lockState(domain);
  let resolveAcquire;
  const acquired = new Promise((resolve) => { resolveAcquire = resolve; });
  const ticket = {
    workflowId: options.workflowId ?? `anon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label: options.label ?? '',
    enqueuedAt: new Date().toISOString(),
    position: 0,
    resolveAcquire,
  };

  if (state.active) {
    state.queue.push(ticket);
    refreshQueuePositions(state);
  } else {
    state.active = { ...ticket, startedAt: new Date().toISOString() };
    state.updatedAt = new Date().toISOString();
    queueMicrotask(resolveAcquire);
  }

  await acquired;
  try {
    return await fn({ domain, ticket });
  } finally {
    const current = lockState(domain);
    const next = current.queue.shift();
    current.active = next ? { ...next, startedAt: new Date().toISOString() } : null;
    refreshQueuePositions(current);
    if (next) queueMicrotask(next.resolveAcquire);
  }
}

// Keep the primary exported name aligned with the correct implementation.
export { withDomainMutex as acquireDomainMutex };

function nextUtcMidnight() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 5)).toISOString();
}

/** Reserve a submission slot for today. Queued/deferred rows do not reserve. */
export function reserveDailySubmission(job = null, account = null) {
  const cfg = getApplyConfig();
  const key = dayKey();
  const used = Number(cfg.usageByDay?.[key] ?? 0);
  const cap = Number(cfg.dailyCap ?? 40);
  const reservationKey = job?.id ? `${job.id}|${account?.id ?? account ?? ''}` : null;
  const existing = new Set(cfg.reservationsByDay?.[key] ?? []);
  if (reservationKey && existing.has(reservationKey)) {
    // Retries/idempotent lane restarts must not consume another human-paced
    // daily submission slot for the same job+account pair.
    return { allowed: true, used, dailyCap: cap, duplicate: true };
  }
  if (Number.isFinite(cap) && cap >= 0 && used >= cap) {
    return {
      allowed: false,
      status: 'deferred_daily_cap',
      used,
      dailyCap: cap,
      scheduledFor: nextUtcMidnight(),
    };
  }
  const usageByDay = { ...cfg.usageByDay, [key]: used + 1 };
  const reservationsByDay = {
    ...(cfg.reservationsByDay ?? {}),
    [key]: reservationKey ? [...existing, reservationKey] : (cfg.reservationsByDay?.[key] ?? []),
  };
  saveApplyConfig({ usageByDay, reservationsByDay });
  return { allowed: true, used: used + 1, dailyCap: cap, duplicate: false };
}

export function getDailyUsage() {
  const cfg = getApplyConfig();
  const key = dayKey();
  return {
    day: key,
    used: Number(cfg.usageByDay?.[key] ?? 0),
    dailyCap: Number(cfg.dailyCap ?? 40),
    remaining: Math.max(0, Number(cfg.dailyCap ?? 40) - Number(cfg.usageByDay?.[key] ?? 0)),
  };
}

export function getSchedulerStatus() {
  const domains = {};
  let queuedTotal = 0;
  for (const [domain, state] of domainLocks.entries()) {
    domains[domain] = {
      active: state.active
        ? {
            workflowId: state.active.workflowId,
            label: state.active.label,
            startedAt: state.active.startedAt,
          }
        : null,
      queue: state.queue.map((ticket, index) => ({
        workflowId: ticket.workflowId,
        label: ticket.label,
        position: index + 1,
        enqueuedAt: ticket.enqueuedAt,
      })),
      updatedAt: state.updatedAt,
    };
    queuedTotal += state.queue.length;
  }
  const deferredCount = countDeferredWorkflows();
  setDeferredWorkflowCount(deferredCount);
  return {
    domains,
    activeCount: [...domainLocks.values()].filter((s) => s.active).length,
    queuedTotal,
    deferredCount,
    daily: getDailyUsage(),
    pacing: getApplyConfig().pacing,
  };
}

function countDeferredWorkflows() {
  try {
    const file = path.join(dataDir(), 'dbos-workflows.json');
    if (!fs.existsSync(file)) return 0;
    const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
    return rows.filter((w) => w.status === 'deferred_daily_cap').length;
  } catch {
    return 0;
  }
}

/** Test support: clear in-memory mutex state only (never config/usage). */
export function _resetSchedulerForTests() {
  domainLocks.clear();
}
