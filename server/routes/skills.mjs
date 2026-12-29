// moved verbatim from server/index.mjs — file-size decomposition (#160).
// pure move, zero behavior change.

export function registerSkillsRoutes(app) {
// ---- SKILL.md registry (@skills) ----
app.get('/api/skills', async (req, res) => {
  try {
    const { listSkills } = await import('../mcp/skillsRegistry.mjs');
    res.json({ ok: true, skills: listSkills().map(({ instructions, ...s }) => ({ ...s, instructionsPreview: instructions.slice(0, 200) })) });
  } catch (err) { res.status(500).json({ ok: false, error: String(err?.message ?? err) }); }
});

app.post('/api/skills', async (req, res) => {
  try {
    const { createSkill } = await import('../mcp/skillsRegistry.mjs');
    const skill = createSkill({ name: req.body?.name, description: req.body?.description, instructions: req.body?.instructions });
    res.json({ ok: true, skill });
  } catch (err) { res.status(400).json({ ok: false, error: String(err?.message ?? err) }); }
});

app.post('/api/skills/import', async (req, res) => {
  try {
    const { importSkillMd } = await import('../mcp/skillsRegistry.mjs');
    const skill = importSkillMd(String(req.body?.content ?? ''));
    res.json({ ok: true, skill });
  } catch (err) { res.status(400).json({ ok: false, error: String(err?.message ?? err) }); }
});

app.put('/api/skills/:slug/toggle', async (req, res) => {
  try {
    const { setSkillEnabled } = await import('../mcp/skillsRegistry.mjs');
    const skill = setSkillEnabled(req.params.slug, Boolean(req.body?.enabled));
    res.json({ ok: true, skill });
  } catch (err) { res.status(404).json({ ok: false, error: String(err?.message ?? err) }); }
});
}
