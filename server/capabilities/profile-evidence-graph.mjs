/** Profile evidence graph lane: only explicit user/profile facts mutate; every output carries evidence or an honest missing-evidence status. */
import { capabilityText, mutationThroughTool, evidenceLines, profileCompletion, fingerprint } from './shared.mjs';
import { loadEmployerRegistry } from '../services/employerRegistry.mjs';

const str = (v) => String(v ?? '').trim();
const lower = (v) => String(v ?? '').toLowerCase();
const list = (v) => Array.isArray(v) ? v.filter(Boolean) : [];

const FIELD_NAMES = [
  'experience id', 'portfolio url', 'linkedin url', 'full name', 'add skill', 'education text',
  'role', 'title', 'position', 'company', 'employer', 'duration', 'dates', 'period', 'name', 'headline',
  'email', 'phone', 'mobile', 'location', 'city', 'linkedin', 'portfolio', 'website', 'education', 'degree', 'id', 'skill', 'at',
].sort((a, b) => b.length - a.length);
const EXPERIENCE_FIELD_NAMES = ['experience id', 'id', 'role', 'position', 'title', 'company', 'employer', 'at', 'duration', 'dates', 'period', 'highlights', 'highlight'];
const IDENTITY_FIELD_NAMES = ['full name', 'name', 'headline', 'title', 'email', 'mobile', 'phone', 'location', 'city', 'linkedin url', 'linkedin', 'portfolio url', 'portfolio', 'website'];
const EDUCATION_FIELD_NAMES = ['education text', 'education', 'degree'];
const SKILL_FIELD_NAMES = ['add skill', 'skill'];
const escapeRx = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function commandText(message) {
  return String(message ?? '').split(/\r?\n\s*\[Attached Job Description\]\s*\r?\n/i)[0];
}

function fieldsFromMessage(message, ambiguityKeys = FIELD_NAMES, extraToKeys = [], hardBoundaryKeys = ambiguityKeys) {
  const text = commandText(message);
  const keys = [...new Set(hardBoundaryKeys)].sort((a, b) => b.length - a.length);
  const scopedKeys = [...new Set(ambiguityKeys)].sort((a, b) => b.length - a.length);
  const fieldPattern = keys.map(escapeRx).join('|');
  const scopedPattern = scopedKeys.map(escapeRx).join('|');
  const baseToKeys = ['experience id', 'education text', 'id'];
  const toKeyList = [...baseToKeys, ...extraToKeys].filter((key) => keys.includes(key));
  const toKeys = toKeyList.map(escapeRx).join('|');
  const looseToKeys = [...baseToKeys, ...extraToKeys].filter((key) => scopedKeys.includes(key)).map(escapeRx).join('|');
  const toAssignment = toKeys ? `(?:(${toKeys})\\s+to\\s+)` : '(?!)';
  const isAssignment = `(${fieldPattern})\\s*(?:(?:is|are)\\s+|[:=]\\s*)`;
  const rx = new RegExp(`(?:^|([,;\\r\\n]\\s*|[\\s,(]|\\.\\s+(?:update|set|change|replace|add)\\s+(?:identity\\s+|experience\\s+|education\\s+)?))(?:${toAssignment}|${isAssignment})`, 'gi');
  const looseAssignment = new RegExp(`(?:${looseToKeys ? `(?:${looseToKeys})\\s+to\\s+|` : ''}(?:${scopedPattern})\\s*(?:(?:is|are)\\s+|[:=]\\s*))`, 'i');
  const markers = [];
  let match;
  while ((match = rx.exec(text))) {
    const boundary = match[1];
    const explicitlyDelimited = boundary === undefined || /[,;\r\n]/.test(boundary) || /^\./.test(boundary);
    if (markers.length === 0 || explicitlyDelimited) {
      markers.push({ key: (match[2] ?? match[3]).toLowerCase(), start: match.index, valueStart: rx.lastIndex, corrective: typeof boundary === 'string' && boundary.startsWith('.') });
    }
  }
  const out = {};
  for (let i = 0; i < markers.length; i += 1) {
    const marker = markers[i];
    const end = markers[i + 1]?.start ?? text.length;
    const value = text.slice(marker.valueStart, end)
      .trim()
      .replace(/(?:\s*(?:[;,]|\band\b|\bthen\b)\s*)+$/i, '')
      .trim();
    if (value && looseAssignment.test(value)) {
      out.__ambiguous = true;
      continue;
    }
    if (value && (out[marker.key] === undefined || marker.corrective)) out[marker.key] = value;
  }
  return out;
}

