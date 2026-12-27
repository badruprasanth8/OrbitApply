/**
 * Declarative capability handlers for the `tailoring-application-packet` lane.
 *
 * Every handler is deterministic, offline-safe, and grounded strictly in
 * verified profile facts and user-attached job descriptions. Mutations go
 * exclusively through `mutationThroughTool` (session-scoped MCP resume tools);
 * external outreach capabilities return review-required drafts (`noOp: true`)
 * and never send messages automatically.
 */
import {
  capabilityText,
  capabilityInsight,
  mutationThroughTool,
  requireProfile,
  evidenceLines,
  keywordCoverage,
  extractAttachedJd,
  computeTailorAlignment,
  extractJdKeywords,
  generateCoverNote,
  generateRecruiterOutreach,
} from './shared.mjs';
import { tailorGapInsight } from '../ai/copilotGenerators.mjs';
import { extractJobDetailsFromJd, analyzeJdAgainstProfile } from '../ai/jdCurator.mjs';
import { enforceOutreachCap } from '../mcp/ruleEngine.mjs';
import { listMemory, normalizeQuestion } from '../services/qaMemoryBank.mjs';

function stripAttachedJd(message) {
  return String(message ?? '').replace(/\[Attached Job Description\][\s\S]*$/i, '').trim();
}

function scoreBulletRelevance(bullet, jdKeywords) {
  const lower = String(bullet ?? '').toLowerCase();
  let score = 0;
  for (const kw of jdKeywords) {
    if (kw && lower.includes(String(kw).toLowerCase())) score += 2;
  }
  if (/\d/.test(lower)) score += 1;
  return score;
}

function pickRelevantExperience(profile, message) {
  const experiences = Array.isArray(profile?.experience) ? profile.experience : [];
  if (experiences.length === 0) return { index: -1, entry: null };
  const promptLower = stripAttachedJd(message).toLowerCase();
  const matchedIdx = experiences.findIndex((exp) => {
    const company = String(exp?.company ?? '').trim().toLowerCase();
    const role = String(exp?.role ?? '').trim().toLowerCase();
    return (company && promptLower.includes(company)) || (role && promptLower.includes(role));
  });
  if (matchedIdx !== -1 && Array.isArray(experiences[matchedIdx]?.highlights) && experiences[matchedIdx].highlights.length > 0) {
    return { index: matchedIdx, entry: experiences[matchedIdx] };
  }
  const firstWithMultiple = experiences.findIndex((exp) => Array.isArray(exp?.highlights) && exp.highlights.length >= 2);
  if (firstWithMultiple !== -1) return { index: firstWithMultiple, entry: experiences[firstWithMultiple] };
  const firstWithAny = experiences.findIndex((exp) => Array.isArray(exp?.highlights) && exp.highlights.length > 0);
  if (firstWithAny !== -1) return { index: firstWithAny, entry: experiences[firstWithAny] };
  return { index: 0, entry: experiences[0] };
}

function extractRecipientHint(message) {
  const text = stripAttachedJd(message);
  const m = text.match(/\b(?:to|for)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/);
  if (!m) return '';
  const candidate = m[1].trim();
  if (/^(Hiring|Manager|Recruiter|Team|Role|This|The|My|A|An|Contact|Colleague|Referral)$/i.test(candidate.split(' ')[0])) {
    return '';
  }
  return candidate;
}

function extractCompanyHint(message) {
  const text = stripAttachedJd(message);
  const m = text.match(/\bat\s+([A-Z][A-Za-z0-9&.-]{1,32}(?:\s+[A-Z][A-Za-z0-9&.-]{1,24})?)\b/);
  return m ? m[1].trim() : '';
}

