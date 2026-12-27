/**
 * Declarative AI capability registry.
 *
 * Capabilities are data, not code branches: bundled YAML files under
 * capabilities/<lane>/ are hot-reloaded on every read, and user-authored
 * overlays in ORBIT_DATA_DIR/capabilities shadow bundled ids. Routing phrases,
 * validation policy, maturity, evidence requirements, and conformance fixtures
 * all travel with the capability manifest instead of being hard-coded into the
 * copilot UI or router.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { z } from 'zod';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function dataDir() {
  return process.env.ORBIT_DATA_DIR
    ? path.resolve(process.env.ORBIT_DATA_DIR)
    : path.join(ROOT, 'data');
}

function registrySources() {
  return [
    { dir: path.join(ROOT, 'capabilities'), builtin: true },
    { dir: path.join(dataDir(), 'capabilities'), builtin: false },
  ];
}

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,79}$/, 'expected kebab-case slug');
const stringList = z.array(z.string().min(1).max(240)).max(80).default([]);

export const capabilityManifestSchema = z.object({
  id: slug,
  version: z.number().int().min(1).max(99).default(1),
  lane: slug,
  title: z.string().min(3).max(120),
  description: z.string().min(10).max(600),
  kind: z.enum(['mutation', 'generation', 'analysis', 'workflow', 'advisory', 'security', 'platform']),
  maturity: z.enum(['prototype', 'beta', 'validated']).default('beta'),
  enabled: z.boolean().default(true),
  operation: z.object({
    name: slug,
    type: z.enum(['mutation', 'generator', 'analyzer', 'workflow', 'advisory', 'security', 'platform']),
  }),
  routing: z.object({
    keywords: stringList,
    phrases: stringList,
    examples: stringList,
    negativeExamples: stringList,
    priority: z.number().int().min(0).max(100).default(0),
  }).default({ keywords: [], phrases: [], examples: [], negativeExamples: [], priority: 0 }),
  trust: z.object({
    validators: z.array(z.enum([
      'input-shield', 'capability-route', 'schema', 'evidence-bound', 'output-grounding', 'rule-engine', 'human-approval', 'audit-replay',
    ])).min(3),
    evidence: z.enum(['none', 'profile', 'job-description', 'portal-state', 'workspace-state', 'user-explicit']).default('profile'),
    approval: z.enum(['never', 'external-side-effect', 'always']).default('never'),
    offline: z.enum(['supported', 'degraded', 'unavailable']).default('supported'),
  }),
  tests: z.object({
    positive: stringList,
    adversarial: stringList,
  }).default({ positive: [], adversarial: [] }),
  ui: z.object({
    chipLabel: z.string().min(2).max(90).optional(),
    prompt: z.string().min(3).max(500).optional(),
    category: z.enum(['design', 'content', 'profile', 'tailor', 'interview']).optional(),
  }).partial().default({}),
});

function yamlFilesRecursive(dir) {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    const out = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...yamlFilesRecursive(full));
      else if (/\.ya?ml$/i.test(entry.name)) out.push(full);
    }
    return out;
  } catch {
    return [];
  }
}

let registryCache = null;

/**
 * Directory scan + stat is cheap; parsing every YAML manifest for every route
 * is not. Keep the hot-reload contract by fingerprinting path/mtime/size on
 * every read, but reuse the parsed registry until any file changes.
 */
function registryFingerprint() {
  const parts = [`data-dir:${dataDir()}`];
  for (const source of registrySources()) {
    for (const file of yamlFilesRecursive(source.dir)) {
      try {
        const st = fs.statSync(file);
        parts.push(`${file}:${st.mtimeMs}:${st.size}`);
      } catch {
        parts.push(`${file}:missing`);
      }
    }
  }
  return parts.join('|');
}

function normalizeManifest(raw, file, builtin) {
  const parsed = capabilityManifestSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      error: {
        file,
        builtin,
        issues: parsed.error.issues.map((i) => `${i.path.join('.') || 'manifest'}: ${i.message}`),
      },
    };
  }
  const capability = {
    ...parsed.data,
    file,
    builtin,
    searchableText: [
      parsed.data.id.replaceAll('-', ' '), parsed.data.title, parsed.data.description,
      ...parsed.data.routing.keywords, ...parsed.data.routing.phrases, ...parsed.data.routing.examples,
    ].join('\n').toLowerCase(),
  };
  return { capability };
}

/**
 * Load every valid capability. Invalid manifests are never fatal: they are
 * returned as registry errors so validation/reporting can surface the exact
 * file without letting a bad user overlay break the copilot.
 */
