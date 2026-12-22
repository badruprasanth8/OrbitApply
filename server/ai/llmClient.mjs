/**
 * Unified LLM client — all providers behind one OpenAI-compatible
 * POST /v1/chat/completions interface.
 *
 * Providers (selected via orbitapply.config.toml [llm].active_provider):
 *  - local_model_server : gunicorn+FastAPI Qwen2.5 service on :8000
 *  - azure_openai       : Azure OpenAI deployment (api-key header)
 *  - openai             : OpenAI Bearer token
 *  - anthropic          : Messages API adapted to the OpenAI schema
 *  - byo_hbs_paste      : zero-cost copy-paste workflow — never calls the network,
 *                         callers fall back to deterministic extractors/paste-back
 */
import { activeLlmProvider } from '../config/platformConfig.mjs';

/** Resolve the chat-completions endpoint + headers for the active provider. */
export function resolveProviderRequest(provider = activeLlmProvider()) {
  switch (provider.id) {
    case 'openai':
      return {
        url: `${provider.baseUrl.replace(/\/$/, '')}/v1/chat/completions`,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${provider.apiKey}` },
        model: provider.model,
      };
    case 'azure_openai':
      return {
        url: `${provider.baseUrl.replace(/\/$/, '')}/openai/deployments/${provider.deployment}/chat/completions?api-version=${provider.apiVersion}`,
        headers: { 'content-type': 'application/json', 'api-key': provider.apiKey },
        model: undefined, // deployment already in path
      };
    case 'anthropic':
      return {
        url: `${provider.baseUrl.replace(/\/$/, '')}/v1/messages`,
        headers: {
          'content-type': 'application/json',
          'x-api-key': provider.apiKey,
          'anthropic-version': '2023-06-01',
        },
        model: provider.model,
      };
    case 'local_model_server':
      return {
        url: `${provider.baseUrl.replace(/\/$/, '')}/v1/chat/completions`,
        headers: { 'content-type': 'application/json' },
        model: provider.model,
      };
    case 'byo_hbs_paste':
    default:
      return null; // no network — paste-back workflow
  }
}

/** Adapt an OpenAI-shaped request to Anthropic Messages schema. */
function toAnthropicPayload(body, provider) {
  const system = (body.messages ?? []).filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const messages = (body.messages ?? []).filter((m) => m.role !== 'system');
  return {
    model: provider.model,
    max_tokens: body.max_tokens ?? provider.maxTokens ?? 2048,
    ...(system ? { system } : {}),
    messages,
  };
}

/** Adapt an Anthropic Messages response back to OpenAI shape. */
function fromAnthropicResponse(json) {
  const text = (json?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  return {
    id: json?.id ?? 'anthropic',
    object: 'chat.completion',
    choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: json?.stop_reason === 'end_turn' ? 'stop' : (json?.stop_reason ?? 'stop') }],
    usage: json?.usage ? { prompt_tokens: json.usage.input_tokens ?? 0, completion_tokens: json.usage.output_tokens ?? 0, total_tokens: (json.usage.input_tokens ?? 0) + (json.usage.output_tokens ?? 0) } : undefined,
  };
}

/**
 * chatCompletion(messages, opts) — single entry point for every LLM call.
 * Returns { ok, content, raw?, error?, provider } — never throws; the caller
 * decides the deterministic fallback. jsonMode enforces strict JSON output
 * where the provider supports it.
 */
export async function chatCompletion(messages, { jsonMode = false, maxTokens, timeoutMs } = {}) {
  const provider = activeLlmProvider();
  if (provider.id === 'byo_hbs_paste') {
    return { ok: false, provider: provider.id, error: 'byo_hbs_paste: no network calls — use paste-back workflow or deterministic extractor' };
  }
  if (!provider.configured) {
    return { ok: false, provider: provider.id, error: `provider ${provider.id} not configured (missing api key)` };
  }
  const req = resolveProviderRequest(provider);
  if (!req) return { ok: false, provider: provider.id, error: 'unresolvable provider' };

  let body;
  if (provider.id === 'anthropic') {
    body = toAnthropicPayload({ messages, max_tokens: maxTokens ?? provider.maxTokens }, provider);
  } else {
    body = {
      messages,
      max_tokens: maxTokens ?? provider.maxTokens,
      ...(req.model ? { model: req.model } : {}),
      ...(jsonMode ? { response_format: { type: 'json_object' }, format: 'json' } : {}),
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs ?? provider.timeoutMs ?? 30000);
  try {
    const res = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(body), signal: controller.signal });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, provider: provider.id, error: `HTTP ${res.status}: ${json?.error?.message ?? res.statusText}`, status: res.status };
    }
    const normalized = provider.id === 'anthropic' ? fromAnthropicResponse(json) : json;
    const content = normalized?.choices?.[0]?.message?.content ?? '';
    return { ok: true, provider: provider.id, content, raw: normalized };
  } catch (err) {
    return { ok: false, provider: provider.id, error: String(err?.message ?? err) };
  } finally {
    clearTimeout(timer);
  }
}

/** Public provider metadata for the AI Lab editor (never exposes api keys). */
export function describeProviders() {
  const provider = activeLlmProvider();
  return {
    active: { id: provider.id, model: provider.model, configured: provider.configured, baseUrl: provider.baseUrl },
    providers: [
      { id: 'local_model_server', label: 'Local Model Server (Qwen2.5, gunicorn)', cost: 'free · local', needsKey: false },
      { id: 'azure_openai', label: 'Azure OpenAI', cost: 'cloud', needsKey: true },
      { id: 'openai', label: 'OpenAI', cost: 'cloud', needsKey: true },
      { id: 'anthropic', label: 'Anthropic Claude', cost: 'cloud', needsKey: true },
      { id: 'byo_hbs_paste', label: 'Free .hbs Paste-Back (ChatGPT/Gemini web)', cost: 'free · manual', needsKey: false },
    ],
  };
}
