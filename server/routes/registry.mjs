// mcp tool registry + subagent/role-pack routes — extracted verbatim from
// server/index.mjs as part of the file-size decomposition (#160). pure
// moves, zero behavior change; handlers carry their own dynamic imports.

export function registerRegistryRoutes(app) {
app.post('/api/mcp', async (req, res) => {
  try {
    const { executeTool, TOOL_DEFS, RevisionConflictError, UnknownToolError, ValidationError } = await import('../mcp/resumeTools.mjs');
    const rpc = req.body ?? {};
    const reply = (result) => res.json({ jsonrpc: '2.0', id: rpc.id ?? null, result });
    const fail = (code, message, data) => res.json({ jsonrpc: '2.0', id: rpc.id ?? null, error: { code, message, data } });
    if (rpc.method === 'initialize') {
      return reply({
        protocolVersion: '2024-11-05',
        serverInfo: { name: 'resume-scan-resume-tools', version: '1.0.0' },
        capabilities: { tools: {} },
      });
    }
    if (rpc.method === 'tools/list') {
      return reply({
        tools: TOOL_DEFS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
      });
    }
    if (rpc.method === 'tools/call') {
      const p = rpc.params ?? {};
      const session = p.session ?? {};
      try {
        const result = executeTool({
          sessionId: String(session.sessionId ?? p.sessionId ?? ''),
          profileId: String(session.profileId ?? p.profileId ?? ''),
          expectedRevision: typeof (session.expectedRevision ?? p.expectedRevision) === 'number' ? (session.expectedRevision ?? p.expectedRevision) : undefined,
          tool: String(p.name ?? ''),
          args: (p.arguments ?? {}) ,
        });
        return reply({ content: [{ type: 'text', text: result.summary }], data: result });
      } catch (err) {
        if (err instanceof RevisionConflictError) return fail(-32001, err.message, { expected: err.expected, actual: err.actual });
        if (err instanceof UnknownToolError) return fail(-32602, err.message);
        if (err instanceof ValidationError) return fail(-32602, err.message);
        throw err;
      }
    }
    return fail(-32601, `method not found: ${rpc.method}`);
  } catch (err) {
    res.status(500).json({ jsonrpc: '2.0', id: req.body?.id ?? null, error: { code: -32603, message: String(err?.message ?? err) } });
  }
});
app.get('/api/subagents', async (req, res) => {
  try {
    const { listSubagents } = await import('../mcp/declarativeRegistry.mjs');
    res.json({ ok: true, subagents: listSubagents() });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});
app.post('/api/subagents', async (req, res) => {
  try {
    const { writeSubagent } = await import('../mcp/declarativeRegistry.mjs');
    const { slug, name, title, description, allowedActions, enabled, guardrails } = req.body ?? {};
    if (!slug || !name) return res.status(400).json({ ok: false, error: 'slug and name required' });
    const written = writeSubagent(slug, { name, title, description, allowedActions, enabled, guardrails });
    res.json({ ok: true, slug: written });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});
app.get('/api/roles', async (req, res) => {
  try {
    const { listRoles, matchRolePack } = await import('../mcp/declarativeRegistry.mjs');
    const roles = listRoles();
    const match = req.query.profile === 'active' ? matchRolePack(req.body?.profile ?? {}) : null;
    res.json({ ok: true, roles, match });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});
app.post('/api/roles/match', async (req, res) => {
  try {
    const { matchRolePack } = await import('../mcp/declarativeRegistry.mjs');
    const match = matchRolePack(req.body?.profile ?? {});
    res.json({ ok: true, match: match ? { id: match.pack.id, title: match.pack.title, score: match.score, gapCoachingRules: match.pack.gapCoachingRules } : null });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});
}
