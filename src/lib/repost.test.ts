import { describe, it, expect, beforeEach } from 'vitest';
import { detectReposts, isReposted, normalizeSignature } from './repost';

const store: Record<string, string> = {};
beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = v; },
    removeItem: (k: string) => { delete store[k]; },
  };
});

const job = (id: string, postedAt: string, source = 'adapter') => ({
  id, title: 'Senior HR Manager', company: 'Zimmer Biomet', postedAt, postedAtSource: source,
});

describe('repost detection', () => {
  it('strictly-newer same-signature posting is a repost', () => {
    detectReposts([job('a', '2026-01-01T00:00:00Z')]);
    const fresh = detectReposts([job('b', '2026-01-20T00:00:00Z')]);
    expect(fresh.length).toBe(1);
    expect(isReposted('Senior HR Manager', 'Zimmer Biomet')).toBe(true);
  });

  it('same-date re-scan is not a repost', () => {
    detectReposts([job('a', '2026-01-01T00:00:00Z')]);
    const fresh = detectReposts([job('a', '2026-01-01T00:00:00Z')]);
    expect(fresh.length).toBe(0);
  });

  it('unknown-provenance dates never trigger', () => {
    detectReposts([job('a', '2026-01-01T00:00:00Z')]);
    const fresh = detectReposts([job('b', '2026-01-20T00:00:00Z', 'unknown')]);
    expect(fresh.length).toBe(0);
  });

  it('surfaces once, not repeatedly', () => {
    detectReposts([job('a', '2026-01-01T00:00:00Z')]);
    detectReposts([job('b', '2026-01-20T00:00:00Z')]);
    const again = detectReposts([job('c', '2026-01-20T01:00:00Z')]);
    expect(again.length).toBe(0);
  });

  it('normalization collapses punctuation and case', () => {
    expect(normalizeSignature('Senior HR-Manager!', 'Zimmer  Biomet')).toBe(normalizeSignature('senior hr manager', 'zimmer biomet'));
  });
});

describe('within-scan duplicates', () => {
  it('concurrent same-role listings in one scan never flag', () => {
    const fresh = detectReposts([
      job('a', '2026-01-01T00:00:00Z'),
      job('b', '2026-01-20T00:00:00Z'),
    ]);
    expect(fresh.length).toBe(0);
  });
});
