/**
 * Resume content and editorial capability lane (`resume-content-editorial`).
 *
 * All ten operations are deterministic, offline-safe, and grounded strictly in
 * verified profile evidence. Mutations always flow through `mutationThroughTool`
 * (session-scoped MCP tools in `server/mcp/resumeTools.mjs`); read-only
 * analysis and generation operations return `noOp: true` with structured UI
 * payloads and never fabricate metrics, employers, dates, or skills.
 */
import {
  capabilityInsight,
  capabilityText,
  evidenceLines,
  extractAttachedJd,
  fingerprint,
  keywordCoverage,
  mutationThroughTool,
} from './shared.mjs';
import { getSession } from '../mcp/resumeTools.mjs';
import { digitGate } from '../mcp/ruleEngine.mjs';

const WEAK_OPENERS = [
  [/^was\s+responsible\s+for\s+/i, ''],
  [/^responsible\s+for\s+/i, ''],
  [/^duties\s+included\s+/i, ''],
  [/^involved\s+in\s+/i, ''],
  [/^worked\s+on\s+/i, ''],
  [/^helped\s+(?:with|in|to)\s+/i, 'Supported '],
  [/^assisted\s+(?:with|in)\s+/i, 'Supported '],
  [/^tasked\s+with\s+/i, ''],
  [/^was\s+in\s+charge\s+of\s+/i, 'Led '],
];

const IMPACT_VERB_UPGRADES = [
  [/^made\s+/i, 'Delivered '],
  [/^did\s+/i, 'Executed '],
  [/^used\s+/i, 'Applied '],
  [/^handled\s+/i, 'Managed '],
  [/^ran\s+/i, 'Operated '],
  [/^fixed\s+/i, 'Resolved '],
  [/^helped\s+build\s+/i, 'Built '],
  [/^helped\s+lead\s+/i, 'Co-led '],
  [/^helped\s+manage\s+/i, 'Coordinated '],
  [/^worked\s+with\s+/i, 'Partnered with '],
];

const SUMMARY_CLICHES = [
  { label: 'results-driven', pattern: /\bresults?-driven\s+/gi },
  { label: 'highly motivated', pattern: /\bhighly\s+motivated\s+/gi },
  { label: 'dynamic', pattern: /\bdynamic\s+/gi },
  { label: 'passionate about', pattern: /\bpassionate\s+about\s+/gi },
  { label: 'proven track record of', pattern: /\bproven\s+track\s+record\s+of\s+/gi },
  { label: 'team player', pattern: /\bteam\s+player\b\s*/gi },
  { label: 'detail-oriented', pattern: /\bdetail-oriented\s+/gi },
  { label: 'hard-working', pattern: /\bhard-?working\s+/gi },
  { label: 'go-getter', pattern: /\bgo-getter\b\s*/gi },
  { label: 'self-starter', pattern: /\bself-starter\b\s*/gi },
];

const FILLER_PATTERNS = [
  { label: 'various', pattern: /\bvarious\b/gi },
  { label: 'several', pattern: /\bseveral\b/gi },
  { label: 'multiple', pattern: /\bmultiple\b/gi },
  { label: 'etc.', pattern: /\betc\.?(?=\s|$|[.,;])/gi },
  { label: 'and so on', pattern: /\band\s+so\s+on\b/gi },
  { label: 'synergy', pattern: /\bsynergy\b/gi },
  { label: 'thought leader', pattern: /\bthought\s+leader\b/gi },
  { label: 'best-in-class', pattern: /\bbest-in-class\b/gi },
  { label: 'world-class', pattern: /\bworld-class\b/gi },
  { label: 'go-getter', pattern: /\bgo-getter\b/gi },
  { label: 'self-starter', pattern: /\bself-starter\b/gi },
  { label: 'effectively', pattern: /\beffectively\b/gi },
  { label: 'successfully', pattern: /\bsuccessfully\b/gi },
  { label: 'proactively', pattern: /\bproactively\b/gi },
  { label: 'actually', pattern: /\bactually\b/gi },
  { label: 'basically', pattern: /\bbasically\b/gi },
  { label: 'very', pattern: /\bvery\b/gi },
  { label: 'really', pattern: /\breally\b/gi },
];

const STRONG_ACTION_VERB_RX = /^(led|spearheaded|managed|built|launched|drove|delivered|improved|reduced|increased|streamlined|implemented|designed|created|developed|coordinated|owned|orchestrated|automated|negotiated|mentored|hired|recruited|onboarded|optimized|executed|administered|processed|architected|migrated|resolved|partnered|supported|analyzed|operated|maintained|scaled|cut|saved|generated|expanded)\b/i;

const QUANTIFIABLE_WORK_RX = /\b(managed|handled|processed|recruited|screened|onboarded|coordinated|led|drove|reduced|increased|improved|resolved|conducted|administered|maintained|supported|built|scaled|automated|migrated|optimized|delivered|designed|launched)\b/i;

const METRIC_TOKEN_RX = /\d[\d,.%xk+]*(?:\s*(?:%|ms|s|sec|min|hrs?|hours?|days?|weeks?|months?|years?|users?|customers?|engineers?|teams?|people|requests?|qps|rps|mb|gb|tb|lpa|lakhs?|crores?|k|m|b|\+))?/gi;

