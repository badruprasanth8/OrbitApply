// moved verbatim from server/index.mjs — file-size decomposition (#160).
// pure move, zero behavior change.

export function registerCapabilityRoutes(app) {
// ---- declarative AI capability registry: 100+ dynamic Trust-Shield-validated features ----
app.get('/api/capabilities', async (req, res) => {
  try {
    const { loadCapabilityRegistry, capabilitySummary } = await import('../mcp/capabilityRegistry.mjs');
    const registry = loadCapabilityRegistry();
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const lane = String(req.query.lane ?? '').trim();
    let capabilities = registry.capabilities;
    if (lane) capabilities = capabilities.filter((c) => c.lane === lane);
    if (q) capabilities = capabilities.filter((c) => c.searchableText.includes(q));
    res.json({
      ok: true,
      summary: capabilitySummary(),
      capabilities: capabilities.map(({ searchableText, file, ...c }) => ({ ...c, file: file.replace(process.cwd() + '/', '') })),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});

app.post('/api/capabilities', async (req, res) => {
  try {
    const { writeCapability } = await import('../mcp/capabilityRegistry.mjs');
    const id = writeCapability(req.body?.id, req.body ?? {});
    res.json({ ok: true, id, overlay: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: String(err?.message ?? err) });
  }
});

app.post('/api/capabilities/route', async (req, res) => {
  try {
    const { routeCapability } = await import('../mcp/capabilityRegistry.mjs');
    const route = routeCapability(String(req.body?.message ?? ''), { lane: req.body?.lane ?? null });
    res.json({ ok: true, route: route ? { ...route, capability: route.capability } : null });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});

app.get('/api/capabilities/conformance', async (req, res) => {
  try {
    const { evaluateCapabilityConformance } = await import('../mcp/capabilityConformance.mjs');
    const report = evaluateCapabilityConformance();
    res.status(report.ok ? 200 : 422).json({ ok: report.ok, report });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});

app.post('/api/capabilities/:id/execute', async (req, res) => {
  let CapabilityExecutionErrorRef = null;
  try {
    const executor = await import('../mcp/capabilityExecutor.mjs');
    const { executeCapability } = executor;
    CapabilityExecutionErrorRef = executor.CapabilityExecutionError;
    const result = await executeCapability({
      id: req.params.id,
      message: String(req.body?.message ?? ''),
      profile: req.body?.profile ?? {},
      sessionId: String(req.body?.sessionId ?? ''),
      profileId: String(req.body?.profileId ?? ''),
      expectedRevision: typeof req.body?.expectedRevision === 'number' ? req.body.expectedRevision : undefined,
      approved: req.body?.approved === true,
    });
    res.json({ ok: true, result });
  } catch (err) {
    if (CapabilityExecutionErrorRef && err instanceof CapabilityExecutionErrorRef) {
      const status = err.code === 'trust-shield' ? 200 : err.code === 'evidence-missing' ? 422 : 400;
      return res.status(status).json({ ok: err.code === 'trust-shield', code: err.code, error: err.message, details: err.details, shield: err.shield ?? null });
    }
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});
}
