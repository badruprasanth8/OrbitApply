/**
 * ATS round-trip checks (#214) — deterministic verification that a resume's
 * structure survives its own text layer. No model, no guessing: verbatim
 * survival is exactly what an ATS parser needs.
 */

/** strip date ranges before phone detection — '2020 - 2024' is not a phone
 * number, and treating it as one tells the user recruiters can reach them
 * when they cannot. */
const DATE_RANGE_RE = /\b(?:\d{1,2}\/)?(?:19|20)\d{2}\s*[-–—]\s*(?:(?:\d{1,2}\/)?(?:19|20)\d{2}|present|current)\b/gi;

export function runAtsChecks(profile, text) {
  // wrapping is layout, not content: the pdf text layer breaks lines wherever
  // the renderer wrapped them, and a real parser reassembles phrases across
  // those breaks. whitespace-normalized comparison is the correct semantic —
  // comparing raw would report intact wrapped phrases as lost.
  const normalized = text.replace(/\s+/g, ' ').toLowerCase();
  const lower = text.toLowerCase();
  const checks = [];
  const includes = (needle) => {
    const n = needle.replace(/\s+/g, ' ').toLowerCase();
    return normalized.includes(n);
  };

  // 1. every non-excluded role survives VERBATIM — role + company must both
  // appear, and the entry's date anchors must survive. counting spine
  // segments instead would let a dated project masquerade as a job.
  const entries = (Array.isArray(profile.experience) ? profile.experience : []).filter((e) => !e?.excluded);
  if (entries.length === 0) {
    checks.push({ id: 'roles-parse', pass: true, detail: 'no experience entries to verify' });
  } else {
    const missing = entries.filter((e) => {
      const role = String(e?.role ?? '').trim().toLowerCase();
      const company = String(e?.company ?? '').trim().toLowerCase();
      if (role && !includes(role)) return true;
      if (company && !includes(company)) return true;
      // date anchor: an entry with no duration cannot pass a check that
      // claims anchors survived — dates are load-bearing parse fields and
      // their absence is exactly what the user must be told about.
      const durationRaw = String(e?.duration ?? '').trim();
      if (!durationRaw) return true;
      const years = durationRaw.match(/(?:19|20)\d{2}/g) ?? [];
      if (years.length > 0 && !years.some((y) => text.includes(y))) return true;
      return false;
    });
    const undated = entries.filter((e) => !String(e?.duration ?? '').trim());
    const undatedNote = undated.length > 0 ? ` (${undated.length} entr${undated.length === 1 ? 'y has' : 'ies have'} no dates at all — ats recency parsing depends on them)` : '';
    checks.push({
      id: 'roles-parse',
      pass: missing.length === 0,
      detail: missing.length === 0
        ? `${entries.length}/${entries.length} roles survive verbatim with date anchors${undatedNote}`
        : `${entries.length - missing.length}/${entries.length} roles survive — lost or undated: ${missing.slice(0, 2).map((e) => String(e?.role ?? '?')).join(', ')}`,
    });
  }

  // 2. contact channel — email is unambiguous; phone is tested on text with
  // date ranges stripped so employment dates can't impersonate one.
  // pdfjs inserts phantom spaces around @ and . in chromium-generated pdfs
  // ('test @ example . com') — measured artifact, verified dec-30: pypdf
  // extracts the same bytes perfectly clean ('test@example.com'), which is
  // what pdfminer-class ats parsers see. the de-spaced variant compensates
  // for exactly that artifact — a genuinely letter-spaced export would fail
  // in every extractor and still fails here.
  const undated = text.replace(DATE_RANGE_RE, ' ');
  const deSpaced = undated.replace(/(\S)\s+([@.])\s+(\S)/g, '$1$2$3');
  const hasEmail = /[\w.+-]+@[\w-]+\.[\w.]+/.test(undated) || /[\w.+-]+@[\w-]+\.[\w.]+/.test(deSpaced);
  const hasPhone = /\+?[\d][\d\s().-]{7,}\d/.test(undated) && /\d{7,}/.test(undated.replace(/[\s().+-]/g, ''));
  checks.push({
    id: 'contact-parse',
    pass: hasEmail || hasPhone,
    detail: hasEmail || hasPhone ? 'contact channel survives the text layer' : 'no email or phone survives — recruiters could not reach you even if they wanted to',
  });

  // 3. skills survive verbatim
  const skills = (Array.isArray(profile.skills) ? profile.skills : []).map((s) => String(typeof s === 'string' ? s : s?.name ?? '').toLowerCase()).filter((s) => s.length > 1);
  const missingSkills = skills.filter((s) => !includes(s));
  checks.push({
    id: 'skills-parse',
    pass: skills.length === 0 || missingSkills.length === 0,
    detail: skills.length === 0
      ? 'no skills to verify'
      : missingSkills.length === 0
        ? `all ${skills.length} skills survive verbatim`
        : `${skills.length - missingSkills.length}/${skills.length} skills survive — missing: ${missingSkills.slice(0, 4).join(', ')}`,
  });

  // 4. text density — a degenerate export reads as blank
  checks.push({
    id: 'text-density',
    pass: text.length > 300,
    detail: text.length > 300 ? `${text.length} chars of parseable text` : 'almost no parseable text — the document would read as blank to an ATS',
  });

  const passCount = checks.filter((c) => c.pass).length;
  return {
    pass: passCount === checks.length,
    checks,
    summary: passCount === checks.length
      ? 'round-trip verified — the exported resume parses cleanly'
      : `${checks.length - passCount}/${checks.length} checks failed — fix these before submitting; an unparseable resume is a silent rejection`,
  };
}