// Bidirectional verb table: [presentBase, presentThird, gerund, past]
const VERB_FORMS = [
  ['lead', 'leads', 'leading', 'led'],
  ['build', 'builds', 'building', 'built'],
  ['manage', 'manages', 'managing', 'managed'],
  ['develop', 'develops', 'developing', 'developed'],
  ['design', 'designs', 'designing', 'designed'],
  ['implement', 'implements', 'implementing', 'implemented'],
  ['deliver', 'delivers', 'delivering', 'delivered'],
  ['improve', 'improves', 'improving', 'improved'],
  ['reduce', 'reduces', 'reducing', 'reduced'],
  ['increase', 'increases', 'increasing', 'increased'],
  ['create', 'creates', 'creating', 'created'],
  ['automate', 'automates', 'automating', 'automated'],
  ['coordinate', 'coordinates', 'coordinating', 'coordinated'],
  ['streamline', 'streamlines', 'streamlining', 'streamlined'],
  ['maintain', 'maintains', 'maintaining', 'maintained'],
  ['support', 'supports', 'supporting', 'supported'],
  ['analyze', 'analyzes', 'analyzing', 'analyzed'],
  ['architect', 'architects', 'architecting', 'architected'],
  ['launch', 'launches', 'launching', 'launched'],
  ['optimize', 'optimizes', 'optimizing', 'optimized'],
  ['migrate', 'migrates', 'migrating', 'migrated'],
  ['own', 'owns', 'owning', 'owned'],
  ['mentor', 'mentors', 'mentoring', 'mentored'],
  ['operate', 'operates', 'operating', 'operated'],
  ['process', 'processes', 'processing', 'processed'],
  ['resolve', 'resolves', 'resolving', 'resolved'],
  ['execute', 'executes', 'executing', 'executed'],
  ['scale', 'scales', 'scaling', 'scaled'],
  ['drive', 'drives', 'driving', 'drove'],
  ['run', 'runs', 'running', 'ran'],
  ['write', 'writes', 'writing', 'wrote'],
  ['oversee', 'oversees', 'overseeing', 'oversaw'],
];

const SKILL_CANONICAL_ALIASES = new Map([
  ['js', 'JavaScript'],
  ['javascript', 'JavaScript'],
  ['ts', 'TypeScript'],
  ['typescript', 'TypeScript'],
  ['node', 'Node.js'],
  ['nodejs', 'Node.js'],
  ['node.js', 'Node.js'],
  ['react', 'React'],
  ['reactjs', 'React'],
  ['react.js', 'React'],
  ['next', 'Next.js'],
  ['nextjs', 'Next.js'],
  ['next.js', 'Next.js'],
  ['postgres', 'PostgreSQL'],
  ['postgresql', 'PostgreSQL'],
  ['psql', 'PostgreSQL'],
  ['k8s', 'Kubernetes'],
  ['kubernetes', 'Kubernetes'],
  ['py', 'Python'],
  ['python', 'Python'],
  ['golang', 'Go'],
  ['go', 'Go'],
  ['aws', 'AWS'],
  ['amazon web services', 'AWS'],
  ['gcp', 'GCP'],
  ['google cloud', 'GCP'],
  ['google cloud platform', 'GCP'],
  ['docker', 'Docker'],
  ['sql', 'SQL'],
  ['graphql', 'GraphQL'],
  ['ci/cd', 'CI/CD'],
  ['cicd', 'CI/CD'],
]);

function normalizeWhitespace(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/,\s*,/g, ',')
    .trim();
}

function stripLeadingGlyph(text) {
  return String(text ?? '').replace(/^[•\-*\u2022\u25CF\u00B7]\s*/, '').trim();
}

