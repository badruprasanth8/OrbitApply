import { describe, it, expect, beforeEach } from 'vitest';
import { recordScanResults, coveredAbsences, isLikelyDelisted } from './delisting';

// localStorage mock — the lib is browser-localStorage-backed
const store: Record<string, string> = {};
beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = v; },
    removeItem: (k: string) => { delete store[k]; },
  };
});

describe('delisting closure detection', () => {
  it('counts consecutive covered absences and surfaces at 2', () => {
    recordScanResults([{ id: 'a', source: 'Remotive' }, { id: 'b', source: 'Remotive' }], ['a']);
    expect(coveredAbsences('a')).toBe(0);
    recordScanResults([{ id: 'b', source: 'Remotive' }], ['a']);
    expect(coveredAbsences('a')).toBe(1);
    expect(isLikelyDelisted('a')).toBe(false);
    recordScanResults([{ id: 'b', source: 'Remotive' }], ['a']);
    expect(coveredAbsences('a')).toBe(2);
    expect(isLikelyDelisted('a')).toBe(true);
  });

  it('no coverage no signal — a missing source proves nothing', () => {
    recordScanResults([{ id: 'a', source: 'Remotive' }], ['a']);
    // scan returns only other-source inventory: remotive uncovered
    recordScanResults([{ id: 'c', source: 'Jobicy' }], ['a']);
    expect(coveredAbsences('a')).toBe(0);
  });

  it('reappearance resets the count', () => {
    recordScanResults([{ id: 'a', source: 'Remotive' }], ['a']);
    recordScanResults([{ id: 'b', source: 'Remotive' }], ['a']);
    expect(coveredAbsences('a')).toBe(1);
    recordScanResults([{ id: 'a', source: 'Remotive' }], ['a']);
    expect(coveredAbsences('a')).toBe(0);
  });

  it('never-tracked jobs produce no signal', () => {
    recordScanResults([{ id: 'b', source: 'Remotive' }], ['a']);
    expect(coveredAbsences('a')).toBe(0);
  });

  it('server-verified scans still require coverage — a failed board proves nothing', () => {
    // baseline: w1 seen once in sourceA inventory
    recordScanResults([{ id: 'w1', source: 'sourceA' }], ['w1'], ['w1'], ['sourceA']);
    // verified mode, but sourceA responded with NOTHING (not in scannedSources)
    recordScanResults([], ['w1'], [], ['sourceB']);
    recordScanResults([], ['w1'], [], ['sourceB']);
    expect(isLikelyDelisted('w1')).toBe(false);
    // when sourceA DOES respond and the posting is absent twice — closure
    recordScanResults([], ['w1'], [], ['sourceA', 'sourceB']);
    recordScanResults([], ['w1'], [], ['sourceA', 'sourceB']);
    expect(isLikelyDelisted('w1')).toBe(true);
  });
});