function extractScreeningQuestion(message) {
  const raw = stripAttachedJd(message);
  const quoted = raw.match(/["“]([^"”]{8,400})["”]/);
  if (quoted) return quoted[1].trim();
  const colonSplit = raw.match(/(?:question|prompt|asking|ask)\s*:\s*(.+)$/i);
  if (colonSplit) return colonSplit[1].trim();
  const qMark = raw.match(/([^.!?\n]{8,300}\?)/);
  if (qMark) return qMark[1].trim();
  return raw;
}

async function findSavedQaMatch(question, services) {
  if (!question) return null;
  if (services?.qaMemoryBank && typeof services.qaMemoryBank.lookupAnswer === 'function') {
    try {
      const hit = await services.qaMemoryBank.lookupAnswer(question);
      if (hit?.matched && hit.answer) return hit;
    } catch {
      /* fall through to deterministic local lookup */
    }
  }
  try {
    const entries = services?.qaMemoryBank && typeof services.qaMemoryBank.listMemory === 'function'
      ? await services.qaMemoryBank.listMemory()
      : await listMemory();
    if (!Array.isArray(entries) || entries.length === 0) return null;
    const targetNorm = normalizeQuestion(question);
    const targetTokens = new Set(targetNorm.split(' ').filter((t) => t.length > 2));
    let best = null;
    for (const entry of entries) {
      const entryNorm = normalizeQuestion(entry.questionText);
      if (entryNorm === targetNorm) {
        return { matched: true, answer: entry.answerText, similarity: 1, entry };
      }
      const entryTokens = entryNorm.split(' ').filter((t) => t.length > 2);
      if (targetTokens.size === 0 || entryTokens.length === 0) continue;
      const overlap = entryTokens.filter((t) => targetTokens.has(t)).length;
      const sim = overlap / Math.max(targetTokens.size, entryTokens.length);
      if (sim >= 0.75 && (!best || sim > best.similarity)) {
        best = { matched: true, answer: entry.answerText, similarity: Math.round(sim * 100) / 100, entry };
      }
    }
    return best;
  } catch {
    return null;
  }
}

export const handlers = {
  async 'parse-jd'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    const parsed = await extractJobDetailsFromJd({ jdText });
    const topKeywords = extractJdKeywords(jdText, 12);
    const summaryParts = [
      `Parsed job description (deterministic): ${parsed.title} at ${parsed.company}`,
      `(${parsed.seniority}, ${parsed.workMode}${parsed.location ? `, ${parsed.location}` : ''}).`,
      `Found ${parsed.mustHaveSkills.length} must-have skill${parsed.mustHaveSkills.length === 1 ? '' : 's'},`,
      `${parsed.niceToHaveSkills.length} nice-to-have skill${parsed.niceToHaveSkills.length === 1 ? '' : 's'},`,
      `and ${parsed.keyResponsibilities.length} key responsibilit${parsed.keyResponsibilities.length === 1 ? 'y' : 'ies'}.`,
    ];
    return capabilityText(capability, summaryParts.join(' '), {
      insight: capabilityInsight('jd-parse', `${parsed.title} — ${parsed.company}`, {
        seniority: parsed.seniority,
        workMode: parsed.workMode,
        location: parsed.location || 'Not stated',
        portalType: parsed.portalType,
        mustHaveSkills: parsed.mustHaveSkills,
        niceToHaveSkills: parsed.niceToHaveSkills,
        atsKeywords: parsed.atsKeywords,
        keyResponsibilities: parsed.keyResponsibilities,
      }),
      data: {
        deterministic: true,
        title: parsed.title,
        company: parsed.company,
        portalType: parsed.portalType,
        location: parsed.location,
        workMode: parsed.workMode,
        salaryLabel: parsed.salaryLabel,
        seniority: parsed.seniority,
        mustHaveSkills: parsed.mustHaveSkills,
        niceToHaveSkills: parsed.niceToHaveSkills,
        atsKeywords: parsed.atsKeywords,
        topKeywords,
        keyResponsibilities: parsed.keyResponsibilities,
      },
    });
  },

  async 'tailor-resume'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    if (!requireProfile(ctx.profile)) {
      return capabilityText(
        capability,
        'Verified profile evidence is required before tailoring resume skills. Add your skills and experience first.',
        { data: { deterministic: true, applied: false, reason: 'missing-profile' } },
      );
    }
    const skills = Array.isArray(ctx.profile?.skills) ? ctx.profile.skills.filter(Boolean) : [];
    if (skills.length === 0) {
      return capabilityText(
        capability,
        'Your profile has no verified skills to reorder. Add your real skills first — resume-scan will never inject unverified skills from a job description.',
        { data: { deterministic: true, applied: false, reason: 'no-verified-skills' } },
      );
    }
    const coverage = keywordCoverage(ctx.profile, jdText);
    const analysis = await analyzeJdAgainstProfile({ jdText, profile: ctx.profile });
    if (!coverage) {
      return capabilityText(
        capability,
        'Could not extract enough job-description keywords to reorder skills. Attach a fuller job description with requirements.',
        { data: { deterministic: true, applied: false, reason: 'insufficient-jd-keywords' } },
      );
    }
    const insight = tailorGapInsight(coverage);
    if (!ctx.sessionId || !ctx.profileId) {
      return capabilityText(
        capability,
        `Deterministic tailoring preview (${coverage.coveragePct}% keyword coverage): ${coverage.emphasized.length} verified skills match and ${coverage.missing.length} honest gaps were identified. Open an active resume session to apply the skill reorder.`,
        {
          insight,
          data: {
            deterministic: true,
            applied: false,
            reason: 'session-required',
            coveragePct: coverage.coveragePct,
            matchScoreBefore: analysis.matchScoreBefore,
            orderedSkills: coverage.orderedSkills,
            emphasized: coverage.emphasized,
            missing: coverage.missing,
          },
        },
      );
    }
    const mutated = mutationThroughTool({
      capability,
      ctx,
      tool: 'tailor_to_jd',
      args: {
        orderedSkills: coverage.orderedSkills,
        emphasized: coverage.emphasized,
        missing: coverage.missing,
      },
    });
    return {
      ...mutated,
      insight,
      data: {
        deterministic: true,
        applied: true,
        coveragePct: coverage.coveragePct,
        matchScoreBefore: analysis.matchScoreBefore,
        orderedSkills: coverage.orderedSkills,
        emphasized: coverage.emphasized,
        missing: coverage.missing,
        targetTitle: analysis.title,
        targetCompany: analysis.company,
      },
    };
  },

  async 'honest-gap-analysis'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    const profile = requireProfile(ctx.profile) ? ctx.profile : { skills: [], experience: [] };
    const analysis = await analyzeJdAgainstProfile({ jdText, profile });
    const coverage = keywordCoverage(profile, jdText);
    const mustSet = new Set(analysis.mustHaveSkills.map((s) => s.toLowerCase()));
    const mustHaveMissing = analysis.missingSkills.filter((s) => mustSet.has(s.toLowerCase()));
    const niceToHaveMissing = analysis.missingSkills.filter((s) => !mustSet.has(s.toLowerCase()));
    const alignmentForInsight = {
      emphasized: analysis.matchedGraphSkills.map((m) => m.skill),
      missing: analysis.missingSkills,
    };
    const summary = [
      `Honest gap analysis (deterministic) for ${analysis.title} at ${analysis.company}:`,
      `${analysis.matchedGraphSkills.length} verified match${analysis.matchedGraphSkills.length === 1 ? '' : 'es'}`,
      `(match score ${analysis.matchScoreBefore}%),`,
      `${analysis.missingSkills.length} missing skill${analysis.missingSkills.length === 1 ? '' : 's'}`,
      mustHaveMissing.length > 0 ? `(${mustHaveMissing.length} must-have: ${mustHaveMissing.slice(0, 4).join(', ')})` : '(zero must-have gaps)',
      '— do not fabricate missing skills; prepare adjacent-experience ramp narratives instead.',
    ].join(' ');
    return capabilityText(capability, summary, {
      insight: tailorGapInsight(alignmentForInsight) ?? capabilityInsight('skill-gap', 'Honest Gap Analysis', {
        emphasized: alignmentForInsight.emphasized,
        missing: alignmentForInsight.missing,
        script: 'No dictionary skills detected in the attached JD — attach full requirements for a deeper diff.',
      }),
      data: {
        deterministic: true,
        title: analysis.title,
        company: analysis.company,
        matchScoreBefore: analysis.matchScoreBefore,
        coveragePct: coverage?.coveragePct ?? analysis.matchScoreBefore,
        matchedGraphSkills: analysis.matchedGraphSkills,
        missingSkills: analysis.missingSkills,
        mustHaveMissing,
        niceToHaveMissing,
        actionableInsights: analysis.actionableInsights,
        rampGuidance: analysis.missingSkills.length > 0
          ? 'Acknowledge gaps honestly, highlight adjacent verified experience, and outline concrete ramp-up steps.'
          : 'All extracted skills are backed by verified profile evidence.',
      },
    });
  },

  async 'generate-cover-note'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    const draft = generateCoverNote(ctx.profile, jdText);
    const coverage = jdText ? keywordCoverage(ctx.profile, jdText) : null;
    const evidence = evidenceLines(ctx.profile, 4);
    const wordCount = draft.split(/\s+/).filter(Boolean).length;
    return capabilityText(
      capability,
      `Drafted a deterministic cover note (${wordCount} words) grounded strictly in your verified profile${jdText ? ' and attached job description' : ''}.`,
      {
        insight: capabilityInsight('cover-note', 'Grounded Cover Note (Deterministic Draft)', {
          draft,
          wordCount,
          emphasizedSkills: coverage?.emphasized ?? [],
        }),
        data: {
          deterministic: true,
          draft,
          wordCount,
          jdAligned: Boolean(jdText),
          emphasizedSkills: coverage?.emphasized ?? [],
          evidenceUsed: evidence,
        },
      },
    );
  },

  async 'generate-portfolio-brief'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    const jdKeywords = jdText ? extractJdKeywords(jdText, 12) : [];
    const name = ctx.profile?.fullName?.trim() || 'Candidate';
    const headline = ctx.profile?.headline?.trim() || '';
    const skills = Array.isArray(ctx.profile?.skills) ? ctx.profile.skills.filter(Boolean).slice(0, 10) : [];
    const rawEvidence = evidenceLines(ctx.profile, 12);
    const projects = Array.isArray(ctx.profile?.projects) ? ctx.profile.projects : [];
    for (const proj of projects) {
      const text = [proj?.name, proj?.description ?? proj?.summary].filter(Boolean).join(': ').trim();
      if (text) rawEvidence.push({ source: `Project · ${proj?.name ?? 'Verified project'}`, text });
    }
    const ranked = [...rawEvidence]
      .map((item) => ({ ...item, relevance: jdKeywords.length > 0 ? scoreBulletRelevance(item.text, jdKeywords) : (/\d/.test(item.text) ? 1 : 0) }))
      .sort((a, b) => b.relevance - a.relevance)
      .slice(0, 5);

    const lines = [
      `Portfolio Brief — ${name}${headline ? ` (${headline})` : ''}`,
      '',
    ];
    if (ctx.profile?.portfolioUrl) lines.push(`Portfolio: ${ctx.profile.portfolioUrl}`);
    if (ctx.profile?.linkedInUrl) lines.push(`LinkedIn: ${ctx.profile.linkedInUrl}`);
    if (skills.length > 0) lines.push(`Verified Core Skills: ${skills.join(', ')}`);
    lines.push('');
    if (ranked.length > 0) {
      lines.push('Selected Verified Work & Outcomes:');
      for (const item of ranked) {
        lines.push(`- [${item.source}] ${item.text}`);
      }
    } else {
      lines.push('No verified experience highlights or projects found in your profile yet. Add concrete work highlights first.');
    }
    const brief = lines.join('\n').trim();
    return capabilityText(
      capability,
      `Generated a deterministic portfolio brief featuring ${ranked.length} verified work highlight${ranked.length === 1 ? '' : 's'}${jdText ? ' ranked for the attached job description' : ''}.`,
      {
        insight: capabilityInsight('portfolio-brief', `Portfolio Brief — ${name}`, {
          brief,
          highlights: ranked,
          skills,
          portfolioUrl: ctx.profile?.portfolioUrl ?? '',
        }),
        data: {
          deterministic: true,
          brief,
          highlights: ranked,
          skills,
          portfolioUrl: ctx.profile?.portfolioUrl ?? '',
          linkedInUrl: ctx.profile?.linkedInUrl ?? '',
          jdAligned: Boolean(jdText),
        },
      },
    );
  },

  async 'tailor-project-bullets'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    if (!requireProfile(ctx.profile)) {
      return capabilityText(
        capability,
        'Verified profile experience is required before reordering project bullets.',
        { data: { deterministic: true, applied: false, reason: 'missing-profile' } },
      );
    }
    const { index: experienceIndex, entry } = pickRelevantExperience(ctx.profile, ctx.message);
    const highlights = Array.isArray(entry?.highlights) ? entry.highlights.filter(Boolean) : [];
    if (experienceIndex < 0 || highlights.length < 2) {
      return capabilityText(
        capability,
        'At least two verified bullets in an experience entry are needed to reorder for JD relevance. No bullets were fabricated or modified.',
        { data: { deterministic: true, applied: false, reason: 'insufficient-bullets' } },
      );
    }
    const jd = await extractJobDetailsFromJd({ jdText });
    const jdKeywords = [...new Set([...jd.atsKeywords, ...extractJdKeywords(jdText, 12)])];
    const scored = highlights.map((text, idx) => ({
      idx,
      text,
      score: scoreBulletRelevance(text, jdKeywords),
    }));
    const sorted = [...scored].sort((a, b) => b.score - a.score || a.idx - b.idx);
    const order = sorted.map((item) => item.idx);
    const unchanged = order.every((origIdx, pos) => origIdx === pos);

    if (unchanged) {
      return capabilityText(
        capability,
        `Bullets for ${entry.role || 'selected role'}${entry.company ? ` at ${entry.company}` : ''} are already ordered by job-description relevance (deterministic check, no edit needed).`,
        {
          insight: capabilityInsight('project-bullets', 'Project Bullet Relevance Order', {
            experienceIndex,
            role: entry.role ?? '',
            company: entry.company ?? '',
            bullets: sorted,
          }),
          data: {
            deterministic: true,
            applied: false,
            reason: 'already-optimal',
            experienceIndex,
            order,
            bullets: sorted,
          },
        },
      );
    }

    if (!ctx.sessionId || !ctx.profileId) {
      return capabilityText(
        capability,
        `Computed deterministic bullet order [${order.join(', ')}] for ${entry.role || 'selected role'} based on JD keyword relevance. Open an active resume session to apply the reorder.`,
        {
          data: {
            deterministic: true,
            applied: false,
            reason: 'session-required',
            experienceIndex,
            order,
            bullets: sorted,
          },
        },
      );
    }

    const mutated = mutationThroughTool({
      capability,
      ctx,
      tool: 'reorder_highlights',
      args: { experienceIndex, order },
    });
    return {
      ...mutated,
      insight: capabilityInsight('project-bullets', 'Reordered Project Bullets (Facts Unchanged)', {
        experienceIndex,
        role: entry.role ?? '',
        company: entry.company ?? '',
        order,
        bullets: sorted,
      }),
      data: {
        deterministic: true,
        applied: true,
        experienceIndex,
        order,
        bullets: sorted,
      },
    };
  },

  async 'recruiter-outreach'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    const rawNote = generateRecruiterOutreach(ctx.profile, jdText);
    const capped = enforceOutreachCap(rawNote, 300);
    return capabilityText(
      capability,
      `Drafted a deterministic recruiter outreach message (${capped.text.length}/300 chars). Review and approve before sending externally — resume-scan never auto-sends outreach.`,
      {
        draftOnly: true,
        approvalRequired: !ctx.approved,
        insight: capabilityInsight('recruiter-outreach', 'Recruiter Outreach Draft (<= 300 chars)', {
          draft: capped.text,
          charCount: capped.text.length,
          maxChars: 300,
          trimmed: capped.trimmed,
        }),
        data: {
          deterministic: true,
          draft: capped.text,
          charCount: capped.text.length,
          maxChars: 300,
          trimmed: capped.trimmed,
          jdAligned: Boolean(jdText),
          requiresHumanReview: true,
        },
      },
    );
  },

  async 'application-answer-draft'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    const question = extractScreeningQuestion(ctx.message);
    const memoryHit = await findSavedQaMatch(question, ctx.services);
    if (memoryHit?.matched) {
      return capabilityText(
        capability,
        `Matched a verified saved answer from Q&A Memory (similarity ${Math.round((memoryHit.similarity ?? 1) * 100)}%). Review before pasting into the application portal.`,
        {
          insight: capabilityInsight('application-answer', 'Saved Q&A Memory Match', {
            question,
            draft: memoryHit.answer,
            source: 'qa-memory',
            similarity: memoryHit.similarity ?? 1,
          }),
          data: {
            deterministic: true,
            source: 'qa-memory',
            question,
            draft: memoryHit.answer,
            similarity: memoryHit.similarity ?? 1,
            missingFacts: [],
          },
        },
      );
    }

    const qLower = question.toLowerCase();
    const profile = ctx.profile ?? {};
    const skills = Array.isArray(profile.skills) ? profile.skills.filter(Boolean) : [];
    const topEvidence = evidenceLines(profile, 2);
    const missingFacts = [];
    let draft = '';

    if (/(salary|ctc|compensation|pay expectation)/i.test(qLower)) {
      if (Number(profile.minSalary) > 0) {
        draft = `My target minimum compensation is ${profile.minSalary}, open to discussing total compensation, fixed/variable structure, and role scope.`;
      } else {
        missingFacts.push('minSalary');
        draft = 'Please add your verified compensation expectation in your profile before answering salary questions — resume-scan will not guess your target pay.';
      }
    } else if (/(notice period|start date|availability|earliest)/i.test(qLower)) {
      if (profile.noticePeriod) {
        draft = `My notice period is ${profile.noticePeriod}.`;
      } else {
        missingFacts.push('noticePeriod');
        draft = 'Your profile does not store a verified notice period yet. Enter your real notice period before submitting.';
      }
    } else if (/(visa|sponsor|work authori)/i.test(qLower)) {
      if (profile.workAuthorization) {
        draft = `Work authorization status: ${profile.workAuthorization}.`;
      } else {
        missingFacts.push('workAuthorization');
        draft = 'Your profile does not store verified work-authorization details yet. Answer this screening question directly and truthfully.';
      }
    } else if (/(years of experience|how many years)/i.test(qLower)) {
      if (Number(profile.yearsExperience) > 0) {
        draft = `I have ${profile.yearsExperience} year${Number(profile.yearsExperience) === 1 ? '' : 's'} of verified experience${skills.length > 0 ? `, working across ${skills.slice(0, 4).join(', ')}` : ''}.`;
      } else {
        missingFacts.push('yearsExperience');
        draft = 'Your profile does not specify total years of experience yet. Add your verified tenure before submitting.';
      }
    } else {
      const cur = Array.isArray(profile.experience) ? profile.experience[0] : null;
      const alignment = jdText ? computeTailorAlignment(profile, jdText) : null;
      const parts = [];
      if (cur?.role) {
        parts.push(`In my role as ${cur.role}${cur.company ? ` at ${cur.company}` : ''}, I have focused on ${skills.slice(0, 4).join(', ') || 'delivering measurable outcomes'}.`);
      } else if (skills.length > 0) {
        parts.push(`My verified background centers on ${skills.slice(0, 5).join(', ')}.`);
      }
      if (topEvidence[0]?.text) {
        parts.push(`For example, ${topEvidence[0].text.replace(/\.$/, '')}.`);
      }
      if (alignment?.emphasized?.length) {
        parts.push(`This maps directly to your requirements in ${alignment.emphasized.slice(0, 3).join(', ')}.`);
      }
      draft = parts.join(' ') || 'Add verified experience bullets and skills to your profile so screening answers can be grounded in real facts.';
    }

    return capabilityText(
      capability,
      missingFacts.length > 0
        ? `Drafted deterministic guidance for this screening question, but your profile is missing: ${missingFacts.join(', ')}. Fill in the real value before submitting.`
        : 'Drafted a deterministic screening-question answer grounded strictly in your verified profile. Review before submitting.',
      {
        insight: capabilityInsight('application-answer', 'Application Screening Answer Draft', {
          question,
          draft,
          source: 'profile-deterministic',
          missingFacts,
        }),
        data: {
          deterministic: true,
          source: 'profile-deterministic',
          question,
          draft,
          missingFacts,
          evidenceUsed: topEvidence,
        },
      },
    );
  },

  async 'referral-message'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    const jd = jdText ? await extractJobDetailsFromJd({ jdText }) : null;
    const recipient = extractRecipientHint(ctx.message);
    const targetCompany = (jd && jd.company !== 'Unknown Company' ? jd.company : '') || extractCompanyHint(ctx.message);
    const targetRole = jd?.title && jdText ? jd.title : '';
    const name = ctx.profile?.fullName?.trim() || 'Candidate';
    const cur = Array.isArray(ctx.profile?.experience) ? ctx.profile.experience[0] : null;
    const skills = Array.isArray(ctx.profile?.skills) ? ctx.profile.skills.filter(Boolean).slice(0, 4) : [];
    const topHighlight = evidenceLines(ctx.profile, 1)[0]?.text ?? '';

    const greeting = recipient ? `Hi ${recipient},` : 'Hi,';
    const lines = [
      greeting,
      '',
      `I hope you're doing well. I'm reaching out because I'm applying for ${targetRole ? `the ${targetRole} role` : 'an open role'}${targetCompany ? ` at ${targetCompany}` : ''} and would really appreciate a referral if you feel comfortable submitting one.`,
    ];
    if (cur?.role || skills.length > 0) {
      const roleBit = cur?.role ? `currently ${cur.role}${cur.company ? ` at ${cur.company}` : ''}` : '';
      const skillBit = skills.length > 0 ? `core experience in ${skills.join(', ')}` : '';
      lines.push(`For quick context, I'm ${[roleBit, skillBit ? `with ${skillBit}` : ''].filter(Boolean).join(' ')}.`);
    }
    if (topHighlight) {
      lines.push(`A recent verified highlight: ${topHighlight.replace(/\.$/, '')}.`);
    }
    lines.push('Happy to send my tailored resume and the job link to make it easy — no pressure at all, and thank you for considering!');
    lines.push('');
    lines.push(`Best,\n${name}`);
    const draft = lines.join('\n');

    return capabilityText(
      capability,
      'Drafted a deterministic referral request message grounded in your verified profile. Review and send manually — resume-scan never messages contacts automatically.',
      {
        draftOnly: true,
        approvalRequired: !ctx.approved,
        insight: capabilityInsight('referral-message', 'Referral Request Draft', {
          draft,
          targetRole: targetRole || 'Open role',
          targetCompany: targetCompany || 'Target company',
        }),
        data: {
          deterministic: true,
          draft,
          recipient: recipient || null,
          targetRole: targetRole || null,
          targetCompany: targetCompany || null,
          requiresHumanReview: true,
        },
      },
    );
  },

  async 'personalize-hiring-manager-note'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    if (!requireProfile(ctx.profile)) {
      return capabilityText(
        capability,
        'Verified profile evidence is required before personalizing a hiring manager note.',
        { draftOnly: true, approvalRequired: true, data: { deterministic: true, reason: 'missing-profile' } },
      );
    }
    const analysis = await analyzeJdAgainstProfile({ jdText, profile: ctx.profile });
    const recipient = extractRecipientHint(ctx.message);
    const name = ctx.profile?.fullName?.trim() || 'Candidate';
    const cur = Array.isArray(ctx.profile?.experience) ? ctx.profile.experience[0] : null;
    const matchedSkills = analysis.matchedGraphSkills.map((m) => m.skill).slice(0, 4);
    const jdKeywords = [...new Set([...analysis.atsKeywords, ...extractJdKeywords(jdText, 10)])];
    const allEvidence = evidenceLines(ctx.profile, 10)
      .map((item) => ({ ...item, score: scoreBulletRelevance(item.text, jdKeywords) }))
      .sort((a, b) => b.score - a.score);
    const bestEvidence = allEvidence[0] ?? null;
    const topResponsibility = analysis.keyResponsibilities[0] ?? '';

    const greeting = recipient ? `Hi ${recipient},` : `Hi ${analysis.company !== 'Unknown Company' ? `${analysis.company} ` : ''}Hiring Team,`;
    const lines = [
      greeting,
      '',
      `I just applied for the ${analysis.title} role${analysis.company !== 'Unknown Company' ? ` at ${analysis.company}` : ''} and wanted to share a brief note on why my background fits what your team is hiring for.`,
    ];
    if (cur?.role || matchedSkills.length > 0) {
      lines.push(
        `As ${cur?.role ? `${cur.role}${cur.company ? ` at ${cur.company}` : ''}` : 'a candidate'}, my verified experience aligns directly with ${matchedSkills.length > 0 ? matchedSkills.join(', ') : 'the core requirements of the role'}.`,
      );
    }
    if (bestEvidence) {
      lines.push(
        `${topResponsibility ? `Relating to your focus on "${topResponsibility.slice(0, 110)}", ` : ''}one relevant example from my work: ${bestEvidence.text.replace(/\.$/, '')}.`,
      );
    }
    lines.push('I would welcome a brief conversation about how I can contribute to the team.');
    lines.push('');
    lines.push(`Best regards,\n${name}`);
    const draft = lines.join('\n');

    return capabilityText(
      capability,
      `Drafted a deterministic hiring manager note for ${analysis.title}${analysis.company !== 'Unknown Company' ? ` at ${analysis.company}` : ''}. Review and approve before sending externally.`,
      {
        draftOnly: true,
        approvalRequired: !ctx.approved,
        insight: capabilityInsight('hiring-manager-note', `Hiring Manager Note — ${analysis.title}`, {
          draft,
          company: analysis.company,
          matchedSkills,
          topResponsibility,
        }),
        data: {
          deterministic: true,
          draft,
          targetTitle: analysis.title,
          targetCompany: analysis.company,
          matchedSkills,
          topResponsibility: topResponsibility || null,
          evidenceUsed: bestEvidence ? [bestEvidence] : [],
          requiresHumanReview: true,
        },
      },
    );
  },
};

export default handlers;
