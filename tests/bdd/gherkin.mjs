/**
 * Minimal honest Gherkin parser — the subset resume-scan's BDD suite uses:
 * Feature / Scenario / Given / When / Then / And (inheriting the previous
 * keyword) / #-comments / blank lines. No cucumber dependency, no magic:
 * the output is plain structured data the runner executes step by step.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function parseFeature(text, sourceFile = '<inline>') {
  const feature = { file: sourceFile, name: null, line: 0, scenarios: [] };
  let current = null;
  let lastKeyword = 'Given';
  for (const [i, rawLine] of text.split('\n').entries()) {
    const line = rawLine.trim();
    const lineNo = i + 1;
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('Feature:')) {
      feature.name = line.slice('Feature:'.length).trim();
      feature.line = lineNo;
      continue;
    }
    if (line.startsWith('Spec:')) {
      feature.spec = line.slice('Spec:'.length).trim();
      continue;
    }
    if (line.startsWith('Scenario:')) {
      current = { name: line.slice('Scenario:'.length).trim(), line: lineNo, steps: [] };
      feature.scenarios.push(current);
      lastKeyword = 'Given';
      continue;
    }
    const stepMatch = line.match(/^(Given|When|Then|And)\s+(.+)$/);
    if (stepMatch) {
      if (!current) throw new Error(`${sourceFile}:${lineNo} — step outside any Scenario`);
      if (stepMatch[1] !== 'And') lastKeyword = stepMatch[1];
      current.steps.push({ keyword: lastKeyword, text: stepMatch[2].trim(), line: lineNo });
      continue;
    }
    throw new Error(`${sourceFile}:${lineNo} — unparsable Gherkin line: ${line}`);
  }
  if (!feature.name) throw new Error(`${sourceFile} — missing Feature:`);
  return feature;
}

/** Parse every .feature file in a directory, sorted by filename. */
export function parseFeatureDir(dir) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.feature'))
    .sort()
    .map((f) => parseFeature(readFileSync(join(dir, f), 'utf8'), f));
}

/**
 * A step registry maps step TEXT patterns to executable handlers.
 * Patterns are strings with {string} and {int} placeholders.
 */
export function compilePattern(pattern) {
  const rx = pattern
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\\\{string\\\}/g, '"([^"]*)"')
    .replace(/\\\{int\\\}/g, '(\\d+)');
  return new RegExp(`^${rx}$`);
}

export function createRegistry() {
  const steps = [];
  return {
    register(pattern, handler) {
      steps.push({ pattern, rx: compilePattern(pattern), handler });
    },
    /** returns { handler, args } or null */
    match(text) {
      for (const s of steps) {
        const m = text.match(s.rx);
        if (m) return { handler: s.handler, args: m.slice(1), pattern: s.pattern };
      }
      return null;
    },
    patterns: () => steps.map((s) => s.pattern),
  };
}
