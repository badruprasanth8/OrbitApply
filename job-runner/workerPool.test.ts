import { describe, it, expect } from 'vitest';
// @ts-expect-error mjs module without types
import { resolveWorkerCap, atsDomainKey, createDomainMutexRegistry, typingDelayRange } from './workerPool.mjs';

describe('job-runner worker pool isolation', () => {
  it('auto-resolves worker cap from hardware, bounded 1-4', () => {
    const big = resolveWorkerCap({ cpu: { cores: 16 }, ram: { freeGb: 16 } });
    expect(big.cap).toBeGreaterThanOrEqual(1);
    expect(big.cap).toBeLessThanOrEqual(4);
    const tiny = resolveWorkerCap({ cpu: { cores: 2 }, ram: { freeGb: 1 } });
    expect(tiny.cap).toBe(1);
  });

  it('hard-caps low-spec hosts at 2 workers even when user requests 4', () => {
    // 8GB total triggers the low-spec floor
    const r = resolveWorkerCap({ cpu: { cores: 8 }, ram: { freeGb: 6, totalGb: 8 } }, '4');
    expect(r.cap).toBeLessThanOrEqual(2);
    expect(r.cappedByHardware).toBe(true);
  });

  it('respects explicit worker settings on ample hardware', () => {
    const r = resolveWorkerCap({ cpu: { cores: 12 }, ram: { freeGb: 16, totalGb: 32 } }, '2');
    expect(r.cap).toBe(2);
    expect(r.cappedByHardware).toBe(false);
  });

  it('normalizes ATS domains for mutex keys', () => {
    expect(atsDomainKey('https://wd5.myworkdayjobs.com/acme/jobs/123')).toBe('myworkdayjobs.com');
    expect(atsDomainKey('https://boards.greenhouse.io/acme')).toBe('greenhouse.io');
    expect(atsDomainKey('https://jobs.lever.co/acme')).toBe('lever.co');
    expect(atsDomainKey('https://careers.smartrecruiters.com/acme')).toBe('smartrecruiters.com');
    expect(atsDomainKey('not a url')).toBe('unknown');
  });

  it('per-domain mutex never double-books a domain and releases cleanly', () => {
    const registry = createDomainMutexRegistry();
    const release = registry.acquire('https://boards.greenhouse.io/acme/job/1', 'wf-1');
    expect(release).not.toBeNull();
    // same domain, different workflow — must be refused
    expect(registry.acquire('https://boards.greenhouse.io/other/job/2', 'wf-2')).toBeNull();
    expect(registry.isHeld('https://boards.greenhouse.io/x')).toBe(true);
    // different domain — allowed
    expect(registry.acquire('https://jobs.lever.co/acme', 'wf-3')).not.toBeNull();
    release!();
    expect(registry.isHeld('https://boards.greenhouse.io/x')).toBe(false);
    expect(registry.heldDomains()).toEqual(['lever.co']);
  });

  it('typing delays come from platform config within human range', () => {
    const r = typingDelayRange();
    expect(r.minMs).toBeGreaterThanOrEqual(30);
    expect(r.maxMs).toBeLessThanOrEqual(200);
    expect(r.minMs).toBeLessThan(r.maxMs);
  });
});
