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
// ATS-parse safety pre-check (#214): an application whose resume fails to
// parse is a silent rejection — the worst kind. this endpoint checks the
// markup text layer (pre-download proxy); the pdf route itself verifies the
// REAL pdf bytes and reports through response headers — that is the
// authoritative check.
app.post('/api/export/ats-self-check', express.json({ limit: '2mb' }), async (req, res) => {
  try {
    const { compileSheetHtml, resolveServerCustomization } = await import('../services/parametricExporter.mjs');
    const { runAtsChecks } = await import('../services/atsRoundTrip.mjs');
    const profile = req.body?.profile;
    if (!profile || typeof profile !== 'object') return res.status(400).json({ ok: false, error: 'profile object required' });
    const html = compileSheetHtml(profile, resolveServerCustomization(req.body));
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
    const result = runAtsChecks(profile, text);
    res.json({ ok: true, ...result, proxyDisclosure: 'markup text layer — the authoritative check runs on the real pdf bytes during export and arrives in the X-Resume-Ats-Check header' });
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
    // the authoritative ATS round-trip (#214): extract the text layer back
    // out of the REAL pdf bytes — not the source markup — and verify the
    // structure survives. what an ats will parse is this text layer.
    try {
      const { extractTextFromFile } = await import('../services/resumeFileExtractor.mjs');
      const { runAtsChecks } = await import('../services/atsRoundTrip.mjs');
      const extraction = await extractTextFromFile({ fileName: 'resume.pdf', bytes: Buffer.from(result.pdf) });
      const roundTripText = String(extraction?.text ?? extraction?.raw ?? '');
      if (roundTripText.length > 0) {
        const ats = runAtsChecks(profile, roundTripText);
        // compact json, header-safe (latin-1, single line, capped)
        const compact = JSON.stringify({ pass: ats.pass, failed: ats.checks.filter((c) => !c.pass).map((c) => c.id), details: ats.checks.filter((c) => !c.pass).map((c) => c.detail.slice(0, 120)) }).replace(/[^\x20-\x7E]/g, '-');
        res.setHeader('X-Resume-Ats-Check', compact.slice(0, 800));
      } else {
        // silence is never honest here: a pdf with no extractable text layer
        // is exactly the silent-rejection case this check exists to catch.
        res.setHeader('X-Resume-Ats-Check', JSON.stringify({ pass: false, failed: ['text-layer'], details: ['no extractable text layer in the produced pdf — an ats would read this as blank'] }));
      }
    } catch { /* the pre-flight is advisory — export must never fail because of it */ }
    res.setHeader('Access-Control-Expose-Headers', 'X-Resume-Page-Count, X-Resume-Rendered-Pages, X-Resume-Page-Parity, X-Resume-Ats-Check');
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
