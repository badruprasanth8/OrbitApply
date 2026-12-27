import { describe, expect, it } from 'vitest';
// @ts-ignore — plain-ESM module without type declarations
import { buildRulesExplanation, explainMatch } from './explain.mjs';

const RESUME = `Avery Bennett
avery@example.com
Skills: React, TypeScript, Node.js, PostgreSQL
Built a hiring dashboard in React and TypeScript that cut screening time by 40 percent.
Worked with Node.js services backed by PostgreSQL for five years.`;

const items = [
  { skill: 'React', level: 'must', found: true, evidence: [{ line: 4, quote: 'Built a hiring dashboard in React and TypeScript that cut screening time by 40 percent.', term: 'React' }] },
  { skill: 'TypeScript', level: 'must', found: true, evidence: [{ line: 3, quote: 'Skills: React, TypeScript, Node.js, PostgreSQL', term: 'TypeScript' }] },
  { skill: 'Kafka', level: 'must', found: false, evidence: [] },
];
const notFound = ['Kafka'];

const base = { score: 67, items, notFound, gates: [], gateStatus: 'unknown', resumeText: RESUME, jdTitle: 'Frontend Engineer' };

describe('buildRulesExplanation', () => {
  it('states exact counts and never embellishes', () => {
    const out = buildRulesExplanation(base);
    expect(out.source).toBe('rules');
    expect(out.summary).toContain('2 of 3 requirements');
    expect(out.summary).toContain('67 out of 100');
    expect(out.summary).toContain('Kafka');
    expect(out.strengths[0].skill).toBe('React');
    expect(out.strengths[0].evidence).toContain('React and TypeScript');
  });
});

describe('explainMatch trust shield', () => {
  it('accepts a well-formed llm explanation', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({
        summary: 'This candidate scored 67 out of 100. Evidence in the resume text supports React and TypeScript experience.',
        strengths: [{ skill: 'React', quote: 'Built a hiring dashboard in React and TypeScript that cut screening time by 40 percent.' }],
        gaps: ['Kafka'],
        read: 'partial-evidence',
      }),
    });
    // @ts-ignore
    const out = await explainMatch(base, { chat });
    expect(out.source).toBe('llm');
    expect(out.summary).toContain('67');
    expect(out.strengths[0].evidence).toContain('hiring dashboard');
  });

  it('rejects llm output with a number that is not in the evidence', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({
        summary: 'This candidate has 12 years of experience and scored 67.',
        strengths: [{ skill: 'React', quote: 'Built a hiring dashboard in React and TypeScript that cut screening time by 40 percent.' }],
        gaps: ['Kafka'],
      }),
    });
    // @ts-ignore
    const out = await explainMatch(base, { chat });
    expect(out.source).toBe('rules');
    expect(out.llmError).toContain('trust-shield');
  });

  it('rejects llm output quoting text that is not verbatim in the resume', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({
        summary: 'Scored 67 out of 100.',
        strengths: [{ skill: 'React', quote: 'Led a team of thirty engineers building React apps.' }],
        gaps: ['Kafka'],
      }),
    });
    // @ts-ignore
    const out = await explainMatch(base, { chat });
    expect(out.source).toBe('rules');
    expect(out.llmError).toContain('quote-not-verbatim');
  });

  it('rejects llm output listing a gap the matcher never evaluated', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({
        summary: 'Scored 67 out of 100.',
        strengths: [{ skill: 'React', quote: 'Built a hiring dashboard in React and TypeScript that cut screening time by 40 percent.' }],
        gaps: ['Kubernetes'],
      }),
    });
    // @ts-ignore
    const out = await explainMatch(base, { chat });
    expect(out.source).toBe('rules');
    expect(out.llmError).toContain('trust-shield');
  });

  it('falls back honestly when the provider is not configured', async () => {
    const chat = async () => ({ ok: false, provider: 'none', error: 'not configured' });
    // @ts-ignore
    const out = await explainMatch(base, { chat });
    expect(out.source).toBe('rules');
    expect(out.llmError).toBe('not configured');
  });

  it('falls back honestly when the llm returns unparseable output', async () => {
    const chat = async () => ({ ok: true, provider: 'test', content: 'sorry, I cannot help with that' });
    // @ts-ignore
    const out = await explainMatch(base, { chat });
    expect(out.source).toBe('rules');
    expect(out.llmError).toBe('unparseable llm output');
  });

  it('rejects fabricated gaps when the matcher found everything', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({
        summary: 'Scored 67 out of 100.',
        strengths: [{ skill: 'React', quote: 'Built a hiring dashboard in React and TypeScript that cut screening time by 40 percent.' }],
        gaps: ['TypeScript'],
      }),
    });
    const noGaps = { ...base, notFound: [] };
    // @ts-ignore
    const out = await explainMatch(noGaps, { chat });
    expect(out.source).toBe('rules');
    expect(out.llmError).toContain('trust-shield');
  });

  it('rejects a summary inventing a skill the matcher never evaluated', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({
        summary: 'Scored 67 out of 100. Strong Kubernetes background evident.',
        strengths: [{ skill: 'React', quote: 'Built a hiring dashboard in React and TypeScript that cut screening time by 40 percent.' }],
        gaps: ['Kafka'],
        mentionedSkills: ['React', 'Kubernetes'],
      }),
    });
    // @ts-ignore
    const out = await explainMatch(base, { chat });
    expect(out.source).toBe('rules');
    expect(out.llmError).toContain('trust-shield');
  });
});

