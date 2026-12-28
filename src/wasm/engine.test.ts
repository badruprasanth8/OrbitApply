import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { initWasmEngine, getWasmEngineState, analyzeResume, scoreJobsWithWasm, generateTailoredCoverNote } from './engine';
import type { JobListing, ResumeProfile } from '../types';

const wasmBytes = new Uint8Array(readFileSync(path.join(__dirname, '..', '..', 'public', 'wasm', 'scanner.wasm')));

const strongProfile: ResumeProfile = {
  fullName: 'Ada Lovelace',
  headline: 'Senior Software Engineer',
  email: 'ada@example.com',
  phone: '+1 555 0100',
  location: 'Remote',
  linkedInUrl: 'https://linkedin.com/in/ada',
  portfolioUrl: '',
  targetRoles: ['Senior Software Engineer'],
  preferredLocations: ['Remote'],
  workMode: 'remote',
  minSalary: 120000,
  yearsExperience: 8,
  summary:
    'Senior software engineer with deep experience building scalable distributed systems. ' +
    'Led teams shipping high-impact products used by millions. Skills span typescript, react, node.js and aws.',
  skills: ['typescript', 'react', 'node.js', 'aws', 'postgresql', 'graphql', 'docker', 'kubernetes'],
  experience: [
    {
      id: 'e1',
      role: 'Senior Software Engineer',
      company: 'TechCorp',
      duration: '2019 - Present',
      highlights: [
        'Led migration to microservices, reducing latency by 40% across 12 services',
        'Built CI/CD pipeline that increased deploy frequency 3x and saved $200k annually',
        'Scaled platform to 5 million users, improving uptime to 99.99%',
      ],
    },
  ],
  education: 'B.S. Computer Science, MIT',
  approved: true,
};

const weakProfile: ResumeProfile = {
  fullName: '',
  headline: '',
  email: '',
  phone: '',
  location: '',
  linkedInUrl: '',
  portfolioUrl: '',
  targetRoles: [],
  preferredLocations: [],
  workMode: 'any',
  minSalary: 0,
  yearsExperience: 0,
  summary: '',
  skills: [],
  experience: [],
  education: '',
  approved: false,
};

function rawJob(overrides: Partial<JobListing>): Omit<JobListing, 'matchScore' | 'matchedSkills' | 'missingSkills' | 'status'> {
  return {
    id: overrides.id ?? 'j1',
    title: overrides.title ?? 'Senior Software Engineer',
    company: overrides.company ?? 'Acme',
    location: overrides.location ?? 'Remote',
    remote: overrides.remote ?? true,
    salaryMin: overrides.salaryMin ?? 140000,
    salaryMax: overrides.salaryMax ?? 190000,
    salaryLabel: overrides.salaryLabel ?? '$140k – $190k',
    source: overrides.source ?? 'Remotive',
    dataOrigin: overrides.dataOrigin ?? 'live-api',
    url: overrides.url ?? 'https://example.com/job',
    postedAt: overrides.postedAt ?? new Date().toISOString(),
    description: overrides.description ?? '',
    requiredSkills: overrides.requiredSkills ?? [],
  };
}

describe('wasm engine', () => {
  beforeAll(async () => {
    const mode = await initWasmEngine(wasmBytes);
    expect(mode).toBe('wasm');
  });

  it('loads real WebAssembly, not the fallback', () => {
    const state = getWasmEngineState();
    expect(state.loaded).toBe(true);
    expect(state.mode).toBe('wasm');
  });

  it('scores a strong resume higher than a weak one', () => {
    const strong = analyzeResume(strongProfile);
    const weak = analyzeResume(weakProfile);
    expect(strong.engine).toBe('wasm');
    expect(strong.overallScore).toBeGreaterThan(weak.overallScore);
    expect(strong.atsScore).toBeGreaterThan(weak.atsScore);
    expect(strong.metricCount).toBeGreaterThan(0);
    expect(strong.actionVerbCount).toBeGreaterThan(0);
    expect(strong.readyToScan).toBe(true);
    expect(weak.readyToScan).toBe(false);
    expect(strong.computeTimeUs).toBeGreaterThanOrEqual(0);
  });

  it('ranks high-overlap jobs above mismatched jobs with correct skill diff', () => {
    const good = rawJob({
      id: 'good',
      title: 'Senior Software Engineer',
      description: 'Build typescript react node.js services on aws with postgresql and graphql',
      requiredSkills: ['typescript', 'react', 'node.js', 'aws'],
    });
    const bad = rawJob({
      id: 'bad',
      title: 'Senior Accountant',
      description: 'Manage ledgers, payroll, accounting reconciliations and tax filings',
      requiredSkills: ['accounting', 'excel', 'finance'],
    });
    const { jobs, engine, computeTimeUs } = scoreJobsWithWasm(strongProfile, [bad, good]);
    expect(engine).toBe('wasm');
    expect(computeTimeUs).toBeGreaterThanOrEqual(0);
    expect(jobs[0].id).toBe('good');
    const goodJob = jobs.find((j) => j.id === 'good')!;
    const badJob = jobs.find((j) => j.id === 'bad')!;
    expect(goodJob.matchScore).toBeGreaterThan(badJob.matchScore);
    expect(goodJob.matchedSkills.sort()).toEqual(['aws', 'node.js', 'react', 'typescript'].sort());
    expect(goodJob.missingSkills).toEqual([]);
    expect(badJob.missingSkills.sort()).toEqual(['accounting', 'excel', 'finance'].sort());
  });

  it('generates a personalized cover note referencing matched skills', () => {
    const { jobs } = scoreJobsWithWasm(strongProfile, [
      rawJob({ id: 'g', requiredSkills: ['typescript', 'react'] }),
    ]);
    const note = generateTailoredCoverNote(strongProfile, jobs[0]);
    expect(note).toContain('Ada Lovelace');
    expect(note).toContain('Acme');
    expect(note.toLowerCase()).toContain('typescript');
  });

  it('wasm and js-fallback agree on identical inputs', async () => {
    // users whose browsers reject the wasm binary (CSP, stale cache, old
    // engines) silently fall back to the JS implementation — the two must
    // produce identical scores or the product lies differently to different
    // users. Analyze in wasm mode, force fallback with invalid bytes,
    // re-analyze, compare.
    const wasmStrong = analyzeResume(strongProfile);
    const wasmWeak = analyzeResume(weakProfile);
    const fallbackMode = await initWasmEngine(new Uint8Array([1, 2, 3]));
    expect(fallbackMode).toBe('js-fallback');
    const jsStrong = analyzeResume(strongProfile);
    const jsWeak = analyzeResume(weakProfile);
    for (const key of ['overallScore', 'atsScore', 'impactScore', 'structureScore'] as const) {
      expect(jsStrong[key], `strong.${key}`).toBe(wasmStrong[key]);
      expect(jsWeak[key], `weak.${key}`).toBe(wasmWeak[key]);
    }
    // restore wasm for any later tests
    await initWasmEngine(wasmBytes);
  });

});
