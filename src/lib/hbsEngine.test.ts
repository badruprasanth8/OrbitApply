import { describe, it, expect } from 'vitest';
import { renderHbsPrompt, HBS_PRESETS, validateMarketJson, detectPortalFamily, extractJsonArray } from './hbsEngine';
import { EMPTY_PROFILE } from '../data/defaults';

const profile = {
  ...EMPTY_PROFILE,
  fullName: 'Ada',
  headline: 'Senior Frontend Engineer',
  targetRoles: ['Senior Frontend Engineer', 'Design Systems Lead'],
  skills: ['typescript', 'react', 'node.js'],
  preferredLocations: ['Bengaluru', 'Remote'],
  location: 'Bengaluru',
  workMode: 'remote' as const,
  yearsExperience: 8,
};

describe('renderHbsPrompt', () => {
  it('substitutes all Knowledge Graph variables', () => {
    const out = renderHbsPrompt(HBS_PRESETS[0].template, profile);
    expect(out).toContain('Senior Frontend Engineer, Design Systems Lead');
    expect(out).toContain('typescript, react, node.js');
    expect(out).toContain('Bengaluru, Remote');
    expect(out).toContain('8 years');
    expect(out).not.toMatch(/\{\{\w+\}\}/);
  });

  it('falls back to headline when targetRoles empty', () => {
    const out = renderHbsPrompt('{{targetRoles}}', { ...profile, targetRoles: [] });
    expect(out).toBe('Senior Frontend Engineer');
  });

  it('india preset mentions Bengaluru and Wellfound/Instahyre', () => {
    const india = HBS_PRESETS.find((p) => p.id === 'india-bengaluru')!;
    expect(india.template).toContain('Bengaluru');
    expect(india.template).toContain('Instahyre');
  });
});

describe('extractJsonArray', () => {
  it('strips markdown fences', () => {
    expect(extractJsonArray('```json\n[{"a":1}]\n```')).toBe('[{"a":1}]');
  });
  it('strips surrounding prose', () => {
    expect(extractJsonArray('Here are the jobs:\n[{"a":1}]\nHope this helps!')).toBe('[{"a":1}]');
  });
  it('returns null when no array present', () => {
    expect(extractJsonArray('no json here')).toBeNull();
  });
});

describe('validateMarketJson', () => {
  const good = JSON.stringify([
    { title: 'Senior Dev', company: 'Acme', location: 'Remote', applyUrl: 'https://boards.greenhouse.io/acme/jobs/1', requiredSkills: ['react'] },
    { title: 'Staff Dev', company: 'Nimbus', location: 'Bengaluru', applyUrl: 'https://jobs.lever.co/nimbus/2' },
    { title: 'Lead Dev', company: 'WorkdayCo', location: 'Pune', applyUrl: 'https://wd1.myworkdayjobs.com/en-US/x/job/3' },
  ]);

  it('rejects empty input', () => {
    expect(validateMarketJson('').valid).toBe(false);
  });

  it('rejects prose with no array', () => {
    expect(validateMarketJson('sorry, I cannot help with that').valid).toBe(false);
  });

  it('accepts valid 3-job JSON with fence stripping and portal detection', () => {
    const r = validateMarketJson('```json\n' + good + '\n```');
    expect(r.valid).toBe(true);
    expect(r.jobs).toHaveLength(3);
    expect(r.jobs[0].portalFamily).toBe('greenhouse');
    expect(r.jobs[1].portalFamily).toBe('lever');
    expect(r.jobs[2].portalFamily).toBe('workday');
  });

  it('drops http-only urls, title-less entries, and duplicates with stats', () => {
    const r = validateMarketJson(JSON.stringify([
      { title: 'A', company: 'X', applyUrl: 'http://insecure.example.com/j/1' },
      { company: 'NoTitle Inc', applyUrl: 'https://example.com/j/2' },
      { title: 'B', company: 'Y', applyUrl: 'https://example.com/j/3' },
      { title: 'B', company: 'Y', applyUrl: 'https://example.com/j/3-dup' },
    ]));
    expect(r.valid).toBe(true);
    expect(r.jobs).toHaveLength(1);
    expect(r.stats.droppedInvalidUrl).toBe(1);
    expect(r.stats.droppedMissingTitle).toBe(1);
    expect(r.stats.duplicates).toBe(1);
  });

  it('fails when every entry is invalid', () => {
    const r = validateMarketJson(JSON.stringify([{ title: 'A', company: 'X', applyUrl: 'not-a-url' }]));
    expect(r.valid).toBe(false);
    expect(r.error).toContain('dropped');
  });

  it('detectPortalFamily covers the major ATS hosts', () => {
    expect(detectPortalFamily('https://myworkdayjobs.com/x')).toBe('workday');
    expect(detectPortalFamily('https://wellfound.com/jobs/1')).toBe('wellfound');
    expect(detectPortalFamily('https://instahyre.com/job-1')).toBe('instahyre');
    expect(detectPortalFamily('https://careers.example.com/x')).toBe('other');
  });
});