describe('redactExplanation', () => {
  it('removes name, email and phone from a valid explanation', async () => {
    const { redactExplanation } = await import('./explain.mjs');
    const dirty = {
      source: 'llm',
      summary: 'Avery Bennett (avery@example.com, +1 415 555 0132) scored 67 out of 100.',
      strengths: [{ skill: 'React', evidence: 'Avery Bennett built dashboards — avery@example.com' }],
      gaps: [],
    };
    // @ts-ignore
    const clean = redactExplanation(dirty, { displayName: 'Avery Bennett' });
    expect(clean.summary).not.toContain('Avery');
    expect(clean.summary).not.toContain('avery@example.com');
    expect(clean.summary).not.toContain('415 555 0132');
    expect(clean.strengths[0].evidence).not.toContain('Avery');
    expect(clean.strengths[0].evidence).not.toContain('@');
  });

  it('keeps employment date ranges while still redacting phones', async () => {
    const { redactExplanation } = await import('./explain.mjs');
    // @ts-ignore
    const out = redactExplanation({ source: 'rules', summary: 'Worked 2019 - 2022 at a bank. Phone +1 415 555 0132.', strengths: [], gaps: [] }, {});
    expect(out.summary).toContain('2019 - 2022');
    expect(out.summary).not.toContain('415 555 0132');
  });

  it('accepts a declared alias that the matcher used as evidence term', async () => {
    const withAlias = {
      ...base,
      items: [{ skill: 'Kubernetes', level: 'must', found: true, evidence: [{ line: 3, quote: 'Skills: React, TypeScript, Node.js, PostgreSQL', term: 'K8s' }] }],
    };
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({
        summary: 'Scored 67 out of 100. K8s experience is evidenced.',
        strengths: [{ skill: 'Kubernetes', quote: 'Skills: React, TypeScript, Node.js, PostgreSQL' }],
        gaps: [],
        mentionedSkills: ['k8s', 'kubernetes'],
      }),
    });
    // @ts-ignore
    const out = await explainMatch(withAlias, { chat });
    expect(out.source).toBe('llm');
  });

  it('does not let digits inside skill names satisfy the digit gate', async () => {
    const chat = async () => ({
      ok: true,
      provider: 'test',
      content: JSON.stringify({
        summary: 'Brings 8 years of Kubernetes experience.',
        strengths: [],
        gaps: [],
        mentionedSkills: [],
      }),
    });
    // @ts-ignore — 'k8s' as evidence term supplies a bare 8 digit; the claim must still fall back
    const out = await explainMatch({
      ...base,
      items: [{ skill: 'Kubernetes', level: 'must', found: true, evidence: [{ line: 3, quote: 'Skills: React, TypeScript, Node.js, PostgreSQL', term: 'K8s' }] }],
    }, { chat });
    expect(out.source).toBe('rules');
  });

  it('redacts short-format phone numbers in hide-names mode', async () => {
    const { redactExplanation } = await import('./explain.mjs');
    // @ts-ignore
    const out = redactExplanation({ source: 'rules', summary: 'Reachable at 5550 1324 about the role.', strengths: [], gaps: [] }, {});
    expect(out.summary).not.toContain('5550 1324');
  });

  it('keeps certification dates in hide-names mode', async () => {
    const { redactExplanation } = await import('./explain.mjs');
    // @ts-ignore
    const out = redactExplanation({ source: 'rules', summary: 'AWS certified 2024-09-15, renewed 10/2024.', strengths: [], gaps: [] }, {});
    expect(out.summary).toContain('2024-09-15');
  });

  it('redacts phone numbers grouped like ISO dates', async () => {
    const { redactExplanation } = await import('./explain.mjs');
    // @ts-ignore — 5550-13-24 is not a valid date (year 5550, month 13)
    const out = redactExplanation({ source: 'rules', summary: 'Call 5550-13-24 or 55-50-1324 today.', strengths: [], gaps: [] }, {});
    expect(out.summary).not.toContain('5550-13-24');
    expect(out.summary).not.toContain('55-50-1324');
  });

  it('keeps hyphenated US/EU dates in hide-names mode', async () => {
    const { redactExplanation } = await import('./explain.mjs');
    // @ts-ignore
    const out = redactExplanation({ source: 'rules', summary: 'Certified 09-15-2024, renewed 15-09-2025.', strengths: [], gaps: [] }, {});
    expect(out.summary).toContain('09-15-2024');
    expect(out.summary).toContain('15-09-2025');
  });

  it('names the actual gates in the rules fallback', async () => {
    const { buildRulesExplanation } = await import('./explain.mjs');
    // @ts-ignore — evaluateGates names its entries gate, not label/type
    const out = buildRulesExplanation({ ...base, gates: [{ gate: 'workAuthorization', status: 'fail' }, { gate: 'location', status: 'unknown' }] });
    expect(out.summary).toContain('workAuthorization');
    expect(out.summary).not.toContain('entered: .');
  });
});



