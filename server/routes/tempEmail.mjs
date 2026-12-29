// moved verbatim from server/index.mjs — file-size decomposition (#160).
// pure move, zero behavior change.

import { createTempEmail, listTempEmailMessages, listTempInboxes } from '../email/tempEmail.mjs';

export function registerTempEmailRoutes(app) {
app.post('/api/temp-email/create', async (req, res) => {
  try {
    const inbox = await createTempEmail({ sandbox: req.body?.sandbox === true });
    res.json({ ok: true, ...inbox });
  } catch (err) {
    res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'temp email provider unreachable' });
  }
});

app.get('/api/temp-email', (req, res) => {
  res.json({ ok: true, inboxes: listTempInboxes() });
});

app.get('/api/temp-email/:id/messages', async (req, res) => {
  try {
    const scope = {
      senderDomain: req.query.senderDomain,
      portalKeyword: req.query.portalKeyword,
      companyKeyword: req.query.companyKeyword,
      notBefore: req.query.notBefore,
    };
    Object.keys(scope).forEach((key) => scope[key] == null && delete scope[key]);
    const result = await listTempEmailMessages(req.params.id, scope);
    if (result.error) return res.status(404).json({ ok: false, error: result.error });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'temp email provider unreachable' });
  }
});
}
