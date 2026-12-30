/**
 * Declarative capability lane: interview-offer-communication.
 *
 * Deterministic, verified-evidence-only handlers for interview preparation,
 * STAR storytelling, mock questions, gap defense, company briefs, offer
 * analysis, compensation negotiation, and career communication drafts.
 *
 * Honesty invariants:
 * - Read-only (`noOp: true`, `patch: {}`): never mutates resume or persistence.
 * - Never sends external emails or messages automatically.
 * - Never fabricates metrics, employers, live company news, or market salary data.
 */
import {
  analyzeOfferCtc,
  capabilityInsight,
  capabilityText,
  evidenceLines,
  extractAttachedJd,
  extractJdKeywords,
  generateFollowupNote,
  generateApplicationFollowup,
  generateInterviewPrep,
  keywordCoverage,
} from './shared.mjs';
import { draftScreeningReply, interviewPrepInsight, tailorGapInsight } from '../ai/copilotGenerators.mjs';
import { loadEmployerRegistry } from '../services/employerRegistry.mjs';

const ACTION_VERBS = /^(led|spearheaded|managed|built|launched|drove|delivered|improved|reduced|increased|streamlined|implemented|designed|created|developed|coordinated|owned|orchestrated|automated|negotiated|mentored|hired|recruited|onboarded|optimized|executed|administered|processed)/i;

function cleanMessageWithoutJd(message) {
  return String(message ?? '').replace(/\[Attached Job Description\][\s\S]*$/i, '').trim();
}

function candidateName(profile) {
  return String(profile?.fullName ?? '').trim() || 'Candidate';
}

function currentRole(profile) {
  const exp = Array.isArray(profile?.experience) ? profile.experience[0] : null;
  if (!exp) return null;
  return {
    role: String(exp.role ?? '').trim(),
    company: String(exp.company ?? '').trim(),
    duration: String(exp.duration ?? '').trim(),
    highlights: Array.isArray(exp.highlights) ? exp.highlights.map((h) => String(h).trim()).filter(Boolean) : [],
  };
}

function extractRecipient(message) {
  const text = cleanMessageWithoutJd(message);
  const match = text.match(/\b(?:to|for|with|interviewer|recruiter|manager)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/);
  if (!match) return null;
  const name = match[1].trim();
  if (/^(The|My|This|That|Our|Your|Role|Team|Company|Job|Offer|Interview|Panel|Hiring|Application|Email|Note)$/i.test(name)) {
    return null;
  }
  return name;
}

function extractCompanyName(message, jdText) {
  const text = cleanMessageWithoutJd(message);
  const patterns = [
    /\b(?:company|employer)\s+(?:interview\s+)?(?:brief|dossier)\s+(?:for|on|about)\s+([A-Z][A-Za-z0-9&.-]*(?:\s+[A-Z][A-Za-z0-9&.-]*){0,3})/,
    /\b(?:brief\s+me\s+on|at|with|for|from)\s+([A-Z][A-Za-z0-9&.-]*(?:\s+[A-Z][A-Za-z0-9&.-]*){0,3})/,
  ];
  for (const rx of patterns) {
    const m = text.match(rx);
    if (m?.[1]) {
      const candidate = m[1].trim().replace(/[.,!?]+$/, '');
      if (!/^(My|The|This|That|Our|Your|Role|Job|Interview|Company|Employer|Target|Upcoming|Next|Draft|Post|Recruiter|Hiring)$/i.test(candidate)) {
        return candidate;
      }
    }
  }
  if (jdText) {
    const jdMatch = jdText.match(/\b(?:at|company|employer)\s*[:\-]?\s*([A-Z][A-Za-z0-9&.-]*(?:\s+[A-Z][A-Za-z0-9&.-]*){0,2})/);
    if (jdMatch?.[1]) return jdMatch[1].trim();
  }
  return null;
}

function extractTopic(message) {
  const text = cleanMessageWithoutJd(message);
  const m = text.match(/\b(?:about|regarding|discussing|covered|on)\s+([a-z0-9][a-z0-9\s/-]{3,60}?)(?:[.!?\n]|$)/i);
  if (!m?.[1]) return null;
  const topic = m[1].trim();
  if (/^(my|the|this|that)\s+(interview|application|role|offer|profile|resume)/i.test(topic)) return null;
  return topic;
}

function requestsExternalSend(message) {
  const text = cleanMessageWithoutJd(message);
  return /\b(send|auto[- ]?send|email\s+this\s+now|deliver|dispatch|submit\s+email)\b/i.test(text);
}

