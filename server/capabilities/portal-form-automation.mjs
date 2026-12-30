/** Portal form automation lane: inspects/maps real portal state when supplied and pauses instead of bypassing human checks. */
import { capabilityText } from './shared.mjs';
import { extractFormFieldsFromHtml, analyzeAndMapForm, getFormAiStatus } from '../ai/formIntelligence.mjs';
import { lookupAnswer } from '../services/qaMemoryBank.mjs';

const lower = (v) => String(v ?? '').toLowerCase();
function portalType(text) {
  const t = lower(text);
  for (const type of ['workday', 'greenhouse', 'lever', 'ashby', 'smartrecruiters', 'taleo', 'icims']) if (t.includes(type)) return type;
  if (/linkedin\.com/.test(t)) return 'linkedin';
  if (/indeed\.com/.test(t)) return 'indeed';
  return /https?:\/\//.test(t) ? 'custom' : 'unknown';
}
function htmlFromContext(ctx) {
  return String(ctx.services?.html ?? ctx.services?.portalHtml ?? (ctx.message.includes('<input') || ctx.message.includes('<form') ? ctx.message : ''));
}
async function fieldsFromContext(ctx) {
  if (Array.isArray(ctx.services?.fields) && ctx.services.fields.length) return ctx.services.fields;
  const html = htmlFromContext(ctx);
  return html ? extractFormFieldsFromHtml(html) : [];
}
function valueForSlot(profile, slot) {
  const direct = {
    fullName: profile?.fullName, firstName: String(profile?.fullName ?? '').split(/\s+/)[0], lastName: String(profile?.fullName ?? '').split(/\s+/).slice(1).join(' '),
    email: profile?.email, phone: profile?.phone, location: profile?.location, linkedInUrl: profile?.linkedInUrl, portfolioUrl: profile?.portfolioUrl,
    headline: profile?.headline, education: profile?.education, skills: Array.isArray(profile?.skills) ? profile.skills.join(', ') : null,
  };
  return direct[slot] ?? null;
}

