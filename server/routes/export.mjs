import express from 'express';
// moved verbatim from server/index.mjs — file-size decomposition (#160).
// pure move, zero behavior change.

export function registerExportRoutes(app) {
app.post('/api/export/preview-html', express.json({ limit: '2mb' }), async (req, res) => {
  try {
    // single source of truth: the SAME parametric inline-styled document
    // powers the live preview iframe, direct print, and the downloaded PDF.
    // the document is self-laying-out — an inline bootstrap measures blocks
    // off-screen and packs them into discrete .resumePage containers.
    const { compileSheetHtml, resolveServerCustomization } = await import('../services/parametricExporter.mjs');
    const profile = req.body?.profile;
    if (!profile || typeof profile !== 'object') return res.status(400).json({ ok: false, error: 'profile object required' });
    const profileError = validateExportProfile(profile);
    if (profileError) return res.status(400).json({ ok: false, error: profileError });
    const customization = resolveServerCustomization(req.body);
    const html = compileSheetHtml(profile, customization);
    res.json({ ok: true, html, customization });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});

// Nested-field validation for export payloads: the renderers map over
// profile.skills/experience/education — a valid object with wrong-typed
// fields sailed through the object check and 500'd deep in the renderer
// with "skills.map is not a function". Reject honestly at the boundary.
const validateExportProfile = (profile) => {
  for (const key of ['skills', 'experience', 'projects', 'certifications', 'languages']) {
    if (profile[key] != null && !Array.isArray(profile[key])) return `${key} must be an array`;
  }
  // education is free text in this product's shape, not an entry list
  if (profile.education != null && typeof profile.education !== 'string') return 'education must be a string';
  // exclusion fields: wrong-typed values would 500 deep in the renderers
  if (Array.isArray(profile.experience)) {
    for (const e of profile.experience) {
      if (!e || typeof e !== 'object') continue;
      if (e.excludedHighlights != null && (!Array.isArray(e.excludedHighlights) || e.excludedHighlights.some((x) => typeof x !== 'number'))) {
        return 'experience.excludedHighlights must be an array of numbers';
      }
    }
  }
  return null;
};

// ATS-parse safety pre-check (#214): an application whose resume fails to
// parse is a silent rejection — the worst kind. the honest verification is
// a round-trip: compile the exact export document, reduce it to its text
// layer, and check the structure survives. deterministic, no model.
app.post('/api/export/ats-self-check', express.json({ limit: '2mb' }), async (req, res) => {
  try {
    const { compileSheetHtml, resolveServerCustomization } = await import('../services/parametricExporter.mjs');
    const { segmentExperienceSpine } = await import('../extraction/spine.mjs');
    const profile = req.body?.profile;
    if (!profile || typeof profile !== 'object') return res.status(400).json({ ok: false, error: 'profile object required' });
    const html = compileSheetHtml(profile, resolveServerCustomization(req.body));
    // text-layer reduction: block tags become newlines, inline markup drops.
    // the exported pdf carries a real text layer laid out from this same
    // markup — the round-trip is a close proxy, and the check says so.
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<\/(div|p|h[1-6]|li|section|header|tr)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n\s*\n+/g, '\n')
      .trim();

    const checks = [];
    // 1. roles survive the round-trip — exclusion-aware count
    const expectedRoles = (Array.isArray(profile.experience) ? profile.experience : []).filter((e) => !e?.excluded).length;
    const segments = segmentExperienceSpine(text);
    checks.push({
      id: 'roles-parse',
      pass: expectedRoles === 0 || segments.length >= expectedRoles,
      detail: expectedRoles === 0
        ? 'no experience entries to verify'
        : segments.length >= expectedRoles
          ? `${segments.length}/${expectedRoles} roles parse with date anchors`
          : `only ${segments.length}/${expectedRoles} roles parse — a real ATS would lose the rest`,
    });
    // 2. contact channel present — silence is impossible without one
    const hasContact = /[\w.+-]+@[\w-]+\.[\w.]+/.test(text) || /\+?[\d][\d\s().-]{7,}/.test(text);
    checks.push({ id: 'contact-parse', pass: hasContact, detail: hasContact ? 'contact channel survives the text layer' : 'no email or phone survives — recruiters could not reach you even if they wanted to' });
    // 3. skills survive verbatim
    const skills = (Array.isArray(profile.skills) ? profile.skills : []).map((s) => String(s?.name ?? s ?? '').toLowerCase()).filter((s) => s.length > 1);
    const lower = text.toLowerCase();
    const missingSkills = skills.filter((s) => !lower.includes(s));
    checks.push({
      id: 'skills-parse',
      pass: skills.length === 0 || missingSkills.length / Math.max(1, skills.length) < 0.3,
      detail: skills.length === 0 ? 'no skills to verify' : missingSkills.length === 0 ? `all ${skills.length} skills survive verbatim` : `${skills.length - missingSkills.length}/${skills.length} skills survive — missing: ${missingSkills.slice(0, 4).join(', ')}`,
    });
    // 4. text-layer length sanity — a degenerate export is a silent rejection
    checks.push({ id: 'text-density', pass: text.length > 300, detail: text.length > 300 ? `${text.length} chars of parseable text` : 'almost no parseable text — the document would read as blank to an ATS' });

    const passCount = checks.filter((c) => c.pass).length;
    res.json({
      ok: true,
      pass: passCount === checks.length,
      checks,
      summary: passCount === checks.length
        ? 'round-trip verified — the exported resume parses cleanly'
        : `${checks.length - passCount}/${checks.length} checks failed — fix these before submitting; an unparseable resume is a silent rejection`,
      proxyDisclosure: 'verified against the text layer of the exact export markup — the same layout the pdf text layer is laid out from',
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});

app.post('/api/export/pdf', express.json({ limit: '2mb' }), async (req, res) => {
  try {
    const { exportParametricPdf, resolveServerCustomization } = await import('../services/parametricExporter.mjs');
    const { resumeFilename } = await import('../services/documentExporter.mjs');
    const profile = req.body?.profile;
    if (!profile || typeof profile !== 'object') return res.status(400).json({ ok: false, error: 'profile object required' });
    const profileError = validateExportProfile(profile);
    if (profileError) return res.status(400).json({ ok: false, error: profileError });
    const customization = resolveServerCustomization(req.body);
    const previewPageCount = Number.isFinite(req.body?.previewPageCount) ? req.body.previewPageCount : undefined;
    const result = await exportParametricPdf(profile, customization, { previewPageCount });
    const filename = resumeFilename(profile, 'pdf');
    try {
      const { logActivityEvent } = await import('../services/activityEvents.mjs');
      logActivityEvent('export_created', { detail: 'pdf export', throttleMs: 5 * 60 * 1000 });
    } catch { /* feed logging must never break exports */ }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    // the parity guarantee, machine-readable: the on-screen page count, the
    // packed document's page count, and the produced PDF's page count must
    // all agree — when they don't, the header says so honestly
    res.setHeader('X-Resume-Page-Count', String(result.pdfPages));
    res.setHeader('X-Resume-Rendered-Pages', String(result.renderedPages));
    res.setHeader('X-Resume-Page-Parity', result.parity ? 'true' : 'false');
    res.setHeader('Access-Control-Expose-Headers', 'X-Resume-Page-Count, X-Resume-Rendered-Pages, X-Resume-Page-Parity');
    res.send(Buffer.from(result.pdf));
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});

app.post('/api/export/docx', express.json({ limit: '2mb' }), async (req, res) => {
  try {
    const { exportDocxBuffer, resumeFilename } = await import('../services/documentExporter.mjs');
    const { resolveServerCustomization } = await import('../services/parametricExporter.mjs');
    const { legacyFromCustomization } = await import('../../shared/customizationBridge.mjs');
    const profile = req.body?.profile;
    if (!profile || typeof profile !== 'object') return res.status(400).json({ ok: false, error: 'profile object required' });
    const profileError = validateExportProfile(profile);
    if (profileError) return res.status(400).json({ ok: false, error: profileError });
    // the editable Word export is driven by the same customization JSON —
    // bridged back into the docx builder's design vocabulary so accent,
    // column layout, typography and section order stay in sync
    const customization = resolveServerCustomization(req.body);
    const syncedDesign = { ...(req.body?.design ?? profile.design ?? {}), ...legacyFromCustomization(customization) };
    const docx = await exportDocxBuffer(profile, syncedDesign);
    const filename = resumeFilename(profile, 'docx');
    try {
      const { logActivityEvent } = await import('../services/activityEvents.mjs');
      logActivityEvent('export_created', { detail: 'docx export', throttleMs: 5 * 60 * 1000 });
    } catch { /* feed logging must never break exports */ }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(docx));
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});
}
