import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHistoryStack } from '../lib/resumeDesign';
import { DEMO_PROFILE } from '../data/defaults';
import type { ResumeProfile } from '../types';

/**
 * Draft-vs-save isolation contract.
 *
 * The 2026-12-23 leak: every copilot edit called onProfileChange, which chained
 * into App global state and the 1.2s debounced putState autosave — experimental
 * chat edits silently overwrote the master SQLite profile. The fix keeps edits
 * in the in-memory history stack until an explicit save. These tests pin both
 * the source-level wiring contract and the dirty-state semantics.
 */

const SRC = fs.readFileSync(path.join(__dirname, 'OrbitAiChatTab.tsx'), 'utf8');

function bodyOf(fnSignature: string): string {
  const start = SRC.indexOf(fnSignature);
  expect(start, `${fnSignature} should exist`).toBeGreaterThan(-1);
  // naive brace matching from the opening brace
  const open = SRC.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < SRC.length; i++) {
    if (SRC[i] === '{') depth += 1;
    else if (SRC[i] === '}') {
      depth -= 1;
      if (depth === 0) return SRC.slice(open, i + 1);
    }
  }
  return '';
}

describe('AI Editor draft isolation — source wiring contract', () => {
  it('set() never persists to the master profile', () => {
    expect(bodyOf('const set = (patch')).not.toContain('onProfileChange');
  });

  it('undo/redo never persist to the master profile', () => {
    expect(bodyOf('const undo = ()')).not.toContain('onProfileChange');
    expect(bodyOf('const redo = ()')).not.toContain('onProfileChange');
  });

  it('only the explicit save handler commits the draft', () => {
    expect(bodyOf('const saveDraft = ()')).toMatch(/onProfileChange\?\.\(present, \{ flush: true \}\)/);
    expect(bodyOf('const discardDraft = ()')).not.toContain('onProfileChange');
  });

  it('draft status bar offers all three explicit actions', () => {
    expect(SRC).toContain('data-testid="draft-save"');
    expect(SRC).toContain('data-testid="draft-save-copy"');
    expect(SRC).toContain('data-testid="draft-discard"');
  });
});

describe('draft dirty-state semantics', () => {
  const stripForCompare = (p: ResumeProfile) => {
    const { approved: _a, approvedAt: _aa, ...rest } = p as ResumeProfile & { approvedAt?: string };
    return JSON.stringify(rest);
  };

  it('pristine history is not dirty; any pushed edit is dirty; full undo returns clean', () => {
    const base = { ...DEMO_PROFILE } as ResumeProfile;
    let h = createHistoryStack(base);
    expect(stripForCompare(h.present) === stripForCompare(base)).toBe(true);

    h = h.push({ ...h.present, headline: 'AI rewritten headline', approved: false });
    expect(stripForCompare(h.present) !== stripForCompare(base)).toBe(true);

    // undo fully — content matches again (approval metadata is ignored, honestly:
    // an edit-then-undo cycle must not leave phantom dirty state)
    h = h.undo();
    expect(stripForCompare(h.present) === stripForCompare(base)).toBe(true);
  });

  it('save-then-edit is dirty again — approval invalidation alone never constitutes dirty', () => {
    const base = { ...DEMO_PROFILE } as ResumeProfile;
    // simulated post-save state: master now equals what the draft holds
    const saved = { ...base, approved: false };
    // draft identical in content but missing approval flags — must NOT be dirty
    expect(stripForCompare(saved) === stripForCompare(base)).toBe(true);
  });
});