function parseOfferComponents(message) {
  const text = cleanMessageWithoutJd(message);
  const currency = /\$|\busd\b/i.test(text)
    ? 'USD'
    : /€|\beur\b/i.test(text)
      ? 'EUR'
      : /£|\bgbp\b/i.test(text)
        ? 'GBP'
        : /\b(lpa|lakh|lakhs|inr|rs\.?|₹)\b/i.test(text)
          ? 'INR'
          : 'unspecified';

  const extractLabeled = (rx) => {
    const m = text.match(rx);
    if (!m) return null;
    const raw = m[1].replace(/,/g, '');
    const value = Number(raw);
    return Number.isFinite(value) ? { value, unit: (m[2] ?? '').trim(), raw: m[0].trim() } : null;
  };

  const fixed = extractLabeled(/(\d[\d,.]*)\s*(lpa|lakhs?|k|m)?\s*(?:fixed|base)/i)
    ?? extractLabeled(/(?:fixed|base)\s*(?:salary|pay|ctc)?\s*(?:of|is|:)?\s*[$₹€£]?\s*(\d[\d,.]*)\s*(lpa|lakhs?|k|m)?/i);
  const variable = extractLabeled(/(\d[\d,.]*)\s*(lpa|lakhs?|k|m|%)?\s*(?:variable|bonus|performance)/i)
    ?? extractLabeled(/(?:variable|bonus)\s*(?:pay|component)?\s*(?:of|is|:)?\s*[$₹€£]?\s*(\d[\d,.]*)\s*(lpa|lakhs?|k|m|%)?/i);
  const equity = extractLabeled(/(\d[\d,.]*)\s*(lpa|lakhs?|k|m)?\s*(?:equity|rsu|rsus|esop|esops|stock)/i)
    ?? extractLabeled(/(?:equity|rsu|esop)\s*(?:of|is|:)?\s*[$₹€£]?\s*(\d[\d,.]*)\s*(lpa|lakhs?|k|m)?/i);
  const total = extractLabeled(/(\d[\d,.]*)\s*(lpa|lakhs?|k|m)?\s*(?:total|ctc|package|offer)/i)
    ?? extractLabeled(/(?:total|ctc|package|offer)\s*(?:of|is|:)?\s*[$₹€£]?\s*(\d[\d,.]*)\s*(lpa|lakhs?|k|m)?/i);
  const target = extractLabeled(/(?:target|counter|asking|ask\s+for|want)\s*(?:of|is|for|:)?\s*[$₹€£]?\s*(\d[\d,.]*)\s*(lpa|lakhs?|k|m)?/i);
  const rawNumbers = (text.match(/[$₹€£]?\d[\d,.]*\s*(?:lpa|lakhs?|k|m|%|per annum|pa)?/gi) ?? []).map((s) => s.trim()).slice(0, 8);

  return { currency, fixed, variable, equity, total, target, rawNumbers };
}

