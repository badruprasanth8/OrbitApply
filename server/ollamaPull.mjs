/** One-shot compose bootstrap: pull the configured local model through the
 * same Ollama endpoint the backend will use. Kept dependency-free so the
 * backend image itself can run it before the API container starts. */
import { loadPlatformConfig } from './config/platformConfig.mjs';

const { config } = loadPlatformConfig();
const model = process.env.ORBITAPPLY_LLM_MODEL || config.llm?.local_model_server?.model || '';
const baseUrl = (process.env.ORBITAPPLY_MODEL_SERVER_URL || config.llm?.local_model_server?.base_url || '').replace(/\/$/, '');
if (!model) {
  console.error('[model-init] no local_model_server model configured');
  process.exit(1);
}
if (!baseUrl) {
  console.error('[model-init] no model server URL configured');
  process.exit(1);
}

console.log(`[model-init] pulling ${model} from ${baseUrl}`);
const response = await fetch(`${baseUrl}/api/pull`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ name: model, stream: false }),
});
const text = await response.text();
if (!response.ok) {
  console.error(`[model-init] pull failed: HTTP ${response.status} ${text.slice(0, 240)}`);
  process.exit(1);
}
console.log(`[model-init] ${model} ready: ${text.trim().slice(-160)}`);
