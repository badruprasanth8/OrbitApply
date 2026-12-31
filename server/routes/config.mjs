// moved verbatim from server/index.mjs — file-size decomposition (#160).
// pure move, zero behavior change.

import express from 'express';
import { loadPlatformConfig, updatePlatformConfig, activeLlmProvider } from '../config/platformConfig.mjs';
import { describeProviders } from '../ai/llmClient.mjs';

export function registerConfigRoutes(app) {
// ---- resume-scan v2: platform config + 4-service topology ----
app.get('/api/config/platform', (req, res) => {
  const loaded = loadPlatformConfig();
  const { config } = loaded;
  const redacted = JSON.parse(JSON.stringify(config));
  for (const key of Object.keys(redacted.llm ?? {})) {
    if (redacted.llm[key] && typeof redacted.llm[key] === 'object') {
      // every credential material the providers carry — bedrock added
      // secret_key/session_token alongside api_key, and the masking has to
      // cover all of them regardless of which provider is active
      for (const field of ['api_key', 'secret_key', 'session_token']) {
        const v = redacted.llm[key][field];
        if (v) redacted.llm[key][field] = v.startsWith('${') ? v : '***configured***';
      }
    }
  }
  res.json({ ok: true, config: redacted, missingEnv: loaded.missingEnv, source: loaded.source, providers: describeProviders(), hosted: process.env.RESUMESCAN_HOSTED === 'true' });
});

app.put('/api/config/platform', express.json(), (req, res) => {
  try {
    const patch = req.body?.patch;
    if (!patch || typeof patch !== 'object') return res.status(400).json({ ok: false, error: 'patch object required' });
    const clean = JSON.parse(JSON.stringify(patch));
    for (const key of Object.keys(clean.llm ?? {})) {
      if (clean.llm[key] && typeof clean.llm[key] === 'object') {
        for (const field of ['api_key', 'secret_key', 'session_token']) {
          if (clean.llm[key][field] === '***configured***') delete clean.llm[key][field];
        }
      }
    }
    const loaded = updatePlatformConfig(clean);
    res.json({ ok: true, source: loaded.source, missingEnv: loaded.missingEnv });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});

// ---- AI provider connection test — honest reachability + auth probe (never lies) ----
app.post('/api/config/platform/test-provider', async (req, res) => {
  try {
    const providerId = String(req.body?.providerId ?? '');
    if (!providerId) return res.status(400).json({ ok: false, error: 'providerId required' });
    if (providerId === 'byo_hbs_paste') {
      return res.json({ ok: true, reachable: true, detail: 'Copy-paste mode needs no connection — nothing to test.' });
    }
    const { config } = loadPlatformConfig();
    const pc = config.llm[providerId] ?? {};
    const activeProvider = activeLlmProvider();
    const baseUrl = String((providerId === activeProvider.id ? activeProvider.baseUrl : pc.base_url) ?? '').replace(/\/$/, '');
    if (!baseUrl) return res.json({ ok: true, reachable: false, detail: 'No Base URL configured yet — enter one first.' });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const started = Date.now();
    try {
      // Honest probe: hit the models endpoint if it exists, else a bare GET on the base.
      // A 401/403 means reachable-but-unauthorized (bad key); 404 still proves reachability.
      const probeUrl = providerId === 'azure_openai' ? baseUrl : `${baseUrl}/v1/models`;
      const headers = {};
      if (pc.api_key) {
        if (providerId === 'azure_openai') headers['api-key'] = pc.api_key;
        else if (providerId === 'anthropic') { headers['x-api-key'] = pc.api_key; headers['anthropic-version'] = '2023-06-01'; }
        else headers['authorization'] = `Bearer ${pc.api_key}`;
      }
      const r = await fetch(probeUrl, { headers, signal: controller.signal });
      const latencyMs = Date.now() - started;
      if (r.status === 401 || r.status === 403) {
        return res.json({ ok: true, reachable: true, authenticated: false, latencyMs, detail: `Server reached in ${latencyMs}ms but rejected the API key (HTTP ${r.status}) — check the key.` });
      }
      return res.json({ ok: true, reachable: true, authenticated: true, latencyMs, detail: `Connected in ${latencyMs}ms (HTTP ${r.status}).` });
    } catch (err) {
      const msg = err?.name === 'AbortError' ? 'timed out after 8s' : (err?.cause?.code ?? err?.message ?? 'connection failed');
      return res.json({ ok: true, reachable: false, detail: `Could not reach ${baseUrl} — ${msg}. Is the server running?` });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});
}