function buildStarStories(profile, focusText = '', jdText = '') {
  const experiences = Array.isArray(profile?.experience) ? profile.experience : [];
  const focusTokens = [
    ...extractJdKeywords(focusText, 8),
    ...extractJdKeywords(jdText, 8),
  ];
  const candidates = [];

  for (const exp of experiences) {
    const role = String(exp?.role ?? 'Role').trim();
    const company = String(exp?.company ?? '').trim();
    const duration = String(exp?.duration ?? '').trim();
    for (const rawBullet of exp?.highlights ?? []) {
      const bullet = String(rawBullet ?? '').trim();
      if (!bullet) continue;
      const lower = bullet.toLowerCase();
      let score = 0;
      if (ACTION_VERBS.test(bullet)) score += 2;
      if (/\d/.test(bullet)) score += 2;
      for (const tok of focusTokens) {
        if (lower.includes(tok)) score += 3;
      }
      const metrics = (bullet.match(/\d[\d,.%xk+]*/g) ?? []).slice(0, 4);
      candidates.push({
        score,
        title: `${role}${company ? ` · ${company}` : ''}`,
        source: `${role}${company ? ` at ${company}` : ''}${duration ? ` (${duration})` : ''}`,
        situation: `During your time as ${role}${company ? ` at ${company}` : ''}${duration ? ` (${duration})` : ''}.`,
        task: `Clarify the goal or bottleneck you owned in that role before acting.`,
        action: bullet.replace(/\.$/, ''),
        result: metrics.length > 0
          ? `Anchor your outcome strictly to the verified metrics in your bullet (${metrics.join(', ')}) — do not add unverified numbers.`
          : 'Describe the observable outcome strictly within what your verified bullet supports — do not invent metrics.',
        evidence: bullet,
        metrics,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 4).map(({ score: _score, ...story }) => story);
}

export const handlers = {
  async 'generate-interview-prep'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    const prepText = generateInterviewPrep(ctx.profile, jdText);
    const insight = interviewPrepInsight(ctx.profile, jdText);
    const evidence = evidenceLines(ctx.profile, 8);
    const summary = `[Deterministic interview prep] ${prepText}`;

    return capabilityText(capability, summary, {
      insight: insight ?? capabilityInsight('interview-prep', 'Interview Prep — Verified Profile Check', {
        stories: [],
        gapDefense: null,
        guidance: 'Add action-led or quantified highlights to your experience section to anchor STAR stories.',
      }),
      data: {
        deterministic: true,
        hasJobDescription: Boolean(jdText),
        evidenceCount: evidence.length,
        stories: insight?.stories ?? [],
        gapDefense: insight?.gapDefense ?? null,
      },
    });
  },

  async 'star-story-builder'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    const focus = cleanMessageWithoutJd(ctx.message);
    const stories = buildStarStories(ctx.profile, focus, jdText);

    if (stories.length === 0) {
      return capabilityText(
        capability,
        '[Deterministic STAR builder] No experience highlights were found in your profile yet. Add verified bullets to your experience section first so STAR stories can be anchored to real evidence.',
        {
          insight: capabilityInsight('star-stories', 'STAR Story Builder — Evidence Needed', { stories: [] }),
          data: { deterministic: true, stories: [], evidenceCount: 0 },
        },
      );
    }

    const lines = [
      `[Deterministic STAR builder] Built ${stories.length} STAR ${stories.length === 1 ? 'story' : 'stories'} grounded strictly in your verified experience highlights:`,
      ...stories.map((s, idx) => `${idx + 1}. ${s.title} — Action: ${s.action}`),
    ];

    return capabilityText(capability, lines.join('\n'), {
      insight: capabilityInsight('star-stories', 'Verified STAR Stories', { stories }),
      data: {
        deterministic: true,
        storyCount: stories.length,
        stories,
        hasJobDescription: Boolean(jdText),
      },
    });
  },

  async 'mock-interview-questions'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    const cur = currentRole(ctx.profile);
    const skills = Array.isArray(ctx.profile?.skills) ? ctx.profile.skills.map((s) => String(s).trim()).filter(Boolean) : [];
    const alignment = jdText ? keywordCoverage(ctx.profile, jdText) : null;
    const questions = [];

    if (cur?.highlights?.length) {
      for (const h of cur.highlights.slice(0, 2)) {
        questions.push({
          category: 'behavioral',
          prompt: `Walk me through how you executed this work as ${cur.role}${cur.company ? ` at ${cur.company}` : ''}: "${h}" What trade-offs did you make?`,
          groundedIn: `${cur.role}${cur.company ? ` · ${cur.company}` : ''}`,
          answerTips: 'Use STAR structure and cite only outcomes present in your verified bullet.',
        });
      }
    }

    const focusSkills = (alignment?.emphasized?.length ? alignment.emphasized : skills).slice(0, 2);
    for (const skill of focusSkills) {
      questions.push({
        category: 'technical-or-domain',
        prompt: `Tell me about a concrete production or project problem where you relied on ${skill}. What went wrong first, and how did you verify the fix?`,
        groundedIn: `Verified skill: ${skill}`,
        answerTips: `Tie ${skill} to a real role in your profile rather than speaking in abstractions.`,
      });
    }

    if (alignment?.missing?.length) {
      const gap = alignment.missing[0];
      questions.push({
        category: 'gap-probe',
        prompt: `This role mentions ${gap}, which is not listed as a primary skill on your profile. How would you ramp up on it in your first 30 days?`,
        groundedIn: `JD gap: ${gap}`,
        answerTips: 'Acknowledge the gap honestly, pivot to adjacent verified experience, and outline a concrete ramp plan.',
      });
    }

    questions.push({
      category: 'role-alignment',
      prompt: `Looking at your background${ctx.profile?.headline ? ` as ${ctx.profile.headline}` : ''}, what kind of team problem are you best positioned to own immediately?`,
      groundedIn: ctx.profile?.headline || 'Profile summary',
      answerTips: 'Connect your strongest verified highlight directly to the team priorities in the role.',
    });

    const summary = `[Deterministic mock interview] Prepared ${questions.length} grounded practice questions from your verified profile${jdText ? ' and attached job description' : ''}.`;

    return capabilityText(capability, summary, {
      insight: capabilityInsight('mock-interview', 'Mock Interview Question Bank', {
        questions,
        coveragePct: alignment?.coveragePct ?? null,
      }),
      data: {
        deterministic: true,
        hasJobDescription: Boolean(jdText),
        questionCount: questions.length,
        questions,
      },
    });
  },

  async 'gap-defense-coach'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    const alignment = keywordCoverage(ctx.profile, jdText);
    const evidence = evidenceLines(ctx.profile, 4);
    const verifiedSkills = Array.isArray(ctx.profile?.skills) ? ctx.profile.skills.filter(Boolean) : [];

    if (!alignment) {
      return capabilityText(
        capability,
        '[Deterministic gap defense] Could not compute a skill-gap diff because your profile has no skills listed or the job description has too few extractable keywords. Add verified skills to your profile and attach the full job description.',
        {
          insight: capabilityInsight('gap-defense', 'Gap Defense Coach — More Profile Evidence Needed', { gaps: [] }),
          data: { deterministic: true, gaps: [], coveragePct: 0, matchedSkills: [] },
        },
      );
    }

    if (alignment.missing.length === 0) {
      return capabilityText(
        capability,
        `[Deterministic gap defense] Your verified skills cover all extracted job description keywords (${alignment.coveragePct}% coverage). No skill gaps to defend — focus on concrete STAR examples for ${alignment.emphasized.slice(0, 4).join(', ')}.`,
        {
          insight: tailorGapInsight(alignment),
          data: {
            deterministic: true,
            coveragePct: alignment.coveragePct,
            matchedSkills: alignment.emphasized,
            gaps: [],
          },
        },
      );
    }

    const pivotAnchor = evidence[0]?.text ?? (verifiedSkills.length > 0 ? `verified work across ${verifiedSkills.slice(0, 3).join(', ')}` : 'your verified project history');
    const coaching = alignment.missing.slice(0, 5).map((gap) => ({
      gap,
      acknowledgeScript: `I have not used ${gap} directly in production yet, so I want to be transparent about that.`,
      pivotToVerified: `Where I have directly adjacent experience is ${pivotAnchor}.`,
      rampPlanPrompt: `Explain how you would close the ${gap} gap in your first 2–4 weeks using documentation, code reviews, and pairing with the team.`,
      doNotClaim: `Never claim hands-on years or production metrics in ${gap} that are not in your verified profile.`,
    }));

    const summary = `[Deterministic gap defense] Identified ${coaching.length} honest JD ${coaching.length === 1 ? 'gap' : 'gaps'} (${coaching.map((c) => c.gap).join(', ')}) at ${alignment.coveragePct}% keyword coverage. Acknowledge each gap directly and pivot to verified adjacent evidence.`;

    return capabilityText(capability, summary, {
      insight: capabilityInsight('gap-defense', 'Honest Gap-Defense Coaching', {
        coveragePct: alignment.coveragePct,
        matchedSkills: alignment.emphasized,
        coaching,
      }),
      data: {
        deterministic: true,
        coveragePct: alignment.coveragePct,
        matchedSkills: alignment.emphasized,
        gaps: coaching,
      },
    });
  },

  async 'company-interview-brief'({ capability, ctx }) {
    const jdText = extractAttachedJd(ctx.message);
    const companyName = extractCompanyName(ctx.message, jdText);
    const registry = loadEmployerRegistry();
    const matchedEmployer = companyName
      ? registry.entries.find((e) => e.name.toLowerCase().includes(companyName.toLowerCase()) || companyName.toLowerCase().includes(e.name.toLowerCase())) ?? null
      : null;
    const alignment = jdText ? keywordCoverage(ctx.profile, jdText) : null;

    const questionsToAsk = [
      'What are the top two measurable outcomes expected in the first 90 days for this role?',
      'How does the team handle architecture reviews, cross-functional handoffs, and priority shifts?',
      'What distinguishes someone who does well in this role from someone who struggles?',
    ];

    const parts = [];
    if (matchedEmployer) {
      parts.push(`Local verified employer record found for ${matchedEmployer.name} (${matchedEmployer.city}, ${matchedEmployer.country}${matchedEmployer.industry ? ` · ${matchedEmployer.industry}` : ''}, ATS: ${matchedEmployer.atsPortal}).`);
    } else if (companyName) {
      parts.push(`No local employer registry record found for "${companyName}".`);
    } else {
      parts.push('No specific company name was detected in your prompt.');
    }
    if (alignment) {
      parts.push(`Attached JD alignment: ${alignment.coveragePct}% keyword coverage (${alignment.emphasized.slice(0, 4).join(', ') || 'none matched'}).`);
    }
    parts.push('Live web research (recent news, funding, Glassdoor interview rounds, culture ratings) is unavailable offline — verify those details directly on the employer site before your interview.');

    return capabilityText(capability, `[Deterministic company brief] ${parts.join(' ')}`, {
      insight: capabilityInsight('company-brief', `Company Interview Brief${matchedEmployer ? ` — ${matchedEmployer.name}` : companyName ? ` — ${companyName}` : ''}`, {
        employer: matchedEmployer,
        liveResearchAvailable: false,
        alignment: alignment ? { coveragePct: alignment.coveragePct, matched: alignment.emphasized, missing: alignment.missing } : null,
        questionsToAsk,
      }),
      data: {
        deterministic: true,
        requestedCompany: companyName,
        matchedEmployer,
        localRegistryCount: registry.entries.length,
        liveResearchAvailable: false,
        hasJobDescription: Boolean(jdText),
        alignment: alignment ? { coveragePct: alignment.coveragePct, matched: alignment.emphasized, missing: alignment.missing } : null,
        questionsToAsk,
      },
    });
  },

  async 'offer-analysis'({ capability, ctx }) {
    const baseGuidance = analyzeOfferCtc(ctx.profile, ctx.message, ctx.marketSalary ?? null);
    const parsed = parseOfferComponents(ctx.message);
    const expectedMin = Number(ctx.profile?.minSalary ?? 0);

    let floorAssessment = 'no-floor-set';
    if (expectedMin > 0 && parsed.fixed) {
      floorAssessment = parsed.fixed.value >= expectedMin ? 'meets-or-exceeds-floor' : 'below-floor';
    } else if (expectedMin > 0 && parsed.total) {
      floorAssessment = parsed.total.value >= expectedMin ? 'total-meets-floor-verify-fixed' : 'below-floor';
    }

    const variableRealizationEstimate = parsed.variable
      ? {
          stated: parsed.variable.value,
          conservative70Pct: Math.round(parsed.variable.value * 0.7 * 100) / 100,
          moderate80Pct: Math.round(parsed.variable.value * 0.8 * 100) / 100,
          unit: parsed.variable.unit,
        }
      : null;

    const summary = `[Deterministic offer analysis] ${baseGuidance}\nNote: Live market salary benchmarks are unavailable offline — this analysis uses only your stated offer figures and profile expectations.`;

    return capabilityText(capability, summary, {
      insight: capabilityInsight('offer-analysis', 'Offer & CTC Breakdown', {
        currency: parsed.currency,
        components: {
          fixed: parsed.fixed,
          variable: parsed.variable,
          equity: parsed.equity,
          total: parsed.total,
        },
        expectedMinSalary: expectedMin > 0 ? expectedMin : null,
        floorAssessment,
        variableRealizationEstimate,
        liveMarketBenchmarksAvailable: false,
      }),
      data: {
        deterministic: true,
        currency: parsed.currency,
        components: {
          fixed: parsed.fixed,
          variable: parsed.variable,
          equity: parsed.equity,
          total: parsed.total,
        },
        rawNumbers: parsed.rawNumbers,
        expectedMinSalary: expectedMin > 0 ? expectedMin : null,
        floorAssessment,
        variableRealizationEstimate,
        liveMarketBenchmarksAvailable: false,
      },
    });
  },

  async 'compensation-negotiation'({ capability, ctx }) {
    const name = candidateName(ctx.profile);
    const cur = currentRole(ctx.profile);
    const parsed = parseOfferComponents(ctx.message);
    const anchors = evidenceLines(ctx.profile, 3);
    const recipient = extractRecipient(ctx.message);
    const askSend = requestsExternalSend(ctx.message) && !ctx.approved;

    const targetLabel = parsed.target
      ? `${parsed.target.value}${parsed.target.unit ? ` ${parsed.target.unit}` : ''}`
      : Number(ctx.profile?.minSalary ?? 0) > 0
        ? String(ctx.profile.minSalary)
        : '[your target fixed compensation]';

    const draftLines = [
      `Hi ${recipient ?? 'Hiring Team'},`,
      '',
      'Thank you for extending the offer and for the conversations throughout the interview process. I am excited about the role and the team.',
      `After reviewing the full compensation structure, I would like to discuss adjusting the fixed component closer to ${targetLabel}, reflecting the scope of the role and my verified track record${cur ? ` as ${cur.role}${cur.company ? ` at ${cur.company}` : ''}` : ''}.`,
    ];
    if (anchors.length > 0) {
      draftLines.push(`Specifically, I am bringing hands-on impact such as: ${anchors[0].text.replace(/\.$/, '')}.`);
    }
    draftLines.push('Would you be open to a brief call to explore whether there is flexibility on base pay, sign-on, or review cadence?');
    draftLines.push('', 'Best regards,', name);
    const body = draftLines.join('\n');

    const guardrails = [
      'Never inflate your current CTC or invent competing offers — background checks and references verify claims.',
      'Negotiate on verified impact and scope; prioritize guaranteed fixed pay over discretionary variable pay.',
      'Live market salary percentiles are unavailable offline — verify external comps independently before anchoring.',
    ];

    const summary = askSend
      ? '[Deterministic negotiation draft — approval required for external send] Prepared a grounded counter-offer draft, but resume-scan never sends external emails automatically. Review and send it yourself after approval.'
      : '[Deterministic negotiation draft] Prepared a grounded compensation negotiation strategy and counter-offer email draft anchored to your verified profile impact.';

    return capabilityText(capability, summary, {
      ...(askSend ? { approvalRequired: true } : {}),
      insight: capabilityInsight('compensation-negotiation', 'Compensation Negotiation Draft', {
        subject: 'Follow-up on offer compensation',
        recipient: recipient ?? 'Hiring Team',
        targetCompensation: targetLabel,
        evidenceAnchors: anchors,
        guardrails,
        body,
      }),
      data: {
        deterministic: true,
        draftOnly: true,
        externalSendBlocked: askSend,
        liveMarketBenchmarksAvailable: false,
        subject: 'Follow-up on offer compensation',
        recipient: recipient ?? 'Hiring Team',
        targetCompensation: targetLabel,
        evidenceAnchors: anchors,
        guardrails,
        body,
      },
    });
  },

  async 'screening-reply'({ capability, ctx }) {
    const text = draftScreeningReply(ctx.profile, ctx.message, null);
    const noQuestions = text.startsWith('Paste the recruiter');
    // the draft goes in the summary itself: InsightCard only renders
    // interview-prep/skill-gap kinds, and a confirmation without the draft
    // is a dead end. the chat IS the surface for conversational content.
    return capabilityText(capability, noQuestions
      ? 'Paste the recruiter\'s message — I extract the screening questions and draft strictly grounded answers.'
      : '[Deterministic screening reply — grounded, gaps flagged]\n\n' + text, {
      insight: capabilityInsight('screening-reply', 'Recruiter Screening Reply', {
        draftOnly: true,
        questionsDetected: !noQuestions,
        body: text,
      }),
    });
  },

  async 'followup-note'({ capability, ctx }) {
    const recipient = extractRecipient(ctx.message);
    const company = extractCompanyName(ctx.message, extractAttachedJd(ctx.message));
    const askSend = requestsExternalSend(ctx.message) && !ctx.approved;
    // interview or application? the two letters are fundamentally different:
    // one thanks for a conversation that happened, the other must not
    // reference one. default to interview only when the message actually
    // mentions one — application language or silence means application.
    // the attached posting is not the user's words — 'application deadline'
    // inside a pasted job description must not flip an explicit post-interview
    // request into an application receipt check.
    const msgLower = cleanMessageWithoutJd(String(ctx.message ?? '')).toLowerCase()
      .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-');
    // negated interviews are not interviews: 'i haven't interviewed yet' must
    // never read as evidence of a completed conversation.
    const negStripped = msgLower
      // response-negations are not interview-negations: 'no response after
      // interviewing' means the interview HAPPENED — strip the response
      // clause itself out of the way first so the interview survives.
      .replace(/(?:no|haven'?t received any|never got|without any)\s+(?:response|reply|answer|word|news)\w*\s+(?:after|since|from)\b/g, ' after ')
      // 'haven't heard back' IS a response-negation — hearing is the
      // response channel. without this the interview dies in the generic
      // event-negation strip below.
      .replace(/(?:haven'?t|didn'?t|have not|did not|never)\s+heard\s+(?:back|anything|a word|from \w+)?\s*(?:after|since)\b/g, ' after ')
      .replace(/(?:haven'?t|have not|had no|no|not yet|never|without)(?:\s+\w+){0,2}\s+(?:interview\w*|phone screen\w*|screening call)/g, ' ')
      // process-vocabulary is not event-evidence: invitations, invites and
      // scheduling reference the process — no conversation has happened.
      .replace(/interview\w*\s+(?:invitation\w*|invite\w*|scheduling|date\w*)/gi, ' ')
      // arrangements are not occurrences: an interview 'lined up' or
      // 'booked' has not happened — same class as invitations.
      .replace(/(?<!(?:completed|finished|aced|nailed|had)\s+(?:the\s+|my\s+)?)(?:interview\w*|phone screen\w*|screening call)\s+(?:was\s+|is\s+)?(?:lined up|scheduled|booked|planned|arranged)\w*\s+for\s+\w+/gi, ' ')
      .replace(/(?<!(?:completed|finished|aced|nailed|had)\s+(?:the\s+|my\s+)?)(?:interview\w*|phone screen\w*|screening call)\s+(?:was\s+|is\s+)?(?:lined up|scheduled|booked|planned|arranged)\w*/gi, ' ');
    // 'thanks' as a closing is not interview evidence — only a reference to
    // the conversation itself is. bare thank-yous appear in every polite
    // message, including application follow-ups.
    // tense is the dimension that decides truth: only a COMPLETED
    // conversation can be followed up on. interview vocabulary alone proves
    // nothing — 'my interview is tomorrow' and 'no word on interview dates'
    // reference events that have not happened, and thanking for them is the
    // false-premise failure. evidence requires past-orientation: a past
    // marker within reach of the reference, or vocabulary that is itself
    // past-tense. explicit future markers veto even when past markers appear.
    const interviewVocab = /\binterview\w*\b|\bphone screen\w*\b|\bscreening call\b|\bhiring manager call\b|\bcall\w*\s+with\s+(?:the\s+)?(?:hiring manager|recruiter|interviewer|team)|\bmet\s+with\s+(?:the\s+)?(?:hiring manager|recruiter|interviewer)/i;
    const pastOriented = new RegExp('(?:after|following|post[- ]|completed|finished|had|was|went|last week|yesterday|earlier)[\\s\\w-]{0,40}' + interviewVocab.source + '|' + interviewVocab.source + '[\\s\\w-]{0,30}(?:ago|last week|yesterday|earlier today|this morning)', 'i');
    const futureVetoPattern = /(?:interview\w*|call\w*|phone screen\w*)[\s\w-]{0,30}(?:tomorrow|next week|upcoming|is scheduled|is planned|hasn'?t happened|not happened yet)|(?:tomorrow|next week|upcoming|scheduled for)[\s\w-]{0,25}(?:interview\w*|call\w*)/i;
    // proximity cannot cross clause boundaries: 'i interviewed yesterday —
    // next week they'll decide' dates the DECISION, not the interview. the
    // veto only fires when the marker shares a clause with the event.
    const futureVetoInClause = (text) => {
      const raw = text.split(/[.!?;]\s+|\s+-\s+/);
      const clauses = [];
      for (const clause of raw) {
        // a fragment of pure date-preposition ('for tomorrow', 'on friday')
        // is not its own clause — it attaches backward to the event it dates.
        if (clauses.length && /interview\w*|call\w*|screen\w*/.test(clauses[clauses.length - 1]) && /^\s*(?:for|on|at|in)\s+(?:tomorrow|next\s+\w+|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d)/.test(clause) && !/\b(?:i|they|we|she|he|the recruiter|the manager)\b/.test(clause)) {
          clauses[clauses.length - 1] += ' ' + clause;
        } else clauses.push(clause);
      }
      return clauses.some((clause) => futureVetoPattern.test(clause));
    };
    // cancellation is anti-evidence: 'interviewing was postponed' means the
    // conversation never happened — 'after' + vocab is not enough when the
    // event was cancelled, rescheduled or never held.
    const cancellationVeto = /(?:interview\w*|call\w*|phone screen\w*)[\s\w-]{0,25}(?:postponed|cancelled|canceled|rescheduled|didn'?t happen|never happened|fell through)|(?:postponed|cancelled|canceled|rescheduled)[\s\w-]{0,20}(?:interview\w*|call\w*)/i;
    // explicit completion outranks future mentions: 'finished round 1 — the
    // next round is tomorrow' describes a COMPLETED conversation plus a
    // future one; the follow-up correctly references what completed. the
    // veto exists for 'had a screening call scheduled for tomorrow' — where
    // the only event never happened — not to erase completed rounds.
    // completion claims can themselves be negated or future-framed:
    // 'haven't finished round 1 yet' and 'once I've finished tomorrow' are
    // not completions. strip those frames before testing, and bound 'screen'
    // — 'completed the screening questionnaire' is paperwork, not a
    // conversation.
    const completionStripped = negStripped
      .replace(/(?:haven'?t|have not|not yet|never|didn'?t)\s+(?:finished|completed|wrapped up|aced|nailed)\w*\s+(?:the\s+|my\s+)?[\w-]{0,15}(?:\s+(?:or|and)\s+(?:finished|completed|wrapped up|aced|nailed)\w*\s+(?:the\s+|my\s+)?(?:first\s+|second\s+|final\s+)?(?:rounds?\s*\d?|interview\w*|loop|panel|screen(?!\w)))?(?:\s+yet)?/gi, ' ')
      .replace(/(?:once|when|after)\s+i'?ve?\s+(?:finished|completed)\w*[\s\w-]{0,30}/gi, ' ');
    const explicitCompletion = /(?:finished|completed|went well|aced|nailed|wrapped up)\s+(?:the\s+|my\s+)?(?:first\s+|second\s+|final\s+)?(?:rounds?\s*\d|rounds?|interview\w*|loop|panel|screen(?!\w))(?!\w)|(?:first|second|final|round\s*\d)\s+(?:round\s+)?(?:interview\w*\s+)?(?:is\s+done|went|is behind)/i;
    // completed screening CALLS count — paperwork does not
    const completedScreen = /(?:finished|completed|had|went well)\s+(?:the\s+|my\s+)?(?:phone\s+)?screen(?:ing)?\s+call(?!\w)/i;
    const pastEvidence = interviewVocab.test(negStripped) && pastOriented.test(negStripped) && !cancellationVeto.test(negStripped);
    const completed = explicitCompletion.test(completionStripped) || completedScreen.test(completionStripped);
    const hasInterview = completed || (pastEvidence && (!futureVetoInClause(negStripped) || completed))
      || /\bmet\s+with\s+(?:the\s+)?(?:hiring manager|recruiter|interviewer)/.test(negStripped)
      || /thank\w*\s+(?:you\s+)?(?:for\s+)?(?:the\s+)?(?:interview|conversation|call|chat|meeting)/.test(negStripped);
    const hasApplicationLanguage = /\bapplication\b|\bapplied\b|\bapplying\b|\bresume\b|\bcv\b/.test(msgLower);
    // when both appear the interview wins — the conversation is the more
    // recent event. when NEITHER appears the default is the application
    // variant: its premise (you applied) is verifiably true for users of a
    // job-application tracker, while the interview variant thanks them for a
    // conversation that may never have happened — the false-premise failure
    // this product exists to prevent.
    const interviewContext = hasInterview;
    let body = interviewContext ? generateFollowupNote(ctx.profile) : generateApplicationFollowup(ctx.profile);
    if (recipient) {
      body = body.replace(/^Hi,/, `Hi ${recipient},`);
    }
    const subject = interviewContext
      ? (company ? `Following up on our interview — ${company}` : 'Following up on our recent interview')
      : (company ? `Following up on my application — ${company}` : 'Following up on my application');

    const summary = askSend
      ? '[Deterministic follow-up draft — approval required for external send] Drafted your post-interview follow-up note locally. resume-scan does not send external emails without your explicit review and send action.'
      : `[Deterministic follow-up draft] Drafted a grounded ${interviewContext ? 'post-interview' : 'application'} follow-up note${recipient ? ` for ${recipient}` : ''}. Review before sending.`;

    return capabilityText(capability, summary, {
      ...(askSend ? { approvalRequired: true } : {}),
      insight: capabilityInsight('followup-note', 'Post-Interview Follow-Up Draft', {
        subject,
        recipient: recipient ?? 'Hiring Team',
        body,
      }),
      data: {
        deterministic: true,
        draftOnly: true,
        externalSendBlocked: askSend,
        subject,
        recipient: recipient ?? 'Hiring Team',
        company,
        body,
      },
    });
  },

  async 'thankyou-note'({ capability, ctx }) {
    const name = candidateName(ctx.profile);
    const cur = currentRole(ctx.profile);
    const recipient = extractRecipient(ctx.message);
    const topic = extractTopic(ctx.message);
    const askSend = requestsExternalSend(ctx.message) && !ctx.approved;
    const topHighlight = cur?.highlights?.[0] ?? null;

    const lines = [
      `Hi ${recipient ?? 'Interviewer'},`,
      '',
      `Thank you for taking the time to speak with me today${topic ? ` about ${topic}` : ''}. I appreciated learning more about the team's priorities and how this role contributes.`,
    ];
    if (topHighlight) {
      lines.push(`Our conversation reinforced how closely my verified experience${cur ? ` as ${cur.role}${cur.company ? ` at ${cur.company}` : ''}` : ''} (${topHighlight.replace(/\.$/, '').slice(0, 140)}) aligns with what you are building.`);
    }
    lines.push('Thank you again for your time and thoughtful questions. I look forward to staying in touch regarding next steps.');
    lines.push('', 'Warm regards,', name);
    const body = lines.join('\n');
    const subject = recipient ? `Thank you for the interview, ${recipient}` : 'Thank you for the interview conversation';

    const summary = askSend
      ? '[Deterministic thank-you draft — approval required for external send] Drafted your thank-you note locally. resume-scan never sends external emails automatically.'
      : `[Deterministic thank-you draft] Drafted a post-interview thank-you note${recipient ? ` for ${recipient}` : ''} grounded in your verified profile.`;

    return capabilityText(capability, summary, {
      ...(askSend ? { approvalRequired: true } : {}),
      insight: capabilityInsight('thankyou-note', 'Interview Thank-You Note Draft', {
        subject,
        recipient: recipient ?? 'Interviewer',
        topicMentioned: topic,
        body,
      }),
      data: {
        deterministic: true,
        draftOnly: true,
        externalSendBlocked: askSend,
        subject,
        recipient: recipient ?? 'Interviewer',
        topicMentioned: topic,
        body,
      },
    });
  },

  async 'rejection-response'({ capability, ctx }) {
    const name = candidateName(ctx.profile);
    const cur = currentRole(ctx.profile);
    const recipient = extractRecipient(ctx.message);
    const company = extractCompanyName(ctx.message, extractAttachedJd(ctx.message));
    const askSend = requestsExternalSend(ctx.message) && !ctx.approved;

    const lines = [
      `Hi ${recipient ?? 'Hiring Team'},`,
      '',
      `Thank you for letting me know about the decision${company ? ` at ${company}` : ''} and for the time your team invested in reviewing my background.`,
      `While I am disappointed not to move forward for this opening, I enjoyed learning about the team and remain interested in future roles where my experience${cur ? ` as ${cur.role}` : ''} could be a strong match.`,
      'If you are able to share a brief line of feedback on what would strengthen my candidacy for future openings, I would genuinely appreciate it.',
      '',
      'Wishing you and the team every success with the hire.',
      '',
      'Best regards,',
      name,
    ];
    const body = lines.join('\n');
    const subject = company ? `Thank you for the update — ${company}` : 'Thank you for the interview update';

    const summary = askSend
      ? '[Deterministic rejection reply — approval required for external send] Drafted a graceful rejection response locally. resume-scan never sends external emails automatically.'
      : `[Deterministic rejection reply] Drafted a graceful, relationship-preserving rejection response${company ? ` for ${company}` : ''}.`;

    return capabilityText(capability, summary, {
      ...(askSend ? { approvalRequired: true } : {}),
      insight: capabilityInsight('rejection-response', 'Graceful Rejection Response Draft', {
        subject,
        recipient: recipient ?? 'Hiring Team',
        company,
        body,
      }),
      data: {
        deterministic: true,
        draftOnly: true,
        externalSendBlocked: askSend,
        subject,
        recipient: recipient ?? 'Hiring Team',
        company,
        body,
      },
    });
  },
};