export const handlers = {
  'detect-portal-type': ({ capability, ctx }) => {
    const type = portalType(ctx.message || ctx.services?.url || '');
    return capabilityText(capability, type === 'unknown' ? 'No portal URL or recognizable ATS name was supplied, so the portal type is unknown.' : `Detected portal type: ${type}. Detection is based on the URL/portal text only; the form still gets field-level verification before filling.`, { data: { portalType: type, url: ctx.services?.url ?? null } });
  },

  'map-form-fields': async ({ capability, ctx }) => {
    const fields = await fieldsFromContext(ctx);
    if (!fields.length) return capabilityText(capability, 'No portal fields or HTML were supplied. Open the real portal page with the extension or paste form HTML; I will not guess fields from the domain alone.', { data: { action: 'portal-state-required' } });
    const analysis = await analyzeAndMapForm({ fields, html: htmlFromContext(ctx), profile: ctx.profile, job: ctx.services?.job });
    const mapped = analysis?.mappings ?? analysis?.fields ?? [];
    return capabilityText(capability, `Mapped ${mapped.length || fields.length} visible portal fields using deterministic labels plus local embedding assistance when available. Low-confidence fields remain review-required.`, { data: { mappings: mapped, fieldCount: fields.length, formAi: getFormAiStatus() } });
  },

  'autofill-profile': async ({ capability, ctx }) => {
    const fields = await fieldsFromContext(ctx);
    if (!fields.length) return capabilityText(capability, 'No live form state is available, so no autofill was performed. Pair the extension on the portal page first.', { data: { action: 'no-side-effect', approvalRequired: true } });
    const preview = fields.map((f) => {
      const slot = f.matchedSlot ?? f.slot ?? f.canonicalSlot ?? null;
      return { fieldId: f.id ?? f.name ?? f.label, label: f.label ?? f.name, slot, value: slot ? valueForSlot(ctx.profile, slot) : null, confidence: f.confidence ?? null };
    });
    return capabilityText(capability, `Prepared an autofill preview for ${preview.length} fields. This chat capability does not submit or write into the portal; the paired extension must perform the visible fill and stop for review.`, { data: { preview, action: 'preview-only', sideEffectDeferredToExtension: true } });
  },

  'upload-correct-resume': ({ capability, ctx }) => {
    const tailored = Boolean(ctx.services?.tailoredResumePdfPath || ctx.profile?.tailoredResumePdfPath);
    return capabilityText(capability, tailored ? 'A tailored resume PDF artifact is available for the active workflow; the portal upload step can use that exact file after user review.' : 'No tailored resume artifact is available. Generate/review the correct PDF first; I will not upload a stale or unknown file.', { data: { action: tailored ? 'artifact-present' : 'artifact-required', path: ctx.services?.tailoredResumePdfPath ?? null } });
  },

  'answer-screening-question': async ({ capability, ctx }) => {
    const rawMessage = String(ctx.services?.question ?? ctx.message ?? '');
    const questionMarks = (rawMessage.match(/\?/g) ?? []).length;
    const imperativeVerbs = '(?:tell me|confirm|share|let me know|describe|explain|list|outline|specify|state|indicate)';
const clauseInitial = (rawMessage.match(new RegExp('(?:^|[.!?;]\\s+|\\n)\\s*(?:[-*•]|\\d+[.)])?\\s*(?:please\\s+)?' + imperativeVerbs + '\\b', 'gim')) ?? []).length;
const coordinated = (rawMessage.match(new RegExp('\\b(?:and|also)\\s+(?:please\\s+)?' + imperativeVerbs + '\\b', 'gi')) ?? []).length;
// post-colon imperatives count only when the pre-colon segment is a bare
// heading: 'answer these: tell me X' — the colon introduces the list. in
// 'describe your approach: explain how' the pre-colon clause carries its own
// request imperative, so the post-colon verb is content, not a new request.
const postColon = (rawMessage.match(/:[^\n:]*/g) ?? []).reduce((n, seg) => {
  const [head, tail] = [seg.slice(0, 0), seg.slice(1)];
  void head;
  const before = rawMessage.slice(0, rawMessage.indexOf(seg));
  const lineHead = before.slice(before.lastIndexOf('\n') + 1);
  const headHasRequest = new RegExp(imperativeVerbs, 'i').test(lineHead);
  const tailHas = new RegExp('^\\s*(?:please\\s+)?' + imperativeVerbs + '\\b', 'i').test(tail);
  return n + (!headHasRequest && tailHas ? 1 : 0);
}, 0);
const imperativeRequests = clauseInitial + coordinated + postColon;
const threadlike = questionMarks >= 2 || imperativeRequests >= 2 || /(?:recruiter|hiring manager|hr)(?:\s+\w+){0,2}\s+(?:reached out|asked|emailed|messaged|contacted|sent)|reached out to me/i.test(rawMessage);
    if (threadlike) {
      return capabilityText(capability, 'This looks like a recruiter thread with multiple questions — not a single portal field. Ask to answer the recruiter\'s screening questions instead: each answer drafts grounded in your verified profile facts, with honest gaps flagged.', { data: { action: 'redirect-conversational-screening' } });
    }
    const q = rawMessage.replace(/^(answer|draft|screening)\s*/i, '').slice(0, 500);
    const facts = [ctx.profile?.summary, ...(ctx.profile?.experience ?? []).flatMap((e) => e.highlights ?? [])].filter(Boolean).slice(0, 5);
    if (!q.trim() || !facts.length) return capabilityText(capability, 'I need the exact screening question and verified profile evidence before drafting an answer.', { data: { action: 'evidence-required' } });
    const answer = `${facts[0]}`.slice(0, 450);
    return capabilityText(capability, `Drafted a first-person screening answer from verified profile evidence only. Review before use: “${answer}”`, { data: { question: q, answer, evidence: facts, draftOnly: true } });
  },

  'qa-memory-recall': async ({ capability, ctx }) => {
    const question = String(ctx.services?.question ?? ctx.message ?? '').replace(/recall|remember|qa memory/gi, '').trim();
    if (!question) return capabilityText(capability, 'Provide the screening question to recall from the local Q&A memory bank.', { data: { action: 'question-required' } });
    const hit = await lookupAnswer(question);
    return capabilityText(capability, hit ? `Recalled a prior human-approved answer with similarity ${Math.round((hit.similarity ?? 0) * 100)}%. Review before reuse.` : 'No sufficiently similar approved answer exists in local Q&A memory. I will not fabricate one silently.', { data: { hit, question } });
  },

  'low-confidence-escalation': ({ capability, ctx }) => {
    const fields = Array.isArray(ctx.services?.fields) ? ctx.services.fields : [];
    const low = fields.filter((f) => typeof f.confidence === 'number' && f.confidence < 0.72);
    return capabilityText(capability, low.length ? `${low.length} field(s) are below the confidence threshold and must pause for human review: ${low.map((f) => f.label ?? f.name ?? f.id).slice(0, 5).join(', ')}.` : 'No low-confidence fields are present in the supplied portal state. Any future uncertain mapping should still pause rather than guess.', { data: { lowConfidence: low, threshold: 0.72 } });
  },

  'captcha-pause': ({ capability }) => capabilityText(capability, 'CAPTCHA detected/policy boundary: automation must pause immediately and wait for the human. I will never solve, bypass, or delegate around a CAPTCHA.', { data: { action: 'pause-for-human', bypass: false } }),

  'otp-resume': ({ capability }) => capabilityText(capability, 'OTP boundary: automation pauses until you enter the verification code or explicitly resend/restart through the approved workflow. I will not read private inboxes or bypass OTP.', { data: { action: 'pause-for-otp', bypass: false } }),

  'submission-evidence-capture': ({ capability, ctx }) => {
    const evidence = ctx.services?.submissionEvidence ?? null;
    return capabilityText(capability, evidence ? 'Submission evidence is present and can be attached to the application audit trail.' : 'No positive submission evidence was supplied. The application must not be marked submitted from a button click alone; capture confirmation text, URL, screenshot metadata, or portal status first.', { data: { action: evidence ? 'evidence-present' : 'positive-evidence-required', evidence } });
  },
};
