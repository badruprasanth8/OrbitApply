import type { JobListing, ResumeProfile } from '../types';

export interface InterviewPrepBrief {
  jobTitle: string;
  company: string;
  gapDefense: Array<{ gapSkill: string; defense: string; adjacentMetric: string | null }>;
  verifiedStrengths: Array<{ skill: string; evidence: string | null }>;
  recruiterNote: string;
  questionsToExpect: string[];
}

/** Extract a quantified metric highlight mentioning (or adjacent to) a skill. */
function metricEvidence(profile: ResumeProfile, needles: string[]): string | null {
  const metricRe = /\d+%|\$?\d[\d,.]*[kKmM+]*|\d+x|\d+\+/;
  for (const exp of profile.experience) {
    for (const h of exp.highlights) {
      if (!metricRe.test(h)) continue;
      const lower = h.toLowerCase();
      if (needles.length === 0 || needles.some((n) => lower.includes(n))) return h;
    }
  }
  return null;
}

const ADJACENCY: Record<string, string[]> = {
  kubernetes: ['docker', 'ci/cd', 'terraform', 'aws', 'devops'],
  aws: ['docker', 'terraform', 'linux', 'ci/cd'],
  python: ['pandas', 'sql', 'machine learning', 'fastapi'],
  'machine learning': ['python', 'pandas', 'nlp', 'tensorflow', 'pytorch'],
  go: ['microservices', 'docker', 'kubernetes', 'grpc'],
  rust: ['webassembly', 'c++', 'systems'],
  java: ['spring', 'kotlin', 'microservices'],
  vue: ['react', 'javascript', 'typescript'],
  angular: ['typescript', 'javascript', 'rxjs'],
  graphql: ['rest', 'node.js', 'api'],
};

/**
 * Build an interview prep brief coaching the candidate on defending honest skill gaps
 * using adjacent verified metrics — zero fabrication: every strength cites real profile evidence.
 */
export function buildInterviewPrep(profile: ResumeProfile, job: JobListing): InterviewPrepBrief {
  const owned = new Set(profile.skills.map((s) => s.toLowerCase()));
  const matched = new Set((job.matchedSkills ?? []).map((s) => s.toLowerCase()));
  const required = job.requiredSkills ?? [];
  const gaps = required.filter((s) => !owned.has(s.toLowerCase()) && !matched.has(s.toLowerCase()));
  const verified = required.filter((s) => owned.has(s.toLowerCase()) || matched.has(s.toLowerCase()));

  const gapDefense = gaps.slice(0, 5).map((gap) => {
    const adj = ADJACENCY[gap.toLowerCase()] ?? [];
    const adjacentOwned = adj.filter((a) => owned.has(a));
    const evidence = metricEvidence(profile, adjacentOwned.length > 0 ? adjacentOwned : adj);
    const defense = adjacentOwned.length > 0
      ? `No direct ${gap} production work — pivot to adjacent verified experience in ${adjacentOwned.join(' + ')} and frame a 2-week ramp plan`
      : evidence
        ? `No direct ${gap} experience — anchor on transferable system-design depth and this verified outcome`
        : `No verified ${gap} evidence — be honest, then demonstrate learning velocity with a concrete example of a skill you self-taught recently`;
    return { gapSkill: gap, defense, adjacentMetric: evidence };
  });

  const verifiedStrengths = verified.slice(0, 6).map((skill) => ({
    skill,
    evidence: metricEvidence(profile, [skill.toLowerCase()]),
  }));

  const topMetric = metricEvidence(profile, []) ?? 'your strongest quantified outcome';
  const recruiterNote =
    `Hi — I recently applied for the ${job.title} role at ${job.company}. ` +
    `My background in ${verified.slice(0, 3).join(', ') || profile.headline} maps directly to the role's core requirements — ` +
    `for example, I ${topMetric.replace(/^[A-Z]/, (c) => c.toLowerCase())}. ` +
    `I'd welcome a short conversation about where I can create the fastest impact.`;

  const questionsToExpect = [
    ...(gaps.length > 0 ? [`"I see the role needs ${gaps[0]} — walk me through your experience with it"`] : []),
    `"Tell me about a time you owned a project end-to-end" — anchor with: ${topMetric.slice(0, 90)}`,
    `"Why ${job.company} specifically?" — reference their ${job.source} posting requirements: ${required.slice(0, 3).join(', ') || 'core stack'}`,
    `"Where do you want to grow?" — honestly frame gaps as your growth edge: ${gaps.slice(0, 2).join(', ') || 'deepening system design'}`,
  ];

  return { jobTitle: job.title, company: job.company, gapDefense, verifiedStrengths, recruiterNote, questionsToExpect };
}
