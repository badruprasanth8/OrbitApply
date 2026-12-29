// ATS credential vault routes — moved verbatim from server/index.mjs as
// part of the file-size decomposition (#160). plaintext never leaves on a
// bare GET — decryption requires an explicit POST + confirmation token.

export function registerVaultRoutes(app) {
// ---- ATS credential vault (Gap-Closer 1) ----
// Plaintext never leaves on a bare GET — decryption requires an explicit
// POST + confirmation token, mirroring the purge-control pattern. Error
// bodies are static strings so filesystem paths never leak to callers.
app.get('/api/vault/credentials', async (req, res) => {
  try {
    const { listCredentials } = await import('../state/vault.mjs');
    res.json({ ok: true, credentials: await listCredentials({ reveal: false }) });
  } catch {
    res.status(500).json({ ok: false, error: 'vault list failed' });
  }
});

app.post('/api/vault/credentials/reveal', async (req, res) => {
  try {
    if (req.body?.confirm !== 'REVEAL') {
      return res.status(409).json({ ok: false, error: 'confirmation required — POST { confirm: "REVEAL" } to proceed', requiresConfirmation: true });
    }
    const { listCredentials } = await import('../state/vault.mjs');
    res.json({ ok: true, credentials: await listCredentials({ reveal: true }) });
  } catch {
    res.status(500).json({ ok: false, error: 'vault reveal failed' });
  }
});

app.post('/api/vault/credentials', async (req, res) => {
  try {
    const { portalHost, company, username, password } = req.body ?? {};
    if (!portalHost || !username || !password) {
      return res.status(400).json({ ok: false, error: 'portalHost, username and password are required' });
    }
    const { storeCredential } = await import('../state/vault.mjs');
    const rec = await storeCredential({ portalHost, company, username, password });
    res.json({ ok: true, credential: rec });
  } catch {
    res.status(500).json({ ok: false, error: 'vault store failed' });
  }
});

app.post('/api/vault/generate-password', async (req, res) => {
  const { generateAtsPassword } = await import('../state/vault.mjs');
  res.json({ ok: true, password: generateAtsPassword() });
});

app.post('/api/vault/rotate', async (req, res) => {
  try {
    const { portalHost, id } = req.body ?? {};
    if (!portalHost && !id) return res.status(400).json({ ok: false, error: 'portalHost or id required' });
    const { rotateCredential } = await import('../state/vault.mjs');
    const rec = await rotateCredential({ portalHost, id });
    if (!rec) return res.status(404).json({ ok: false, error: 'credential_not_found' });
    res.json({ ok: true, credential: rec });
  } catch {
    res.status(500).json({ ok: false, error: 'vault rotate failed' });
  }
});

app.delete('/api/vault/credentials/:id', async (req, res) => {
  try {
    const { deleteCredential } = await import('../state/vault.mjs');
    const result = await deleteCredential(req.params.id);
    if (!result.deleted) return res.status(404).json({ ok: false, error: 'credential_not_found' });
    res.json({ ok: true, deleted: true });
  } catch {
    res.status(500).json({ ok: false, error: 'vault delete failed' });
  }
});

}
