/**
 * Declarative registry — plug-and-play subagents/*.md (YAML frontmatter +
 * markdown guardrails) and roles/*.yaml domain packs, hot-reloaded on change.
 * No restart needed: every read validates the mtime fingerprint of the dir.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SUBAGENTS_DIR = path.join(ROOT, 'subagents');
const ROLES_DIR = path.join(ROOT, 'roles');

/* ---- tiny mtime-fingerprint cache — robust on Windows where fs.watch flakes ---- */
function dirFingerprint(dir) {
  try {
    return fs.readdirSync(dir)
      .map((f) => {
        const st = fs.statSync(path.join(dir, f));
        return `${f}:${st.mtimeMs}:${st.size}`;
      })
      .join('|');
  } catch {
    return '<missing>';
  }
}

function cached(dir, loader) {
  let fp = null;
  let value = null;
  return () => {
    const now = dirFingerprint(dir);
    if (now !== fp) {
      fp = now;
      value = loader();
    }
    return value;
  };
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

const loadSubagents = cached(SUBAGENTS_DIR, () => {
  const out = [];
  for (const file of fs.readdirSync(SUBAGENTS_DIR).filter((f) => f.endsWith('.md')).sort()) {
    const { meta, body } = parseFrontmatterDoc(fs.readFileSync(path.join(SUBAGENTS_DIR, file), 'utf8'));
    if (!meta.name) continue;
    out.push({
      slug: file.replace(/\.md$/, ''),
      file,
      name: String(meta.name),
      title: String(meta.title ?? meta.name),
      description: String(meta.description ?? ''),
      allowedActions: Array.isArray(meta.allowedActions) ? meta.allowedActions.map(String) : [],
      enabled: meta.enabled !== false,
      guardrails: body,
      category: SUBAGENT_CATEGORY[meta.name] ?? null,
    });
  }
  return out;
});

const loadRoles = cached(ROLES_DIR, () => {
  const out = [];
  for (const file of fs.readdirSync(ROLES_DIR).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml')).sort()) {
    try {
      const doc = YAML.parse(fs.readFileSync(path.join(ROLES_DIR, file), 'utf8').replace(/^﻿/, ''));
      if (!doc?.id) continue;
      out.push({
        file,
        id: String(doc.id),
        title: String(doc.title ?? doc.id),
        keywords: Array.isArray(doc.keywords) ? doc.keywords.map(String) : [],
        scoringWeights: doc.scoringWeights && typeof doc.scoringWeights === 'object' ? doc.scoringWeights : {},
        expectedSections: Array.isArray(doc.expectedSections) ? doc.expectedSections.map(String) : [],
        gapCoachingRules: Array.isArray(doc.gapCoachingRules) ? doc.gapCoachingRules.map(String) : [],
      });
    } catch { /* malformed yaml — skipped honestly, never fatal */ }
  }
  return out;
});

export function listSubagents() { return loadSubagents(); }
export function listRoles() { return loadRoles(); }

export function getSubagentByCategory(category) {
  return loadSubagents().find((a) => a.category === category) ?? null;
}

export function getSubagent(name) {
  return loadSubagents().find((a) => a.name === name || a.slug === name) ?? null;
}

/** write a new/updated subagent definition — hot reload picks it up on next read */
export function writeSubagent(slug, { name, title, description, allowedActions = [], enabled = true, guardrails = '' }) {
  const safe = String(slug).replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  if (!safe) throw new Error('invalid slug');
  const yamlLines = [
    '---',
    `name: ${name}`,
    `title: ${title}`,
    `description: ${description}`,
    'allowedActions:',
    ...allowedActions.map((a) => `  - ${a}`),
    `enabled: ${enabled}`,
    '---',
    '',
  ];
  fs.mkdirSync(SUBAGENTS_DIR, { recursive: true });
  fs.writeFileSync(path.join(SUBAGENTS_DIR, `${safe}.md`), yamlLines.join('\n') + guardrails + '\n', 'utf8');
  return safe;
}

/** write a role pack yaml */
export function writeRole(id, doc) {
  const safe = String(id).replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  fs.mkdirSync(ROLES_DIR, { recursive: true });
  fs.writeFileSync(path.join(ROLES_DIR, `${safe}.yaml`), YAML.stringify(doc), 'utf8');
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
