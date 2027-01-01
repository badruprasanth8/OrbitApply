import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The #410 root cause: regex literals written with literal backspace bytes
// (0x08) where \b belonged — invisible in editors, diffs, and review, and
// silently broke market inference for every user. Source files must never
// carry control bytes (tab/newline/CR excluded).
function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry.startsWith('.')) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (/\.(mjs|ts|tsx|js|cjs)$/.test(entry)) yield full;
  }
}

const CONTROL_BYTE = /[\x00-\x08\x0b\x0c\x0e-\x1f]/;

describe('source hygiene', () => {
  it('no control bytes in source files', () => {
    const offenders: string[] = [];
    for (const root of ['server', 'src', 'electron', 'extension']) {
      for (const file of walk(join(__dirname, '..', root))) {
        if (CONTROL_BYTE.test(readFileSync(file, 'utf8'))) offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the detector itself works', () => {
    expect(CONTROL_BYTE.test('x\x08y')).toBe(true);
    expect(CONTROL_BYTE.test('plain\\b text\n')).toBe(false);
  });
});
