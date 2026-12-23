import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// server/mcp/skillsRegistry reads ORBIT_DATA_DIR for toggles and scans <cwd>/skills —
// tests run against the real seeded skills dir plus temp toggle state.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-test-'));
process.env.ORBIT_DATA_DIR = TMP;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const registry: any = await import('./mcp/skillsRegistry.mjs');

describe('SKILL.md frontmatter parsing', () => {
  it('parses valid frontmatter + strips the H1', () => {
    const md = '---\nname: test-skill\ndescription: Does useful things with resumes.\n---\n# Test Skill\nDo the thing carefully.\n';
    const parsed = registry.parseSkillMd(md);
    expect(parsed.name).toBe('test-skill');
    expect(parsed.description).toBe('Does useful things with resumes.');
    expect(parsed.instructions).toBe('Do the thing carefully.');
  });

  it('rejects malformed content honestly', () => {
    expect(registry.parseSkillMd('no frontmatter here')).toBeNull();
    expect(registry.parseSkillMd('---\nname: x\n---\n')).toBeNull(); // missing description + body
    expect(registry.parseSkillMd('---\ndescription: only desc here ok.\n---\nbody text')).toBeNull(); // missing name
  });
});

describe('seeded built-in skills', () => {
  it('all 5 spec skills exist, valid, enabled by default', () => {
    const slugs = registry.listSkills().map((s: any) => s.slug);
    for (const slug of ['quantify-impact', 'tailor-to-jd', 'fit-one-page', 'executive-restyle', 'strict-ats-cleanup']) {
      expect(slugs).toContain(slug);
    }
    for (const sk of registry.listSkills()) {
      expect(sk.description.length).toBeGreaterThan(10);
      expect(sk.instructions.length).toBeGreaterThan(10);
      expect(sk.enabled).toBe(true);
    }
  });
});

describe('createSkill — custom skills write real SKILL.md files', () => {
  const slug = 'zz-test-leadership-tone';
  afterEach(() => {
    try { fs.rmSync(path.resolve('skills', slug), { recursive: true, force: true }); } catch {}
  });

  it('writes skills/<slug>/SKILL.md and registers immediately', () => {
    const skill = registry.createSkill({
      name: 'ZZ Test Leadership Tone',
      description: 'Reframes bullets toward leadership and people impact.',
      instructions: 'Emphasize team leadership outcomes. Never invent direct reports counts.',
    });
    expect(skill.slug).toBe(slug);
    expect(skill.builtin).toBe(false);
    const file = path.resolve('skills', slug, 'SKILL.md');
    expect(fs.existsSync(file)).toBe(true);
    const roundtrip = registry.parseSkillMd(fs.readFileSync(file, 'utf8'));
    expect(roundtrip.name).toBe(slug);
  });

  it('rejects duplicates and garbage input', () => {
    registry.createSkill({ name: 'ZZ Test Leadership Tone', description: 'Reframes bullets toward leadership and people impact.', instructions: 'Emphasize team leadership outcomes. Never invent direct reports.' });
    expect(() => registry.createSkill({ name: 'ZZ Test Leadership Tone', description: 'Reframes bullets toward leadership.', instructions: 'Do the things again ok.' })).toThrow(/already exists/);
    expect(() => registry.createSkill({ name: '!!!', description: 'x'.repeat(20), instructions: 'y'.repeat(20) })).toThrow(/letter or digit/);
  });
});

describe('@mention resolution respects ON/OFF toggles', () => {
  it('resolves enabled mentions, ignores disabled and unknown', () => {
    expect(registry.resolveMentions('@fit-one-page tighten please')).toEqual(['fit-one-page']);
    expect(registry.resolveMentions('@not-a-skill hello')).toEqual([]);
    registry.setSkillEnabled('fit-one-page', false);
    expect(registry.resolveMentions('@fit-one-page tighten please')).toEqual([]);
    registry.setSkillEnabled('fit-one-page', true);
    expect(registry.resolveMentions('@fit-one-page tighten please')).toEqual(['fit-one-page']);
  });

  it('toggle state persists in the data dir', () => {
    registry.setSkillEnabled('quantify-impact', false);
    const persisted = JSON.parse(fs.readFileSync(path.join(TMP, 'skill-toggles.json'), 'utf8'));
    expect(persisted['quantify-impact']).toBe(false);
    registry.setSkillEnabled('quantify-impact', true);
  });
});

describe('importSkillMd — uploaded files follow the same contract', () => {
  const slug = 'imported-skill';
  afterEach(() => {
    try { fs.rmSync(path.resolve('skills', slug), { recursive: true, force: true }); } catch {}
  });

  it('imports valid SKILL.md content', () => {
    const skill = registry.importSkillMd('---\nname: imported-skill\ndescription: An imported skill for testing uploads.\n---\n# Imported\nFollow the instructions exactly.\n');
    expect(skill.slug).toBe('imported-skill');
  });

  it('rejects invalid uploads honestly', () => {
    expect(() => registry.importSkillMd('# just markdown, no frontmatter')).toThrow(/not a valid SKILL.md/);
  });
});