export function loadCapabilityRegistry() {
  const fingerprint = registryFingerprint();
  if (registryCache?.fingerprint === fingerprint) return registryCache.registry;

  const byId = new Map();
  const errors = [];
  for (const source of registrySources()) {
    for (const file of yamlFilesRecursive(source.dir)) {
      let raw;
      try {
        raw = YAML.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
      } catch (err) {
        errors.push({ file, builtin: source.builtin, issues: [`yaml: ${String(err?.message ?? err)}`] });
        continue;
      }
      const normalized = normalizeManifest(raw, file, source.builtin);
      if (normalized.error) {
        errors.push(normalized.error);
        continue;
      }
      byId.set(normalized.capability.id, normalized.capability);
    }
  }
  const capabilities = [...byId.values()].sort((a, b) => a.lane.localeCompare(b.lane) || a.id.localeCompare(b.id));
  const lanes = [...new Set(capabilities.map((c) => c.lane))].sort();
  const registry = { capabilities, errors, lanes };
  registryCache = { fingerprint, registry };
  return registry;
}

export function listCapabilities() {
  return loadCapabilityRegistry().capabilities;
}

export function getCapability(id) {
  return loadCapabilityRegistry().capabilities.find((c) => c.id === id) ?? null;
}

function occurrences(text, needle) {
  const n = String(needle ?? '').trim().toLowerCase();
  if (!n) return 0;
  let count = 0;
  let pos = 0;
  while ((pos = text.indexOf(n, pos)) !== -1) {
    count += 1;
    pos += Math.max(1, n.length);
  }
  return count;
}

function lexicalScore(message, capability) {
  const text = String(message ?? '').toLowerCase();
  if (!text.trim()) return 0;
  let score = capability.routing.priority / 20;
  for (const phrase of capability.routing.phrases) {
    const hits = occurrences(text, phrase);
    if (hits) score += hits * Math.min(8, 2 + String(phrase).trim().split(/\s+/).length);
  }
  for (const keyword of capability.routing.keywords) {
    const hits = occurrences(text, keyword);
    if (hits) score += hits * Math.min(4, 1 + String(keyword).trim().split(/\s+/).length);
  }
  for (const example of capability.routing.examples) {
    const tokens = example.toLowerCase().split(/[^a-z0-9+#]+/).filter((t) => t.length > 2);
    const matched = tokens.filter((t) => text.includes(t)).length;
    if (tokens.length > 0 && text.trim() === example.toLowerCase().trim()) score += 10;
    else if (tokens.length > 0 && matched / tokens.length >= 0.65) score += 4;
  }
  for (const negative of capability.routing.negativeExamples) {
    const tokens = negative.toLowerCase().split(/[^a-z0-9+#]+/).filter((t) => t.length > 2);
    const matched = tokens.filter((t) => text.includes(t)).length;
    if (tokens.length > 0 && matched / tokens.length >= 0.75) score -= 7;
  }
  if (capability.id.replaceAll('-', ' ') === text.trim()) score += 8;
  return score;
}

/**
 * Dynamic capability router. No per-capability regexes live here: all positive
 * and negative evidence comes from manifests. Returns null below a conservative
 * score floor so the legacy copilot router/model can handle ambiguous turns.
 */
export function routeCapability(message, { lane = null, minScore = 5 } = {}) {
  const candidates = listCapabilities()
    .filter((c) => c.enabled && (!lane || c.lane === lane))
    .map((c) => ({ capability: c, score: lexicalScore(message, c) }))
    .filter((r) => r.score >= minScore)
    .sort((a, b) => b.score - a.score || a.capability.id.localeCompare(b.capability.id));
  const best = candidates[0] ?? null;
  if (!best) return null;
  return {
    capability: best.capability,
    score: Math.round(best.score * 10) / 10,
    confidence: best.score >= 12 ? 'high' : best.score >= 7 ? 'medium' : 'low',
    alternatives: candidates.slice(1, 4).map((r) => ({ id: r.capability.id, score: Math.round(r.score * 10) / 10 })),
  };
}

function yamlQuote(value) {
  return YAML.stringify(value).trimEnd();
}

/** Persist a capability overlay in the user data dir; next read hot-reloads it. */
export function writeCapability(id, doc) {
  const safe = String(id).replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  const normalized = normalizeManifest({ ...doc, id: safe }, `<overlay:${safe}>`, false);
  if (!normalized.capability) {
    throw new Error(`invalid capability manifest: ${normalized.error.issues.join('; ')}`);
  }
  const lane = normalized.capability.lane;
  const dir = path.join(dataDir(), 'capabilities', lane);
  fs.mkdirSync(dir, { recursive: true });
  const { file: _file, builtin: _builtin, searchableText: _searchableText, ...serializable } = normalized.capability;
  fs.writeFileSync(path.join(dir, `${safe}.yaml`), yamlQuote(serializable), 'utf8');
  return safe;
}

export function capabilitySummary() {
  const registry = loadCapabilityRegistry();
  return {
    total: registry.capabilities.length,
    lanes: registry.lanes.map((lane) => ({
      lane,
      count: registry.capabilities.filter((c) => c.lane === lane).length,
    })),
    errors: registry.errors,
  };
}
