/**
 * SKILL.md registry — industry-standard frontmatter skills, identical contract
 * for built-in and user-created skills. Bundled skills live in `skills/`; user
 * skills live in the data-dir overlay so they survive container redeploys.
 * Enabled/disabled state also persists in the data dir.
 *
 * Frontmatter is deliberately simple (flat `key: value` pairs between `---`
 * fences) — parsed dependency-free, matching the subset Microsoft Copilot and
 * Claude Skills use for single-file skill definitions.
 */
import fs from 'node:fs';
import path from 'node:path';

const BUILTIN_SKILLS_ROOT = path.resolve(process.cwd(), 'skills');

function dataDir() {
  return process.env.ORBIT_DATA_DIR || path.resolve(process.cwd(), 'data');
}

function userSkillsRoot() {
  return path.join(dataDir(), 'skills');
}

function toggleFile() {
  return path.join(dataDir(), 'skill-toggles.json');
}

function readToggles() {
  try {
    return JSON.parse(fs.readFileSync(toggleFile(), 'utf8'));
  } catch {
    return {};
  }
}

function writeToggles(toggles) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(toggleFile(), JSON.stringify(toggles, null, 2));
}

/** Parse `---\nkey: value\n---\nbody` frontmatter. Returns null when malformed. */
export function parseSkillMd(content) {
  if (typeof content !== 'string') return null;
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return null;
  const frontmatter = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.+)$/);
    if (kv) frontmatter[kv[1].trim()] = kv[2].trim();
  }
  if (!frontmatter.name || !frontmatter.description) return null;
  const body = match[2].trim();
  if (!body) return null;
  // strip leading markdown H1 — it's display sugar, not instructions
  const instructions = body.replace(/^#\s+.+\r?\n?/, '').trim();
  return { name: frontmatter.name, description: frontmatter.description, instructions };
}

export function slugify(name) {
  return String(name)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function scanSkillsRoot(root, builtin, toggles, bySlug) {
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const file = path.join(root, entry.name, 'SKILL.md');
    if (!fs.existsSync(file)) continue;
    let parsed = null;
    try {
      parsed = parseSkillMd(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    if (!parsed) continue;
    bySlug.set(entry.name, {
      slug: entry.name,
      name: parsed.name,
      description: parsed.description,
      instructions: parsed.instructions,
      enabled: toggles[entry.name] !== false, // default ON
      builtin,
    });
  }
}

/** Scan built-in skills plus the persistent user overlay. A user skill with
 * the same slug shadows the bundled definition instead of disappearing with
 * the container image. */
export function listSkills() {
  const toggles = readToggles();
  const bySlug = new Map();
  scanSkillsRoot(BUILTIN_SKILLS_ROOT, true, toggles, bySlug);
  scanSkillsRoot(userSkillsRoot(), false, toggles, bySlug);
  return [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));
}

export function getSkill(slug) {
  return listSkills().find((s) => s.slug === slug) ?? null;
}

/**
 * Create a custom skill — validates the same contract built-ins satisfy.
 * Writes `<data>/skills/<slug>/SKILL.md` so user definitions survive container
 * redeploys while bundled skills remain upgradeable in the image.
 */
export function createSkill({ name, description, instructions }) {
  const slug = slugify(name);
  if (!slug) throw new Error('skill name must contain at least one letter or digit');
  if (!description || description.trim().length < 10) throw new Error('description must be at least 10 characters — it is what the agent uses to decide when to invoke the skill');
  if (!instructions || instructions.trim().length < 10) throw new Error('instructions must be at least 10 characters');
  const file = path.join(userSkillsRoot(), slug, 'SKILL.md');
  if (getSkill(slug)) throw new Error(`skill @${slug} already exists`);
  const title = String(name).trim().replace(/\s+/g, ' ');
  const md = `---\nname: ${slug}\ndescription: ${description.trim()}\n---\n# ${title}\n${instructions.trim()}\n`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, md);
  const toggles = readToggles();
  toggles[`custom:${slug}`] = true;
  writeToggles(toggles);
  return getSkill(slug);
}

/** Import raw SKILL.md content (user upload) — same validation as create. */
export function importSkillMd(content) {
  const parsed = parseSkillMd(content);
  if (!parsed) throw new Error('not a valid SKILL.md — needs ---frontmatter--- with name + description, then instructions');
  return createSkill({ name: parsed.name, description: parsed.description, instructions: parsed.instructions });
}

export function setSkillEnabled(slug, enabled) {
  if (!getSkill(slug)) throw new Error(`unknown skill: ${slug}`);
  const toggles = readToggles();
  toggles[slug] = Boolean(enabled);
  writeToggles(toggles);
  return getSkill(slug);
}

/** Resolve @mentions in a message against ENABLED skills only. */
export function resolveMentions(message) {
  const enabled = new Set(listSkills().filter((s) => s.enabled).map((s) => s.slug));
  const found = [];
  for (const match of message.matchAll(/@([a-z0-9][a-z0-9-]*)/g)) {
    if (enabled.has(match[1]) && !found.includes(match[1])) found.push(match[1]);
  }
  return found;
}
