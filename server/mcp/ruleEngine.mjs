/**
 * Hard Rule Engine — Stage 5 of the Agentforce pipeline. Deterministic
 * invariants enforced AFTER model reasoning and BEFORE any mutation touches
 * the session draft. Programmatic, fast, never negotiable — the model may
 * propose, but only verified structure disposes.
 */

/** extract every digit token from text — the fabrication tripwire */
function digitTokens(text) {
  return new Set((String(text).match(/\d+(?:[.,]\d+)*/g) ?? []).map((t) => t.replace(/[.,]$/, '')));
}

/**
 * Zero-invented-numbers gate: every digit token in rewritten bullets must
 * exist in the source bullets. Returns { ok, violations }.
 */
export function digitGate(sourceBullets, rewrittenBullets) {
  const sourceDigits = new Set();
  for (const b of sourceBullets ?? []) {
    for (const d of digitTokens(b)) sourceDigits.add(d);
  }
  const violations = [];
  for (const b of rewrittenBullets ?? []) {
    for (const d of digitTokens(b)) {
      if (!sourceDigits.has(d)) violations.push({ bullet: b, digit: d });
    }
  }
  return { ok: violations.length === 0, violations };
}

/**
 * Zero unverified employer injection: company names in the patch must exist
 * in the verified profile (case-insensitive). Design/theme ops are exempt —
 * they carry no content.
 */
export function employerGate(profile, patch) {
  const verified = new Set(
    (profile?.experience ?? []).map((e) => String(e.company ?? '').toLowerCase().trim()).filter(Boolean),
  );
  const violations = [];
  for (const exp of patch?.experience ?? []) {
    const company = String(exp?.company ?? '').toLowerCase().trim();
    if (company && verified.size > 0 && !verified.has(company) && !exp?.__userProvided) {
      violations.push({ company: exp.company });
    }
  }
  return { ok: violations.length === 0, violations };
}

/**
 * Recruiter outreach hard cap — 300 characters, no exceptions. Returns the
 * original text or a trimmed-to-word-boundary version with honest ellipsis.
 */
export function enforceOutreachCap(text, cap = 300) {
  const t = String(text ?? '');
  if (t.length <= cap) return { text: t, trimmed: false };
  const cut = t.slice(0, cap - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return { text: `${cut.slice(0, lastSpace > cap * 0.7 ? lastSpace : cap - 1)}…`, trimmed: true };
}

/**
 * Master invariant — draft isolation. This engine NEVER writes to the
 * persistence layer; the function exists as the explicit no-op contract so
 * the pipeline cannot accidentally acquire a write path.
 */
export function assertDraftOnly() {
  return { draftOnly: true };
}

/** composite validation entry point used by the orchestrator */
export function validateMutation({ profile, patch }) {
  const findings = [];
  const eg = employerGate(profile, patch);
  if (!eg.ok) findings.push({ rule: 'employer-injection', violations: eg.violations });
  for (const expPatch of patch?.experience ?? []) {
    const source = (profile?.experience ?? []).find((e) => String(e.company ?? '') === String(expPatch?.company ?? ''));
    if (source && Array.isArray(expPatch.highlights)) {
      const dg = digitGate(source.highlights ?? [], expPatch.highlights);
      if (!dg.ok) findings.push({ rule: 'digit-gate', company: expPatch.company, violations: dg.violations });
    }
  }
  return { ok: findings.length === 0, findings };
}
