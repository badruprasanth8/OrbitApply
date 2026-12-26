/**
 * Declarative registry — plug-and-play subagents/*.md (YAML frontmatter +
 * markdown guardrails) and roles/*.yaml domain packs. User writes go to the
 * persistent data-dir overlay and shadow bundled definitions on the next read.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function dataDir() {
  return process.env.ORBIT_DATA_DIR
    ? path.resolve(process.env.ORBIT_DATA_DIR)
    : path.join(ROOT, 'data');
}

function registrySources(kind) {
  return [
    { dir: path.join(ROOT, kind), builtin: true },
    { dir: path.join(dataDir(), kind), builtin: false },
  ];
}

function registryFiles(dir, predicate) {
  try {
    return fs.readdirSync(dir).filter(predicate).sort();
  } catch {
    return [];
  }
}

/** parse `---\nyaml\n---\nmarkdown` frontmatter documents */
export function parseFrontmatterDoc(text) {
  const clean = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const m = clean.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: clean };
  let meta = {};
  try { meta = YAML.parse(m[1]) ?? {}; } catch { meta = {}; }
  return { meta, body: m[2].trim() };
}

/** copilot category each subagent drives — the 5 existing UI categories */
export const SUBAGENT_CATEGORY = {
  'design-layout': 'design',
  'resume-content': 'content',
  'profile-evidence': 'profile',
  'job-tailoring': 'tailor',
  'interview-offer': 'interview',
};

function loadSubagents() {
  const bySlug = new Map();
  for (const source of registrySources('subagents')) {
    for (const file of registryFiles(source.dir, (f) => f.endsWith('.md'))) {
      let parsed;
      try {
        parsed = parseFrontmatterDoc(fs.readFileSync(path.join(source.dir, file), 'utf8'));
      } catch {
        continue;
      }
      const { meta, body } = parsed;
      if (!meta.name) continue;
      const slug = file.replace(/\.md$/, '');
      bySlug.set(slug, {
        slug,
        file,
        name: String(meta.name),
        title: String(meta.title ?? meta.name),
        description: String(meta.description ?? ''),
        allowedActions: Array.isArray(meta.allowedActions) ? meta.allowedActions.map(String) : [],
        routeKeywords: Array.isArray(meta.routeKeywords) ? meta.routeKeywords.map(String) : [],
        routePriority: Number.isFinite(Number(meta.routePriority)) ? Number(meta.routePriority) : 0,
        enabled: meta.enabled !== false,
        guardrails: body,
        category: SUBAGENT_CATEGORY[meta.name] ?? null,
        builtin: source.builtin,
      });
    }
  }
  return [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));
}

function loadRoles() {
  const byId = new Map();
  for (const source of registrySources('roles')) {
    for (const file of registryFiles(source.dir, (f) => f.endsWith('.yaml') || f.endsWith('.yml'))) {
      try {
        const doc = YAML.parse(fs.readFileSync(path.join(source.dir, file), 'utf8').replace(/^﻿/, ''));
        if (!doc?.id) continue;
        byId.set(String(doc.id), {
          file,
          id: String(doc.id),
          title: String(doc.title ?? doc.id),
          keywords: Array.isArray(doc.keywords) ? doc.keywords.map(String) : [],
          scoringWeights: doc.scoringWeights && typeof doc.scoringWeights === 'object' ? doc.scoringWeights : {},
          expectedSections: Array.isArray(doc.expectedSections) ? doc.expectedSections.map(String) : [],
          gapCoachingRules: Array.isArray(doc.gapCoachingRules) ? doc.gapCoachingRules.map(String) : [],
          builtin: source.builtin,
        });
      } catch { /* malformed yaml — skipped honestly, never fatal */ }
    }
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function listSubagents() { return loadSubagents(); }
export function listRoles() { return loadRoles(); }

export function getSubagentByCategory(category) {
  return loadSubagents().find((a) => a.category === category) ?? null;
}

export function getSubagent(name) {
  return loadSubagents().find((a) => a.name === name || a.slug === name) ?? null;
}

/** write a new/updated subagent definition — hot reload picks it up on next read */
export function writeSubagent(slug, { name, title, description, allowedActions = [], routeKeywords = [], routePriority = 0, enabled = true, guardrails = '' }) {
  const safe = String(slug).replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  if (!safe) throw new Error('invalid slug');
  const yamlLines = [
    '---',
    `name: ${name}`,
    `title: ${title}`,
    `description: ${description}`,
    'allowedActions:',
    ...allowedActions.map((a) => `  - ${a}`),
    'routeKeywords:',
    ...routeKeywords.map((a) => `  - ${a}`),
    `routePriority: ${routePriority}`,
    `enabled: ${enabled}`,
    '---',
    '',
  ];
  const dir = path.join(dataDir(), 'subagents');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${safe}.md`), yamlLines.join('\n') + guardrails + '\n', 'utf8');
  return safe;
}

/** write a role pack yaml */
export function writeRole(id, doc) {
  const safe = String(id).replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  const dir = path.join(dataDir(), 'roles');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${safe}.yaml`), YAML.stringify(doc), 'utf8');
  return safe;
}

/**
 * Match a profile to the best role pack — keyword overlap across headline,
 * roles, skills and summary. Returns { pack, score } or null when nothing
 * matches honestly (never defaults to a wrong-domain pack).
 */
export function matchRolePack(profile) {
  const corpus = [
    profile?.headline ?? '',
    profile?.summary ?? '',
    ...(profile?.experience ?? []).map((e) => `${e.role ?? ''} ${e.company ?? ''}`),
    ...(profile?.skills ?? []),
  ].join(' ').toLowerCase();
  let best = null;
  for (const pack of loadRoles()) {
    let score = 0;
    for (const kw of pack.keywords) {
      if (kw && corpus.includes(kw.toLowerCase())) score += kw.split(' ').length; // multi-word hits weigh more
    }
    if (score > 0 && (!best || score > best.score)) best = { pack, score };
  }
  return best;
}
