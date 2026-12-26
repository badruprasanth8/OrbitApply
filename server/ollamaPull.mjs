/** One-shot compose bootstrap: pull the configured local model through the
 * same Ollama endpoint the backend will use. Kept dependency-free so the
 * backend image itself can run it before the API container starts. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlatformConfig } from './config/platformConfig.mjs';

/** Resolve the exact endpoint and credentials the local inference provider uses. */
export function resolveOllamaPullRequest(env = process.env, providerConfig = {}) {
  const model = env.ORBITAPPLY_LLM_MODEL || providerConfig.model || '';
  const baseUrl = (env.ORBITAPPLY_LLM_BASE_URL || env.ORBITAPPLY_MODEL_SERVER_URL || providerConfig.base_url || '').replace(/\/$/, '');
  const apiKey = providerConfig.api_key || '';
  return {
    model,
    baseUrl,
    url: baseUrl ? `${baseUrl}/api/pull` : '',
    headers: {
      'content-type': 'application/json',
      ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
    },
  };
}

/** True when the endpoint is OpenAI-compatible inference-only, not Ollama-managed. */
export function isInferenceOnlyPullStatus(status) {
  return [404, 405, 501].includes(status);
}

export async function pullConfiguredOllamaModel() {
  const { config } = loadPlatformConfig();
  const request = resolveOllamaPullRequest(process.env, config.llm?.local_model_server ?? {});
  const { model, baseUrl } = request;
  if (!model) {
    console.error('[model-init] no local_model_server model configured');
    process.exit(1);
  }
  if (!baseUrl) {
    console.error('[model-init] no model server URL configured');
    process.exit(1);
  }

  console.log(`[model-init] pulling ${model} from ${baseUrl}`);
  const response = await fetch(request.url, {
    method: 'POST',
    headers: request.headers,
    body: JSON.stringify({ name: model, stream: false }),
  });
  const text = await response.text();
  if (!response.ok) {
    if (isInferenceOnlyPullStatus(response.status)) {
      console.log(`[model-init] ${baseUrl} does not expose Ollama model management; inference-only endpoint, skipping pull`);
      return;
    }
    console.error(`[model-init] pull failed: HTTP ${response.status} ${text.slice(0, 240)}`);
    process.exit(1);
  }
  console.log(`[model-init] ${model} ready: ${text.trim().slice(-160)}`);
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  pullConfiguredOllamaModel().catch((err) => {
    console.error(`[model-init] pull failed: ${err?.message ?? err}`);
    process.exit(1);
  });
}
