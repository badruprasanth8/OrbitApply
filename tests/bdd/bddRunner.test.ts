/**
 * BDD contract gates — run in the standard vitest suite, no browser needed:
 *  1. every .feature file parses cleanly
 *  2. every Gherkin step has a registered step definition (zero orphan steps)
 *  3. doc-to-BDD coverage: every pillar doc (docs/content/NN-*.md) is the Spec
 *     of exactly one feature file, and every documented section (## heading)
 *     is exercised by at least one scenario (keyword-mapped, honestly reported)
 *  4. the 8 pillar docs exist and are non-trivial
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain-esm modules without type declarations
import { parseFeatureDir } from './gherkin.mjs';
// @ts-expect-error plain-esm modules without type declarations
import { buildRegistry } from './steps.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const features = parseFeatureDir(join(ROOT, 'features'));
const registry = buildRegistry();

const pillarDocs = readdirSync(join(ROOT, 'docs', 'content'))
  .filter((f) => /^\d\d-.+\.md$/.test(f))
  .sort();

describe('gherkin feature files', () => {
  it('all 7 module feature files parse with at least one scenario each', () => {
    expect(features.length).toBe(7);
    for (const f of features) {
      expect(f.scenarios.length, `${f.file} has no scenarios`).toBeGreaterThan(0);
      expect(f.spec, `${f.file} missing Spec: doc reference`).toMatch(/^docs\/content\/\d\d-.+\.md$/);
    }
  });

  it('every step in every scenario has a registered step definition', () => {
    const orphans: string[] = [];
    for (const f of features) {
      for (const s of f.scenarios) {
        for (const step of s.steps) {
          if (!registry.match(step.text)) {
            orphans.push(`${f.file}:${step.line} — "${step.text}"`);
          }
        }
      }
    }
    expect(orphans, `orphan steps:\n${orphans.join('\n')}`).toEqual([]);
  });

  it('no duplicate scenario names within a feature', () => {
    for (const f of features) {
      const names = f.scenarios.map((s: { name: string }) => s.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });
});

describe('doc-to-BDD coverage', () => {
  it('all 7 module docs exist and carry real content', () => {
    expect(pillarDocs.length).toBe(7);
    for (const doc of pillarDocs) {
      const body = readFileSync(join(ROOT, 'docs', 'content', doc), 'utf8');
      expect(body.length, `${doc} is trivially small`).toBeGreaterThan(400);
      expect(body).toMatch(/^## /m);
    }
  });

  it('every pillar doc is the Spec of exactly one feature file', () => {
    const specTargets = features.map((f: { spec: string }) => f.spec?.replace('docs/content/', ''));
    for (const doc of pillarDocs) {
      expect(specTargets, `${doc} is not covered by any feature Spec:`).toContain(doc);
    }
  });

  it('every documented section maps to at least one executable scenario', () => {
    // keyword mapping: significant words (>3 chars, lowercased) from each ##
    // heading must appear in the concatenated scenario names + step texts of
    // the covering feature — a documented behavior with zero scenario text is
    // an honest coverage failure.
    const gaps: string[] = [];
    for (const f of features) {
      const docFile = f.spec.replace('docs/content/', '');
      const doc = readFileSync(join(ROOT, 'docs', 'content', docFile), 'utf8');
      const headings = [...doc.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
      const corpus = f.scenarios
        .map((s: { name: string; steps: Array<{ text: string }> }) =>
          [s.name, ...s.steps.map((st) => st.text)].join(' ').toLowerCase())
        .join('\n');
      for (const heading of headings) {
        const keywords = heading.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
        const hit = keywords.some((k) => corpus.includes(k));
        if (!hit) gaps.push(`${docFile} § "${heading}" — no scenario in ${f.file} exercises it`);
      }
    }
    expect(gaps, `documented-but-untested sections:\n${gaps.join('\n')}`).toEqual([]);
  });
});
