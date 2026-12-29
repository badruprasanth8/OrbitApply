// extraction fact-guard — moved verbatim from server/index.mjs as part of
// the file-size decomposition (#160). pure move, zero behavior change.
// every model-authored scalar/list item must be token-grounded in the input
// text; ungrounded inventions are dropped before they reach the workspace.

export function normalizedFactText(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function factTokens(value) {
  const normalized = normalizedFactText(value);
  return normalized ? normalized.split(/\s+/).filter((token) => token.length >= 2) : [];
}

export function factAppearsInSource(value, sourceText) {
  if (!String(value ?? '').trim()) return true;
  const tokens = factTokens(value);
  if (tokens.length === 0) return true;
  const sourceTokens = new Set(factTokens(sourceText));
  return tokens.every((token) => sourceTokens.has(token));
}

// Small local models sometimes emit plausible-but-invented contact links. The
// API contract says extraction may only structure supplied facts, so every
// model-authored scalar/list item must be token-grounded in the input text.
export function guardExtractedProfileFacts(profile, sourceText) {
  const dropped = [];
  const scalar = (key) => {
    const value = String(profile[key] ?? '');
    if (value && !factAppearsInSource(value, sourceText)) {
      dropped.push(key);
      return '';
    }
    return value;
  };
  const grounded = {
    ...profile,
    fullName: scalar('fullName'),
    headline: scalar('headline'),
    summary: scalar('summary'),
    email: scalar('email'),
    phone: scalar('phone'),
    location: scalar('location'),
    linkedInUrl: scalar('linkedInUrl'),
    education: scalar('education'),
    skills: (profile.skills ?? []).filter((skill) => {
      const keep = factAppearsInSource(skill, sourceText);
      if (!keep) dropped.push(`skills:${skill}`);
      return keep;
    }),
    experience: (profile.experience ?? []).map((entry, index) => ({
      role: factAppearsInSource(entry.role, sourceText) ? entry.role : (dropped.push(`experience.${index}.role`), ''),
      company: factAppearsInSource(entry.company, sourceText) ? entry.company : (dropped.push(`experience.${index}.company`), ''),
      duration: factAppearsInSource(entry.duration, sourceText) ? entry.duration : (dropped.push(`experience.${index}.duration`), ''),
      highlights: (entry.highlights ?? []).filter((highlight) => {
        const keep = factAppearsInSource(highlight, sourceText);
        if (!keep) dropped.push(`experience.${index}.highlights`);
        return keep;
      }),
    })),
  };
  return { profile: grounded, dropped };
}