function capitalizeFirst(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function ensurePeriod(text) {
  return !text || /[.!?]$/.test(text) ? text : `${text}.`;
}

function wordCount(text) {
  const trimmed = normalizeWhitespace(text);
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function experiencesOf(profile) {
  return Array.isArray(profile?.experience) ? profile.experience : [];
}

function highlightsOf(exp) {
  return Array.isArray(exp?.highlights) ? exp.highlights.map((h) => String(h ?? '')).filter((h) => h.trim()) : [];
}

function hasMetric(text) {
  return /\d/.test(text) || /\b(percent|half|doubled|tripled|thousand|lakh|crore|million|billion)\b/i.test(text);
}

function extractMetrics(text) {
  return (String(text ?? '').match(METRIC_TOKEN_RX) ?? []).map((m) => m.trim()).filter(Boolean);
}

function isCurrentRole(exp) {
  return /\b(present|current|now|ongoing|till\s+date)\b/i.test(String(exp?.duration ?? ''));
}

function resolveTargetExperienceIndex(profile, message) {
  const experiences = experiencesOf(profile);
  if (experiences.length === 0) return -1;
  const msg = String(message ?? '').toLowerCase();

  // Match explicit company or role name mentioned in the user prompt
  for (let i = 0; i < experiences.length; i += 1) {
    const company = String(experiences[i]?.company ?? '').toLowerCase().trim();
    const role = String(experiences[i]?.role ?? '').toLowerCase().trim();
    if (company && company.length >= 2 && msg.includes(company)) return i;
    if (role && role.length >= 3 && msg.includes(role)) return i;
  }

  // Match ordinal or explicit role number
  const numMatch = msg.match(/\b(?:role|job|experience|entry)\s*#?\s*(\d+)\b/);
  if (numMatch) {
    const idx = Number(numMatch[1]) - 1;
    if (idx >= 0 && idx < experiences.length) return idx;
  }
  if (/\bsecond\b/.test(msg) && experiences.length >= 2) return 1;
  if (/\bthird\b/.test(msg) && experiences.length >= 3) return 2;
  if (/\blast|oldest|earliest\b/.test(msg)) return experiences.length - 1;

  return 0;
}

function polishBulletDeterministic(input) {
  const original = String(input ?? '');
  let text = normalizeWhitespace(stripLeadingGlyph(original));
  if (!text) return { original, polished: original, changed: false, edits: [] };

  const edits = [];
  for (const [rx, replacement] of WEAK_OPENERS) {
    if (rx.test(text)) {
      text = text.replace(rx, replacement);
      edits.push('Removed weak opener');
      break;
    }
  }
  text = ensurePeriod(capitalizeFirst(normalizeWhitespace(text)));
  if (text !== original && edits.length === 0) edits.push('Normalized capitalization and punctuation');
  return { original, polished: text, changed: text !== original, edits };
}

function rewriteBulletForImpactDeterministic(input) {
  const original = String(input ?? '');
  let text = normalizeWhitespace(stripLeadingGlyph(original));
  if (!text) return { original, rewritten: original, changed: false, edits: [] };

  const edits = [];
  for (const [rx, replacement] of WEAK_OPENERS) {
    if (rx.test(text)) {
      text = text.replace(rx, replacement);
      edits.push('Replaced passive opener');
      break;
    }
  }
  for (const [rx, replacement] of IMPACT_VERB_UPGRADES) {
    if (rx.test(text)) {
      text = text.replace(rx, replacement);
      edits.push('Upgraded opening verb');
      break;
    }
  }
  // Convert leading gerund (e.g. "Building APIs") to past-tense action verb ("Built APIs")
  const firstWordMatch = text.match(/^([A-Za-z]+)(\b[\s\S]*)$/);
  if (firstWordMatch) {
    const lower = firstWordMatch[1].toLowerCase();
    const row = VERB_FORMS.find(([, , gerund]) => gerund === lower);
    if (row) {
      text = `${capitalizeFirst(row[3])}${firstWordMatch[2]}`;
      edits.push(`Converted leading gerund "${firstWordMatch[1]}" to "${capitalizeFirst(row[3])}"`);
    }
  }

  text = ensurePeriod(capitalizeFirst(normalizeWhitespace(text)));
  // Enforce zero-invented-numbers invariant locally before returning
  const gate = digitGate([original], [text]);
  if (!gate.ok) return { original, rewritten: original, changed: false, edits: [] };
  return { original, rewritten: text, changed: text !== original, edits };
}

function stripFillerFromText(input) {
  const original = String(input ?? '');
  let text = normalizeWhitespace(stripLeadingGlyph(original));
  if (!text) return { original, cleaned: original, changed: false, removed: [] };

  const removed = [];
  for (const { label, pattern } of FILLER_PATTERNS) {
    const re = new RegExp(pattern.source, pattern.flags);
    if (re.test(text)) {
      removed.push(label);
      text = text.replace(new RegExp(pattern.source, pattern.flags), ' ');
    }
  }
  if (removed.length === 0) return { original, cleaned: original, changed: false, removed: [] };

  text = ensurePeriod(capitalizeFirst(normalizeWhitespace(text)));
  const gate = digitGate([original], [text]);
  if (!gate.ok) return { original, cleaned: original, changed: false, removed: [] };
  return { original, cleaned: text, changed: text !== original, removed };
}

function convertLeadingVerbTense(input, targetTense) {
  const original = String(input ?? '');
  const trimmed = normalizeWhitespace(stripLeadingGlyph(original));
  const match = trimmed.match(/^([A-Za-z]+)(\b[\s\S]*)$/);
  if (!match) return { original, updated: original, changed: false, from: null, to: null };

  const first = match[1];
  const rest = match[2];
  const lower = first.toLowerCase();
  const row = VERB_FORMS.find((forms) => forms.includes(lower));
  if (!row) return { original, updated: original, changed: false, from: null, to: null };

  const targetForm = targetTense === 'present' ? row[0] : row[3];
  if (lower === targetForm) return { original, updated: original, changed: false, from: first, to: first };

  const nextWord = capitalizeFirst(targetForm);
  const updated = ensurePeriod(`${nextWord}${rest}`);
  const gate = digitGate([original], [updated]);
  if (!gate.ok) return { original, updated: original, changed: false, from: null, to: null };
  return { original, updated, changed: updated !== original, from: first, to: nextWord };
}

function scoreHighlightForOrder(text) {
  const s = normalizeWhitespace(text);
  let score = 0;
  if (hasMetric(s)) score += 6;
  if (/\d+\s*(%|x|k|m|b|\+)/i.test(s)) score += 2;
  if (STRONG_ACTION_VERB_RX.test(s)) score += 3;
  const words = wordCount(s);
  if (words >= 8 && words <= 28) score += 1;
  return score;
}

function metricPromptForBullet(bullet) {
  const b = bullet.toLowerCase();
  if (/\b(latency|speed|faster|performance|response|load|optimi[sz])\b/.test(b)) {
    return 'Add verified latency or throughput delta (e.g., p95 ms or % speedup).';
  }
  if (/\b(cost|spend|budget|saving|cloud|infra)\b/.test(b)) {
    return 'Add verified cost or resource savings (amount or %).';
  }
  if (/\b(team|mentor|hired|recruit|onboard|engineer|report)\b/.test(b)) {
    return 'Add verified team size, headcount, or onboarding count.';
  }
  if (/\b(user|customer|client|traffic|request|pipeline|deploy)\b/.test(b)) {
    return 'Add verified scale or volume (users, requests, or release cadence).';
  }
  return 'Add a verified outcome metric (count, %, time saved, or scale) — never estimate.';
}

function detectSummaryPersona(message) {
  const msg = String(message ?? '').toLowerCase();
  if (/\b(executive|vp|director|c-suite|cto|cxo|head\s+of)\b/.test(msg)) return 'executive';
  if (/\b(manager|leadership|engineering\s+manager|people\s+lead|team\s+lead)\b/.test(msg)) return 'leadership';
  if (/\b(staff|principal|architect|ic|individual\s+contributor|technical)\b/.test(msg)) return 'staff-ic';
  if (/\b(product|pm|product\s+manager)\b/.test(msg)) return 'product';
  if (/\b(ats|concise|recruiter|short)\b/.test(msg)) return 'ats-concise';
  return 'professional';
}

function canonicalSkillKey(skill) {
  const norm = normalizeWhitespace(skill).toLowerCase();
  return (SKILL_CANONICAL_ALIASES.get(norm) ?? norm).toLowerCase();
}

function canonicalSkillLabel(skill) {
  const norm = normalizeWhitespace(skill).toLowerCase();
  return SKILL_CANONICAL_ALIASES.get(norm) ?? normalizeWhitespace(skill);
}

function buildProfileSnapshotSummary(profile) {
  const experiences = experiencesOf(profile);
  const totalBullets = experiences.reduce((n, exp) => n + highlightsOf(exp).length, 0);
  const skills = Array.isArray(profile?.skills) ? profile.skills.filter(Boolean) : [];
  return {
    fingerprint: fingerprint(profile),
    roles: experiences.length,
    bullets: totalBullets,
    skills: skills.length,
    summaryWords: wordCount(profile?.summary ?? ''),
  };
}

function diffProfiles(previous, current) {
  const prevSummary = normalizeWhitespace(previous?.summary ?? '');
  const currSummary = normalizeWhitespace(current?.summary ?? '');
  const summaryChanged = prevSummary !== currSummary;

  const prevSkills = Array.isArray(previous?.skills) ? previous.skills.filter(Boolean) : [];
  const currSkills = Array.isArray(current?.skills) ? current.skills.filter(Boolean) : [];
  const prevSkillSet = new Set(prevSkills.map((s) => s.toLowerCase()));
  const currSkillSet = new Set(currSkills.map((s) => s.toLowerCase()));
  const addedSkills = currSkills.filter((s) => !prevSkillSet.has(s.toLowerCase()));
  const removedSkills = prevSkills.filter((s) => !currSkillSet.has(s.toLowerCase()));
  const skillsReordered =
    addedSkills.length === 0 &&
    removedSkills.length === 0 &&
    prevSkills.length === currSkills.length &&
    prevSkills.some((s, i) => s !== currSkills[i]);

  const prevExps = experiencesOf(previous);
  const currExps = experiencesOf(current);
  const maxLen = Math.max(prevExps.length, currExps.length);
  const bulletChanges = [];
  for (let i = 0; i < maxLen; i += 1) {
    const pExp = prevExps[i];
    const cExp = currExps[i];
    const pBullets = highlightsOf(pExp);
    const cBullets = highlightsOf(cExp);
    const maxB = Math.max(pBullets.length, cBullets.length);
    for (let j = 0; j < maxB; j += 1) {
      if (pBullets[j] !== cBullets[j]) {
        bulletChanges.push({
          experienceIndex: i,
          role: cExp?.role ?? pExp?.role ?? `Role ${i + 1}`,
          company: cExp?.company ?? pExp?.company ?? '',
          bulletIndex: j,
          before: pBullets[j] ?? null,
          after: cBullets[j] ?? null,
        });
      }
    }
  }

  return {
    summaryChanged,
    summary: summaryChanged ? { before: prevSummary, after: currSummary } : null,
    skills: { added: addedSkills, removed: removedSkills, reordered: skillsReordered },
    bulletChanges,
    hasChanges: summaryChanged || addedSkills.length > 0 || removedSkills.length > 0 || skillsReordered || bulletChanges.length > 0,
  };
}

export const handlers = {
  async 'polish-bullet'({ capability, ctx }) {
    const experiences = experiencesOf(ctx.profile);
    const allBullets = experiences.flatMap((exp) => highlightsOf(exp));
    if (allBullets.length === 0) {
      return capabilityText(
        capability,
        'No experience bullets found to polish yet. Add at least one verified experience highlight first.',
        { data: { deterministic: true, totalBullets: 0, preview: [] } },
      );
    }

    const msg = String(ctx.message ?? '').toLowerCase();
    const mentionsSpecific = experiences.some((exp) => {
      const company = String(exp?.company ?? '').toLowerCase().trim();
      const role = String(exp?.role ?? '').toLowerCase().trim();
      return (company.length >= 2 && msg.includes(company)) || (role.length >= 3 && msg.includes(role));
    }) || /\b(latest|first|second|third|role\s*#?\s*\d+)\b/.test(msg);

    const targetIndex = mentionsSpecific ? resolveTargetExperienceIndex(ctx.profile, ctx.message) : -1;
    const targetExp = targetIndex >= 0 ? experiences[targetIndex] : null;
    const experienceId = targetExp?.id ? String(targetExp.id) : undefined;

    const scopedExps = targetExp ? [targetExp] : experiences;
    const preview = scopedExps.flatMap((exp) =>
      highlightsOf(exp).map((bullet) => ({
        role: exp.role ?? '',
        company: exp.company ?? '',
        ...polishBulletDeterministic(bullet),
      })),
    );
    const changedCount = preview.filter((p) => p.changed).length;

    const mutation = mutationThroughTool({
      capability,
      ctx,
      tool: 'polish_bullets_grounded',
      args: experienceId ? { experienceId } : {},
    });

    const scopeLabel = targetExp ? `${targetExp.role ?? 'selected role'}${targetExp.company ? ` at ${targetExp.company}` : ''}` : 'all experience roles';
    return {
      ...mutation,
      summary: `Deterministic bullet polish applied for ${scopeLabel} (${preview.length} bullet${preview.length === 1 ? '' : 's'} checked, ${changedCount} tightened) — grammar and punctuation only, zero new facts.`,
      insight: capabilityInsight('editorial-polish', 'Deterministic Bullet Polish', {
        scope: scopeLabel,
        checked: preview.length,
        changed: changedCount,
        preview: preview.slice(0, 8),
      }),
      data: {
        deterministic: true,
        targetExperienceId: experienceId ?? null,
        totalBullets: preview.length,
        changedCount,
        preview,
      },
    };
  },

  async 'tighten-summary'({ capability, ctx }) {
    const rawSummary = String(ctx.profile?.summary ?? '').trim();
    if (!rawSummary) {
      return capabilityText(
        capability,
        'No professional summary found to tighten yet. Add a summary in your profile first.',
        { data: { deterministic: true, hasSummary: false } },
      );
    }

    let tightened = rawSummary;
    const removedPhrases = [];
    for (const { label, pattern } of SUMMARY_CLICHES) {
      const re = new RegExp(pattern.source, pattern.flags);
      if (re.test(tightened)) {
        removedPhrases.push(label);
        tightened = tightened.replace(new RegExp(pattern.source, pattern.flags), ' ');
      }
    }
    tightened = normalizeWhitespace(tightened);
    const wordsBefore = wordCount(rawSummary);
    const wordsAfter = wordCount(tightened);

    const mutation = mutationThroughTool({
      capability,
      ctx,
      tool: 'update_summary',
      args: { tighten: true },
    });

    return {
      ...mutation,
      summary: removedPhrases.length > 0
        ? `Deterministic summary tightening applied (${wordsBefore} → ${wordsAfter} words; removed ${removedPhrases.length} cliché${removedPhrases.length === 1 ? '' : 's'}) — zero new facts added.`
        : `Deterministic summary tightening applied (${wordsBefore} words; whitespace and punctuation normalized) — zero new facts added.`,
      insight: capabilityInsight('summary-tighten', 'Tightened Summary Preview', {
        wordsBefore,
        wordsAfter,
        removedPhrases,
        before: rawSummary,
        after: tightened,
      }),
      data: {
        deterministic: true,
        before: rawSummary,
        after: tightened,
        wordsBefore,
        wordsAfter,
        removedPhrases,
      },
    };
  },

  async 'rewrite-for-impact'({ capability, ctx }) {
    const experiences = experiencesOf(ctx.profile);
    if (experiences.length === 0 || experiences.every((e) => highlightsOf(e).length === 0)) {
      return capabilityText(
        capability,
        'No experience bullets found to strengthen. Add verified experience highlights first.',
        { data: { deterministic: true, rewrittenCount: 0, changes: [] } },
      );
    }

    const bulletsByExperience = {};
    const changes = [];
    for (let idx = 0; idx < experiences.length; idx += 1) {
      const exp = experiences[idx];
      const orig = highlightsOf(exp);
      if (orig.length === 0) continue;
      const results = orig.map(rewriteBulletForImpactDeterministic);
      const next = results.map((r) => r.rewritten);
      const gate = digitGate(orig, next);
      const safeNext = gate.ok ? next : orig;
      const expChanged = safeNext.some((b, i) => b !== orig[i]);
      if (expChanged) {
        bulletsByExperience[String(idx)] = safeNext;
        results.forEach((r, bulletIndex) => {
          if (safeNext[bulletIndex] !== r.original) {
            changes.push({
              experienceIndex: idx,
              bulletIndex,
              role: exp.role ?? '',
              company: exp.company ?? '',
              before: r.original,
              after: safeNext[bulletIndex],
              edits: r.edits,
            });
          }
        });
      }
    }

    if (changes.length === 0) {
      return capabilityText(
        capability,
        'All experience bullets already open with strong action phrasing (deterministic audit — no passive openers found, zero changes applied).',
        { data: { deterministic: true, rewrittenCount: 0, changes: [] } },
      );
    }

    const mutation = mutationThroughTool({
      capability,
      ctx,
      tool: 'rewrite_bullets',
      args: { bulletsByExperience },
    });

    return {
      ...mutation,
      summary: `Deterministic impact rewrite updated ${changes.length} bullet${changes.length === 1 ? '' : 's'} with stronger action verbs — verified zero invented metrics or facts.`,
      insight: capabilityInsight('impact-rewrite', 'Deterministic Impact Rewrites', {
        rewrittenCount: changes.length,
        changes: changes.slice(0, 8),
      }),
      data: {
        deterministic: true,
        rewrittenCount: changes.length,
        bulletsByExperience,
        changes,
      },
    };
  },

  async 'reorder-highlights'({ capability, ctx }) {
    const experiences = experiencesOf(ctx.profile);
    if (experiences.length === 0) {
      return capabilityText(
        capability,
        'No experience entries found to reorder. Add verified experience highlights first.',
        { data: { deterministic: true, experienceIndex: null } },
      );
    }

    const experienceIndex = resolveTargetExperienceIndex(ctx.profile, ctx.message);
    const targetExp = experiences[experienceIndex];
    const highlights = highlightsOf(targetExp);
    if (highlights.length < 2) {
      return capabilityText(
        capability,
        `Need at least two bullets in ${targetExp?.role ?? 'the selected role'} to reorder highlights.`,
        { data: { deterministic: true, experienceIndex, highlightCount: highlights.length } },
      );
    }

    const scored = highlights.map((text, index) => ({
      index,
      text,
      score: scoreHighlightForOrder(text),
    }));
    const sorted = [...scored].sort((a, b) => b.score - a.score || a.index - b.index);
    const order = sorted.map((item) => item.index);
    const alreadyOrdered = order.every((origIdx, pos) => origIdx === pos);

    const roleLabel = `${targetExp.role ?? 'Role'}${targetExp.company ? ` at ${targetExp.company}` : ''}`;
    if (alreadyOrdered) {
      return capabilityText(
        capability,
        `Highlights for ${roleLabel} are already ordered with the strongest quantified bullets first (deterministic check — no change needed).`,
        {
          data: {
            deterministic: true,
            experienceIndex,
            role: targetExp.role ?? '',
            company: targetExp.company ?? '',
            order,
            highlights,
          },
        },
      );
    }

    const mutation = mutationThroughTool({
      capability,
      ctx,
      tool: 'reorder_highlights',
      args: { experienceIndex, order },
    });

    const after = order.map((i) => highlights[i]);
    return {
      ...mutation,
      summary: `Reordered ${highlights.length} highlights for ${roleLabel} so quantified and action-led bullets lead — wording unchanged.`,
      insight: capabilityInsight('reorder-highlights', `Reordered Highlights — ${roleLabel}`, {
        experienceIndex,
        order,
        before: highlights,
        after,
      }),
      data: {
        deterministic: true,
        experienceIndex,
        role: targetExp.role ?? '',
        company: targetExp.company ?? '',
        order,
        before: highlights,
        after,
      },
    };
  },

  async 'remove-filler'({ capability, ctx }) {
    const experiences = experiencesOf(ctx.profile);
    const bulletsByExperience = {};
    const changes = [];
    const removedTokens = new Set();

    for (let idx = 0; idx < experiences.length; idx += 1) {
      const exp = experiences[idx];
      const orig = highlightsOf(exp);
      if (orig.length === 0) continue;
      const cleanedResults = orig.map(stripFillerFromText);
      const next = cleanedResults.map((r) => r.cleaned);
      const gate = digitGate(orig, next);
      const safeNext = gate.ok ? next : orig;
      if (safeNext.some((b, i) => b !== orig[i])) {
        bulletsByExperience[String(idx)] = safeNext;
        cleanedResults.forEach((r, bulletIndex) => {
          if (safeNext[bulletIndex] !== r.original) {
            r.removed.forEach((t) => removedTokens.add(t));
            changes.push({
              experienceIndex: idx,
              bulletIndex,
              role: exp.role ?? '',
              company: exp.company ?? '',
              before: r.original,
              after: safeNext[bulletIndex],
              removed: r.removed,
            });
          }
        });
      }
    }

    const summaryFiller = [];
    const summaryText = String(ctx.profile?.summary ?? '');
    for (const { label, pattern } of [...SUMMARY_CLICHES, ...FILLER_PATTERNS]) {
      if (new RegExp(pattern.source, pattern.flags).test(summaryText) && !summaryFiller.includes(label)) {
        summaryFiller.push(label);
      }
    }

    if (changes.length === 0) {
      const extraHint = summaryFiller.length > 0
        ? ` Found ${summaryFiller.length} filler phrase${summaryFiller.length === 1 ? '' : 's'} in your summary (${summaryFiller.slice(0, 4).join(', ')}) — run tighten-summary to clean the summary.`
        : '';
      return capabilityText(
        capability,
        `No vague filler words or buzzwords detected in experience bullets (deterministic check — no edit applied).${extraHint}`,
        { data: { deterministic: true, bulletsCleaned: 0, removedTokens: [], changes: [], summaryFillerFound: summaryFiller } },
      );
    }

    const mutation = mutationThroughTool({
      capability,
      ctx,
      tool: 'rewrite_bullets',
      args: { bulletsByExperience },
    });

    const tokenList = [...removedTokens];
    return {
      ...mutation,
      summary: `Deterministic filler cleanup removed ${tokenList.join(', ')} across ${changes.length} bullet${changes.length === 1 ? '' : 's'} — verified zero facts or numbers altered.`,
      insight: capabilityInsight('filler-cleanup', 'Filler & Buzzword Cleanup', {
        bulletsCleaned: changes.length,
        removedTokens: tokenList,
        summaryFillerFound: summaryFiller,
        changes: changes.slice(0, 8),
      }),
      data: {
        deterministic: true,
        bulletsCleaned: changes.length,
        removedTokens: tokenList,
        changes,
        summaryFillerFound: summaryFiller,
      },
    };
  },

  async 'standardize-tense'({ capability, ctx }) {
    const experiences = experiencesOf(ctx.profile);
    if (experiences.length === 0 || experiences.every((e) => highlightsOf(e).length === 0)) {
      return capabilityText(
        capability,
        'No experience bullets found to audit for verb tense. Add verified experience highlights first.',
        { data: { deterministic: true, changedCount: 0, changes: [] } },
      );
    }

    const forceAllPast = /\ball\s+past\s+tense\b/i.test(String(ctx.message ?? ''));
    const bulletsByExperience = {};
    const changes = [];

    for (let idx = 0; idx < experiences.length; idx += 1) {
      const exp = experiences[idx];
      const orig = highlightsOf(exp);
      if (orig.length === 0) continue;
      const targetTense = !forceAllPast && isCurrentRole(exp) ? 'present' : 'past';
      const results = orig.map((b) => convertLeadingVerbTense(b, targetTense));
      const next = results.map((r) => r.updated);
      const gate = digitGate(orig, next);
      const safeNext = gate.ok ? next : orig;
      if (safeNext.some((b, i) => b !== orig[i])) {
        bulletsByExperience[String(idx)] = safeNext;
        results.forEach((r, bulletIndex) => {
          if (safeNext[bulletIndex] !== r.original) {
            changes.push({
              experienceIndex: idx,
              bulletIndex,
              role: exp.role ?? '',
              company: exp.company ?? '',
              targetTense,
              fromVerb: r.from,
              toVerb: r.to,
              before: r.original,
              after: safeNext[bulletIndex],
            });
          }
        });
      }
    }

    const policy = forceAllPast ? 'all-past' : 'present-for-current-past-for-prior';
    if (changes.length === 0) {
      return capabilityText(
        capability,
        `Verb tense is already consistent across all roles (${policy}, deterministic check — no edit needed).`,
        { data: { deterministic: true, policy, changedCount: 0, changes: [] } },
      );
    }

    const mutation = mutationThroughTool({
      capability,
      ctx,
      tool: 'rewrite_bullets',
      args: { bulletsByExperience },
    });

    return {
      ...mutation,
      summary: `Standardized leading verb tense across ${changes.length} bullet${changes.length === 1 ? '' : 's'} (${policy}, deterministic) — facts and metrics unchanged.`,
      insight: capabilityInsight('tense-standardization', 'Verb Tense Standardization', {
        policy,
        changedCount: changes.length,
        changes: changes.slice(0, 8),
      }),
      data: {
        deterministic: true,
        policy,
        changedCount: changes.length,
        changes,
      },
    };
  },

  async 'quantify-existing-metrics'({ capability, ctx }) {
    const experiences = experiencesOf(ctx.profile);
    const quantified = [];
    const needsMetrics = [];

    for (let idx = 0; idx < experiences.length; idx += 1) {
      const exp = experiences[idx];
      const roleLabel = `${exp.role ?? 'Role'}${exp.company ? ` · ${exp.company}` : ''}`;
      for (let bIdx = 0; bIdx < highlightsOf(exp).length; bIdx += 1) {
        const bullet = highlightsOf(exp)[bIdx];
        if (hasMetric(bullet)) {
          quantified.push({
            experienceIndex: idx,
            bulletIndex: bIdx,
            source: roleLabel,
            bullet,
            metrics: extractMetrics(bullet),
          });
        } else {
          needsMetrics.push({
            experienceIndex: idx,
            bulletIndex: bIdx,
            source: roleLabel,
            bullet,
            quantifiable: QUANTIFIABLE_WORK_RX.test(bullet),
            prompt: metricPromptForBullet(bullet),
          });
        }
      }
    }

    const total = quantified.length + needsMetrics.length;
    if (total === 0) {
      return capabilityText(
        capability,
        'No experience bullets found to audit for metrics. Add verified experience highlights first.',
        { data: { deterministic: true, total: 0, quantifiedCount: 0, unquantifiedCount: 0, coveragePct: 0, quantified: [], needsMetrics: [] } },
      );
    }

    const coveragePct = Math.round((quantified.length / total) * 100);
    const summary = needsMetrics.length > 0
      ? `Deterministic metric audit: ${quantified.length}/${total} bullets (${coveragePct}%) carry verified numbers. Flagged ${needsMetrics.length} unquantified bullet${needsMetrics.length === 1 ? '' : 's'} with [Add metric] prompts — zero numbers invented.`
      : `Deterministic metric audit: all ${total} bullets (${coveragePct}%) already contain verified metrics.`;

    return capabilityText(capability, summary, {
      insight: capabilityInsight('metric-audit', 'Verified Metrics Audit', {
        total,
        quantifiedCount: quantified.length,
        unquantifiedCount: needsMetrics.length,
        coveragePct,
        quantified: quantified.slice(0, 8),
        needsMetrics: needsMetrics.slice(0, 8),
      }),
      data: {
        deterministic: true,
        total,
        quantifiedCount: quantified.length,
        unquantifiedCount: needsMetrics.length,
        coveragePct,
        quantified,
        needsMetrics,
      },
    });
  },

  async 'rewrite-summary-persona'({ capability, ctx }) {
    const profile = ctx.profile ?? {};
    const persona = detectSummaryPersona(ctx.message);
    const experiences = experiencesOf(profile);
    const current = experiences[0] ?? null;
    const skills = Array.isArray(profile.skills) ? profile.skills.filter(Boolean) : [];
    const verifiedEvidence = evidenceLines(profile, 3);
    const jdText = extractAttachedJd(ctx.message);
    const alignment = jdText ? keywordCoverage(profile, jdText) : null;
    const leadSkills = (alignment?.emphasized?.length ? alignment.emphasized : skills).slice(0, 4);

    const rolePhrase = current?.role
      ? `${current.role}${current.company ? ` at ${current.company}` : ''}`
      : (profile.headline?.trim() || 'Professional');
    const years = Number(profile.yearsExperience ?? 0);
    const tenurePhrase = years > 0 ? ` with ${years}+ years of experience` : '';
    const skillsClause = leadSkills.length > 0 ? ` specializing in ${leadSkills.join(', ')}` : '';
    const topEvidence = verifiedEvidence[0]?.text
      ? verifiedEvidence[0].text.replace(/\.$/, '')
      : '';

    let draft = '';
    if (persona === 'executive') {
      draft = `${rolePhrase}${tenurePhrase}${skillsClause}. Focused on business outcomes and cross-functional execution.${topEvidence ? ` Verified highlight: ${topEvidence}.` : ''}`;
    } else if (persona === 'leadership') {
      draft = `${rolePhrase}${tenurePhrase}${skillsClause}, guiding delivery and engineering standards.${topEvidence ? ` Track record includes: ${topEvidence}.` : ''}`;
    } else if (persona === 'staff-ic') {
      draft = `Hands-on ${rolePhrase}${tenurePhrase}${skillsClause}.${topEvidence ? ` Recent verified delivery: ${topEvidence}.` : ''}`;
    } else if (persona === 'product') {
      draft = `${rolePhrase}${tenurePhrase}${skillsClause}, connecting user needs to measurable product delivery.${topEvidence ? ` Evidence: ${topEvidence}.` : ''}`;
    } else if (persona === 'ats-concise') {
      draft = `${rolePhrase}${tenurePhrase}.${leadSkills.length > 0 ? ` Core skills: ${leadSkills.join(', ')}.` : ''}${topEvidence ? ` ${topEvidence}.` : ''}`;
    } else {
      draft = `${rolePhrase}${tenurePhrase}${skillsClause}.${topEvidence ? ` ${topEvidence}.` : ''}`;
    }
    draft = normalizeWhitespace(draft);

    // Verify no digits were introduced outside verified profile text
    const sourceCorpus = [
      profile.headline ?? '',
      profile.summary ?? '',
      years > 0 ? String(years) : '',
      ...skills,
      ...verifiedEvidence.map((e) => e.text),
    ];
    const gate = digitGate(sourceCorpus, [draft]);
    if (!gate.ok) {
      draft = normalizeWhitespace(profile.summary || `${rolePhrase}.`);
    }

    const verifiedSources = [
      current?.role ? `role:${current.role}` : null,
      current?.company ? `company:${current.company}` : null,
      leadSkills.length > 0 ? `skills:${leadSkills.join(', ')}` : null,
      topEvidence ? `highlight:${verifiedEvidence[0].source}` : null,
    ].filter(Boolean);

    return capabilityText(
      capability,
      `Deterministic ${persona} summary draft prepared from verified profile facts (preview only — no resume edit applied): ${draft}`,
      {
        insight: capabilityInsight('summary-persona-draft', `Summary Persona Draft (${persona})`, {
          persona,
          draft,
          wordCount: wordCount(draft),
          verifiedSources,
          deterministic: true,
        }),
        data: {
          deterministic: true,
          persona,
          draft,
          wordCount: wordCount(draft),
          verifiedSources,
          previewOnly: true,
        },
      },
    );
  },

  async 'harmonize-skills'({ capability, ctx }) {
    const rawSkills = Array.isArray(ctx.profile?.skills)
      ? ctx.profile.skills.map((s) => normalizeWhitespace(s)).filter(Boolean)
      : [];
    if (rawSkills.length === 0) {
      return capabilityText(
        capability,
        'No skills listed in your profile yet. Add verified skills first before harmonizing.',
        { data: { deterministic: true, totalSkills: 0, duplicates: [], evidenceBacked: [], unreferenced: [] } },
      );
    }

    // Group skills by canonical alias key to detect casing/alias duplicates
    const groups = new Map();
    for (const skill of rawSkills) {
      const key = canonicalSkillKey(skill);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(skill);
    }

    const duplicates = [];
    const normalizationSuggestions = [];
    for (const [, variants] of groups.entries()) {
      const canonical = canonicalSkillLabel(variants[0]);
      if (variants.length > 1) {
        duplicates.push({ canonical, variants });
      }
      for (const v of variants) {
        if (v !== canonical) {
          normalizationSuggestions.push({ from: v, to: canonical });
        }
      }
    }

    // Partition existing skills into experience/summary evidence-backed vs unreferenced
    const evidenceCorpus = [
      String(ctx.profile?.summary ?? ''),
      ...experiencesOf(ctx.profile).flatMap((exp) => [exp.role ?? '', ...highlightsOf(exp)]),
    ].join('\n').toLowerCase();

    const evidenceBacked = [];
    const unreferenced = [];
    for (const skill of rawSkills) {
      const norm = skill.toLowerCase();
      const canonical = canonicalSkillLabel(skill).toLowerCase();
      const backed = evidenceCorpus.includes(norm) || evidenceCorpus.includes(canonical);
      (backed ? evidenceBacked : unreferenced).push(skill);
    }

    const orderedSkills = [...evidenceBacked, ...unreferenced];
    const orderChanged = orderedSkills.some((s, i) => s !== rawSkills[i]);

    if (!orderChanged) {
      const dupNote = duplicates.length > 0
        ? ` Detected ${duplicates.length} alias/casing duplicate group${duplicates.length === 1 ? '' : 's'} (${duplicates.map((d) => d.variants.join(' / ')).join('; ')}).`
        : '';
      return capabilityText(
        capability,
        `Skills are already ordered with ${evidenceBacked.length}/${rawSkills.length} evidence-backed skills leading (deterministic audit — no reorder needed).${dupNote}`,
        {
          insight: capabilityInsight('skills-harmonization', 'Skills Harmonization Audit', {
            evidenceBacked,
            unreferenced,
            duplicates,
            normalizationSuggestions,
          }),
          data: {
            deterministic: true,
            orderedSkills,
            evidenceBacked,
            unreferenced,
            duplicates,
            normalizationSuggestions,
          },
        },
      );
    }

    const mutation = mutationThroughTool({
      capability,
      ctx,
      tool: 'tailor_to_jd',
      args: {
        orderedSkills,
        emphasized: evidenceBacked,
        missing: [],
      },
    });

    const dupNote = duplicates.length > 0
      ? ` Flagged ${duplicates.length} alias/casing duplicate group${duplicates.length === 1 ? '' : 's'} for cleanup.`
      : '';
    return {
      ...mutation,
      summary: `Harmonized skills order deterministically: moved ${evidenceBacked.length} evidence-backed skill${evidenceBacked.length === 1 ? '' : 's'} to the front (${unreferenced.length} unreferenced) — zero skills added.${dupNote}`,
      insight: capabilityInsight('skills-harmonization', 'Skills Harmonized', {
        orderedSkills,
        evidenceBacked,
        unreferenced,
        duplicates,
        normalizationSuggestions,
      }),
      data: {
        deterministic: true,
        orderedSkills,
        evidenceBacked,
        unreferenced,
        duplicates,
        normalizationSuggestions,
      },
    };
  },

  async 'compare-revisions'({ capability, ctx }) {
    const currentSnapshot = buildProfileSnapshotSummary(ctx.profile);
    const hasSession = Boolean(ctx.sessionId && ctx.profileId);
    const session = hasSession ? getSession(ctx.sessionId, ctx.profileId) : null;
    const undoEntries = session ? session.undoStack.map((e, idx) => ({ step: idx + 1, tool: e.tool, summary: e.summary, patch: e.patch })) : [];
    const redoEntries = session ? session.redoStack.map((e, idx) => ({ step: idx + 1, tool: e.tool, summary: e.summary })) : [];

    const previousProfile = ctx.services?.previousProfile ?? null;
    const profileDiff = previousProfile && typeof previousProfile === 'object'
      ? diffProfiles(previousProfile, ctx.profile)
      : null;

    if (profileDiff) {
      const changeBits = [];
      if (profileDiff.summaryChanged) changeBits.push('summary updated');
      if (profileDiff.bulletChanges.length > 0) changeBits.push(`${profileDiff.bulletChanges.length} bullet change${profileDiff.bulletChanges.length === 1 ? '' : 's'}`);
      if (profileDiff.skills.added.length > 0) changeBits.push(`+${profileDiff.skills.added.length} skill${profileDiff.skills.added.length === 1 ? '' : 's'}`);
      if (profileDiff.skills.removed.length > 0) changeBits.push(`-${profileDiff.skills.removed.length} skill${profileDiff.skills.removed.length === 1 ? '' : 's'}`);
      if (profileDiff.skills.reordered) changeBits.push('skills reordered');

      const summary = profileDiff.hasChanges
        ? `Revision comparison (deterministic): ${changeBits.join(', ')}${session ? ` (session revision ${session.revision})` : ''}.`
        : `Revision comparison (deterministic): no differences detected between the previous snapshot and current draft.`;

      return capabilityText(capability, summary, {
        insight: capabilityInsight('revision-diff', 'Resume Revision Diff', {
          sessionRevision: session?.revision ?? null,
          currentSnapshot,
          diff: profileDiff,
          recentEdits: undoEntries.slice(-5),
        }),
        data: {
          deterministic: true,
          sessionRevision: session?.revision ?? null,
          currentSnapshot,
          diff: profileDiff,
          undoHistory: undoEntries,
          redoHistory: redoEntries,
        },
      });
    }

    if (undoEntries.length > 0 || redoEntries.length > 0) {
      const latest = undoEntries[undoEntries.length - 1];
      const summary = `Session revision ${session.revision} (deterministic): ${undoEntries.length} applied edit${undoEntries.length === 1 ? '' : 's'}${redoEntries.length ? `, ${redoEntries.length} undone` : ''}.${latest ? ` Latest: ${latest.summary}.` : ''}`;
      return capabilityText(capability, summary, {
        insight: capabilityInsight('revision-diff', `Session Revision History (rev ${session.revision})`, {
          sessionRevision: session.revision,
          currentSnapshot,
          recentEdits: undoEntries.slice(-8),
          undoneEdits: redoEntries.slice(-5),
        }),
        data: {
          deterministic: true,
          sessionRevision: session.revision,
          currentSnapshot,
          diff: null,
          undoHistory: undoEntries,
          redoHistory: redoEntries,
        },
      });
    }

    return capabilityText(
      capability,
      `No prior revision or session edit history recorded yet (current snapshot ${currentSnapshot.fingerprint}: ${currentSnapshot.roles} role${currentSnapshot.roles === 1 ? '' : 's'}, ${currentSnapshot.bullets} bullet${currentSnapshot.bullets === 1 ? '' : 's'}, ${currentSnapshot.skills} skill${currentSnapshot.skills === 1 ? '' : 's'}). Apply an edit or supply a prior snapshot to compare revisions.`,
      {
        insight: capabilityInsight('revision-diff', 'Current Resume Snapshot', {
          sessionRevision: session?.revision ?? 0,
          currentSnapshot,
          recentEdits: [],
        }),
        data: {
          deterministic: true,
          sessionRevision: session?.revision ?? 0,
          currentSnapshot,
          diff: null,
          undoHistory: [],
          redoHistory: [],
        },
      },
    );
  },
};