function fieldFromMessage(message, names, ambiguityKeys = names, extraToKeys = [], hardBoundaryKeys = ambiguityKeys) {
  const fields = fieldsFromMessage(message, ambiguityKeys, extraToKeys, hardBoundaryKeys);
  for (const name of names) {
    const hit = fields[String(name).toLowerCase()];
    if (!fields.__ambiguous && hit) return hit;
  }
  return null;
}

function parseSkill(message) {
  const text = commandText(message);
  const direct = text.match(/add\s+skill\s+(.+?)(?=\s+(?:with\s+evidence|as\s+a\s+verified|as\s+a\s+user(?:-|\s)supplied|to\s+(?:my\s+)?profile)\b|[;,|\r\n]|$)/i)?.[1]?.trim();
  const usableDirect = direct && !/^(?:with|as|to)(?:\s|$)/i.test(direct) ? direct : null;
  return fieldFromMessage(message, ['add skill', 'skill'], SKILL_FIELD_NAMES, [], FIELD_NAMES)
    ?? usableDirect
    ?? text.match(/add\s+([a-z0-9+#.\- ]{2,60})\s+(?:as|to)\s+(?:a\s+)?skill/i)?.[1]?.trim()
    ?? null;
}

function parseEducationText(message) {
  const text = commandText(message);
  const rx = /(?:^|[\s,(])(?:(education\s+text)\s+(?:to|is|are)\s+|(education|degree)\s*(?:(?:is|are)\s+|[:=]\s*))/gi;
  const matches = [];
  let match;
  while ((match = rx.exec(text))) matches.push({ index: match.index, end: rx.lastIndex });
  if (!matches.length) return null;
  const commanded = matches.find((candidate) => /(?:^|[.!?;\r\n]\s*)(?:please\s+)?(?:update|set|change|replace)(?:\s+my)?\s*$/i.test(text.slice(Math.max(0, candidate.index - 40), candidate.index)));
  const selected = commanded ?? matches[0];
  const value = text.slice(selected.end).trim();
  return value || null;
}

function splitTrailingExperienceId(text) {
  const match = /(?:^|[,;.\r\n]\s*)(?:experience\s+id|id)(?:\s+(?:to|is)\s+|\s*[:=]\s*)([A-Za-z0-9_-]{1,80})[.!?]?\s*$/i.exec(text);
  if (!match) return { text, strippedText: text, id: null };
  const strippedText = text.slice(0, match.index).trim();
  return { text, strippedText: text[match.index] === '.' ? `${strippedText}.` : strippedText, id: match[1] };
}

function splitExperienceHighlight(text, includeTargetSelectors = true) {
  const match = /(?:^|[,;.\r\n]\s*)highlights?\s*(?:(?:are|is)\s+|[:=]\s*)/i.exec(text);
  if (!match) return { fieldText: text, highlightText: null };
  const start = match.index;
  const valueStart = match.index + match[0].length;
  const before = text.slice(0, start);
  const trailingId = splitTrailingExperienceId(text.slice(valueStart));
  const after = includeTargetSelectors && trailingId.id ? trailingId.strippedText : trailingId.text;
  const idSuffix = trailingId.id ? `; id is ${trailingId.id}` : '';
  const hasExplicitRoleBefore = /(?:^|[\s,(;|])(?:role|position|title)\s*(?:(?:is)\s+|[:=]\s*)/i.test(before);
  const hasExplicitTargetBefore = /(?:^|[\s,(;|])(?:experience\s+id|id)(?:\s+(?:to|is)\s+|\s*[:=]\s*)/i.test(before);
  const idPattern = '(?:experience\\s+id|id)(?:\\s+(?:to|is)\\s+|\\s*[:=]\\s*)';
  const otherFieldPattern = '(?:(?:company|employer)\\s+to\\s+|(?:role|position|title|company|employer|duration|dates|period|at)\\s*(?:is\\s+|[:=]\\s*))';
  const fieldPattern = hasExplicitRoleBefore
    ? (includeTargetSelectors && !hasExplicitTargetBefore ? idPattern : '(?!)')
    : (includeTargetSelectors ? `(?:${idPattern}|${otherFieldPattern})` : otherFieldPattern);
  const boundaryPattern = includeTargetSelectors && hasExplicitRoleBefore ? '[,;.\\r\\n]' : '[,;\\r\\n]';
  const nextField = new RegExp(`(?:^|${boundaryPattern}\\s*)${fieldPattern}`, 'i').exec(after);
  if (nextField) {
    return {
      fieldText: `${before} ${after.slice(nextField.index)}${idSuffix}`,
      highlightText: after.slice(0, nextField.index),
    };
  }
  return { fieldText: `${before}${idSuffix} `, highlightText: after };
}

function experienceParts(message, includeTargetSelectors = true) {
  return splitExperienceHighlight(commandText(message), includeTargetSelectors);
}

function parseExperience(message, includeTargetSelectors = true) {
  const { fieldText, highlightText } = experienceParts(message, includeTargetSelectors);
  const experienceToKeys = ['company', 'employer'];
  const role = fieldFromMessage(fieldText, ['role', 'position', 'title'], EXPERIENCE_FIELD_NAMES, experienceToKeys, FIELD_NAMES);
  const company = fieldFromMessage(fieldText, ['company', 'employer', 'at'], EXPERIENCE_FIELD_NAMES, experienceToKeys, FIELD_NAMES);
  const duration = fieldFromMessage(fieldText, ['duration', 'dates', 'period'], EXPERIENCE_FIELD_NAMES, experienceToKeys, FIELD_NAMES);
  const highlights = highlightText?.split(/\s*(?:;|\|)\s*/).map((s) => s.trim()).filter(Boolean);
  if (!role) return null;
  return { role, company, duration, highlights: highlights?.length ? highlights : undefined };
}

function cleanExperience(exp) {
  return Object.fromEntries(Object.entries(exp).filter(([, value]) => value !== null && value !== undefined));
}

function profileEvidenceMap(profile) {
  const skills = list(profile?.skills).map((s) => String(s));
  const lines = evidenceLines(profile, 30);
  return skills.map((skill) => {
    const needle = lower(skill);
    const evidence = lines.filter((line) => lower(line.text).includes(needle) || lower(line.source).includes(needle));
    return { skill, evidenceCount: evidence.length, evidence: evidence.slice(0, 3) };
  });
}

function normalizeIdentityCommand(message) {
  const keyPattern = FIELD_NAMES.map(escapeRx).join('|');
  return commandText(message).replace(new RegExp(`\\.[ \\t]+(?=(?:${keyPattern})(?:\\s+(?:to|is|are)\\s+|\\s*[:=]\\s*))`, 'gi'), '; ');
}

function mutateIdentity({ capability, ctx }) {
  const args = {};
  const message = normalizeIdentityCommand(ctx.message);
  const fullName = fieldFromMessage(message, ['full name', 'name'], IDENTITY_FIELD_NAMES, [], FIELD_NAMES);
  const headline = fieldFromMessage(message, ['headline', 'title'], IDENTITY_FIELD_NAMES, [], FIELD_NAMES);
  const email = fieldFromMessage(message, ['email'], IDENTITY_FIELD_NAMES, [], FIELD_NAMES)?.replace(/[.!?]+$/, '');
  const phone = fieldFromMessage(message, ['mobile', 'phone'], IDENTITY_FIELD_NAMES, [], FIELD_NAMES);
  const location = fieldFromMessage(message, ['location', 'city'], IDENTITY_FIELD_NAMES, [], FIELD_NAMES);
  const linkedInUrl = fieldFromMessage(message, ['linkedin url', 'linkedin'], IDENTITY_FIELD_NAMES, [], FIELD_NAMES);
  const portfolioUrl = fieldFromMessage(message, ['portfolio url', 'portfolio', 'website'], IDENTITY_FIELD_NAMES, [], FIELD_NAMES);
  Object.assign(args, Object.fromEntries(Object.entries({ fullName, headline, email, phone, location, linkedInUrl, portfolioUrl }).filter(([, v]) => v)));
  if (!Object.keys(args).length) {
    return capabilityText(capability, 'No explicit identity fields were detected. Use a form like “email is maya@example.com, phone is +1…, location is Bengaluru”.', { data: { action: 'needs-user-input' } });
  }
  return mutationThroughTool({ capability, ctx, tool: 'update_identity', args });
}

export const handlers = {
  'import-resume': ({ capability, ctx }) => {
    const raw = str(ctx.profile?.rawResumeText);
    const chars = raw.length;
    return capabilityText(capability,
      chars
        ? `Imported-resume evidence is present: ${chars} characters of source text are available for citation and extraction review. I did not re-import or overwrite the profile from chat.`
        : 'No uploaded resume text is available in this execution context. Upload a PDF, DOCX, TXT, or supported image through the resume importer; I will not invent extracted fields from the filename or prompt.',
      { data: { action: chars ? 'evidence-present' : 'upload-required', sourceChars: chars, profileFingerprint: fingerprint(ctx.profile) } });
  },

  'extract-photo': ({ capability, ctx }) => {
    const photo = str(ctx.profile?.photoUrl);
    const usable = /^data:image\/(png|jpeg|jpg|webp);base64,|^https?:\/\//i.test(photo);
    return capabilityText(capability,
      usable ? 'A usable profile photo is present and can be rendered by photo-enabled templates.' : 'No usable photo is attached. Upload a square or portrait image through the profile editor; broken or empty photo references should remain hidden rather than rendering a broken frame.',
      { data: { usable, action: usable ? 'photo-present' : 'photo-required' } });
  },

  'update-identity': mutateIdentity,

  'add-experience': ({ capability, ctx }) => {
    const exp = parseExperience(ctx.message, false);
    if (!exp) return capabilityText(capability, 'I need explicit user-supplied experience facts. Example: “role is Support Engineer, company is Acme, duration is 2022 to Present, highlights: resolved customer tickets”.', { data: { action: 'needs-user-input' } });
    return mutationThroughTool({ capability, ctx, tool: 'add_or_edit_experience', args: cleanExperience(exp) });
  },

  'edit-experience': ({ capability, ctx }) => {
    const exp = parseExperience(ctx.message);
    const parts = experienceParts(ctx.message);
    const explicitIdValue = fieldFromMessage(parts.fieldText, ['experience id', 'id'], EXPERIENCE_FIELD_NAMES, ['company', 'employer'], FIELD_NAMES);
    const existing = list(ctx.profile?.experience);
    const existingIdPattern = existing.map((item) => escapeRx(str(item.id))).filter(Boolean).join('|');
    const structuredIdValues = [...parts.fieldText.matchAll(/(?:^|[\s,(;.\r\n])(?:experience\s+id|id)(?:\s+(?:to|is)\s+|\s*[:=]\s*)([A-Za-z0-9_-]{1,80})/gi)].map((match) => match[1]);
    const referencedExistingIdValues = existingIdPattern
      ? [...commandText(ctx.message).matchAll(new RegExp(`(?:^|[\\s,(;.\\r\\n])(?:experience\\s+id|id)(?:\\s+(?:to|is)\\s+|\\s*[:=]\\s*)(${existingIdPattern})(?![A-Za-z0-9_-])`, 'gi'))].map((match) => match[1])
      : [];
    const idAssignmentValues = [...structuredIdValues, ...referencedExistingIdValues];
    if (new Set(idAssignmentValues.map((value) => value.toLowerCase())).size > 1) {
      return capabilityText(capability, 'The request contains multiple different experience ids. Use exactly one target id so I do not overwrite the wrong job.', { data: { action: 'needs-user-input', conflictingTargets: true } });
    }
    const ordinalSuffixRx = /\s*[,;|]?\s*(?:target\s+|for\s+|in\s+)?(?:first|1st)\s+(?:experience|job|role|entry)\s*[.!?]?\s*$/i;
    const explicitIdCandidate = explicitIdValue?.replace(ordinalSuffixRx, '').trim();
    const malformedExplicitId = Boolean(explicitIdValue && !/^[A-Za-z0-9_-]{1,80}[.!?]?$/.test(explicitIdCandidate));
    if (malformedExplicitId) {
      return capabilityText(capability, 'The experience id is ambiguous. Provide exactly one id token, such as “id to e2”.', { data: { action: 'needs-user-input', ambiguousExperienceId: true } });
    }
    const explicitId = explicitIdCandidate?.replace(/[.!?]$/, '') || null;
    if (explicitId && !existing.some((item) => str(item.id) === explicitId)) {
      return capabilityText(capability, `Experience id “${explicitId}” does not exist in this profile. I will not create or overwrite an entry from an ambiguous edit; use an existing id or omit it to edit the first experience.`, { data: { action: 'needs-user-input', unknownExperienceId: explicitId } });
    }
    const ordinalCommandMatch = /^(?:(?:please|could you)\s+)?(?:revise|edit|update|change)\s+(?:the\s+)?(?:first|1st)\s+(?:experience|job|role|entry)\b(\s+at\s+)?/i.exec(commandText(ctx.message));
    const structuredOrdinal = Boolean(ordinalCommandMatch);
    let structuredOrdinalId = null;
    let ambiguousEmployerTarget = false;
    if (structuredOrdinal) {
      if (ordinalCommandMatch[1]) {
        const afterAt = commandText(ctx.message).slice(ordinalCommandMatch[0].length);
        const companyMatches = existing
          .map((item) => ({ item, company: str(item.company) }))
          .filter(({ company }) => company && new RegExp(`^${escapeRx(company)}(?=$|[\\s,.;])`, 'i').test(afterAt))
          .sort((a, b) => b.company.length - a.company.length);
        const company = companyMatches[0]?.company;
        const matches = company ? existing.filter((item) => str(item.company).toLowerCase() === company.toLowerCase()) : [];
        if (matches.length === 1) structuredOrdinalId = str(matches[0].id);
        else ambiguousEmployerTarget = true;
      } else {
        structuredOrdinalId = existing[0]?.id;
      }
    }
    if (ambiguousEmployerTarget) {
      return capabilityText(capability, 'I could not uniquely resolve the employer-qualified experience target. Use the target experience id instead.', { data: { action: 'needs-user-input', ambiguousEmployerTarget: true } });
    }
    const embeddedOrdinalInId = Boolean(explicitIdValue && ordinalSuffixRx.test(explicitIdValue));
    const trailingOrdinal = /(?:^|[,;.\r\n]\s*)(?:target\s+|for\s+|in\s+)?(?:first|1st)\s+(?:experience|job|role|entry)\s*[.!?]?\s*$/i.test(commandText(ctx.message));
    const ordinalId = structuredOrdinalId ?? ((embeddedOrdinalInId || trailingOrdinal) ? existing[0]?.id : null);
    if (explicitId && ordinalId && explicitId !== ordinalId) {
      return capabilityText(capability, 'The request contains conflicting experience targets. Use either the target id or the ordinal target, not both.', { data: { action: 'needs-user-input', conflictingTargets: true } });
    }
    if (!explicitId && !ordinalId && existing.length > 1) {
      return capabilityText(capability, 'Multiple experience entries exist, so I need a valid target experience id before editing. I will not guess which job to overwrite.', { data: { action: 'needs-user-input' } });
    }
    const id = explicitId ?? ordinalId ?? existing[0]?.id;
    if (!exp || !id) return capabilityText(capability, 'I need the target experience id (or at least one existing experience) plus explicit replacement facts. I will not infer edits from context alone.', { data: { action: 'needs-user-input' } });
    if (existing.filter((item) => str(item.id) === str(id)).length > 1) {
      return capabilityText(capability, 'The target experience id is duplicated in the profile, so I cannot safely choose a job to edit. Give the duplicate entries unique ids first.', { data: { action: 'needs-user-input', duplicateExperienceId: true } });
    }
    if ((explicitId || trailingOrdinal) && Array.isArray(exp.highlights)) {
      const trailingIdRx = explicitId ? new RegExp(`\\s*(?:[,;|]\\s*)?(?<![A-Za-z0-9_])(?:experience\\s+id|id)(?:\\s+(?:to|is)\\s+|\\s*[:=]\\s*)${escapeRx(explicitId)}[.!?]?\\s*$`, 'i') : null;
      const trailingOrdinalRx = /(?:^|\s*[,;|]\s*|(?<=[.!?])\s*)(?:target\s+|for\s+|in\s+)?(?:first|1st)\s+(?:experience|job|role|entry)\s*[.!?]?\s*$/i;
      exp.highlights = exp.highlights
        .map((highlight) => {
          let text = String(highlight);
          if (trailingIdRx) text = text.replace(trailingIdRx, '');
          if (trailingOrdinal) text = text.replace(trailingOrdinalRx, '');
          return text.trim();
        })
        .filter(Boolean);
      if (!exp.highlights.length) delete exp.highlights;
    }
    return mutationThroughTool({ capability, ctx, tool: 'add_or_edit_experience', args: cleanExperience({ ...exp, id }) });
  },

  'add-skill-with-evidence': ({ capability, ctx }) => {
    const skill = parseSkill(ctx.message);
    if (!skill) return capabilityText(capability, 'Tell me the exact skill you explicitly claim, for example “skill is Kubernetes”. I only add user-supplied skills.', { data: { action: 'needs-user-input' } });
    return mutationThroughTool({ capability, ctx, tool: 'add_skill_with_evidence', args: { skill, evidence: `User explicitly stated in copilot: ${str(ctx.message).slice(0, 220)}` } });
  },

  'update-education': ({ capability, ctx }) => {
    const education = parseEducationText(ctx.message);
    if (!education) return capabilityText(capability, 'Provide the exact education text to save, for example “education is BSc Computer Science, State University, 2020”.', { data: { action: 'needs-user-input' } });
    return mutationThroughTool({ capability, ctx, tool: 'update_education', args: { education } });
  },

  'verify-employer': ({ capability, ctx }) => {
    const registry = loadEmployerRegistry();
    const companies = [...new Set(list(ctx.profile?.experience).map((e) => str(e.company)).filter(Boolean))];
    const rows = companies.map((company) => {
      const matches = registry.entries.filter((e) => lower(e.name) === lower(company) || lower(e.name).includes(lower(company)) || lower(company).includes(lower(e.name)));
      return { company, status: matches.length ? 'registry-match' : 'not-in-open-registry', matches: matches.slice(0, 3) };
    });
    const verified = rows.filter((r) => r.status === 'registry-match').length;
    return capabilityText(capability,
      rows.length ? `Employer verification checked ${rows.length} profile employer(s) against the open registry: ${verified} matched, ${rows.length - verified} need manual verification. A registry miss is not proof the employer is fake.` : 'No employers are present in the profile to verify.',
      { data: { rows, registrySize: registry.entries.length, skippedRegistryFiles: registry.skipped.length, deterministic: true } });
  },

  'evidence-citation-map': ({ capability, ctx }) => {
    const rows = profileEvidenceMap(ctx.profile);
    const cited = rows.filter((r) => r.evidenceCount > 0).length;
    return capabilityText(capability,
      `Evidence citation map: ${cited}/${rows.length} skills have direct textual evidence in experience bullets. Skills without citations are not deleted automatically; verify or add evidence first.`,
      { data: { rows, cited, total: rows.length, deterministic: true } });
  },

  'profile-completion-coach': ({ capability, ctx }) => {
    const completion = profileCompletion(ctx.profile);
    const next = completion.missing.slice(0, 3).map((m) => m.advice).join(' ');
    return capabilityText(capability,
      `Profile completion is ${completion.score}%. ${next || 'Core profile evidence is complete; keep details accurate and current.'}`,
      { data: { ...completion, deterministic: true } });
  },
};
