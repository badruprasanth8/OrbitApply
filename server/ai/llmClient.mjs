/**
 * Unified LLM client — all providers behind one OpenAI-compatible
 * POST /v1/chat/completions interface.
 *
 * Providers (selected via resume-scan.config.toml [llm].active_provider):
 *  - local_model_server : gunicorn+FastAPI Qwen2.5 service on :8000
 *  - azure_openai       : Azure OpenAI deployment (api-key header)
 *  - openai             : OpenAI Bearer token
 *  - anthropic          : Messages API adapted to the OpenAI schema
 *  - bedrock            : AWS Bedrock Converse API, SigV4-signed — pay-per-token
 *                         managed inference with no instance to run
 *  - byo_hbs_paste      : zero-cost copy-paste workflow — never calls the network,
 *                         callers fall back to deterministic extractors/paste-back
 */
import crypto from 'node:crypto';

import { activeLlmProvider, loadPlatformConfig } from '../config/platformConfig.mjs';
import { checkBudget, estimateTokens, usageFromResponse, reserveForCall, settleReservation, releaseReservation } from './usageBudget.mjs';

// Local quantized CPU inference does not scale horizontally: concurrent
// requests thrash cores and every request becomes slower. Serialize local
// calls by default so excess traffic waits honestly instead of hanging.
let localActive = 0;
const localWaiters = [];
function localConcurrencyLimit() {
  return Math.max(1, Number(process.env.RESUMESCAN_LLM_CONCURRENCY ?? 1) || 1);
}
async function acquireLocalSlot() {
  if (localActive < localConcurrencyLimit()) {
    localActive += 1;
    return;
  }
  await new Promise((resolve) => localWaiters.push(resolve));
  localActive += 1;
}
function releaseLocalSlot() {
  localActive = Math.max(0, localActive - 1);
  const next = localWaiters.shift();
  if (next) next();
}

/** Resolve the chat-completions endpoint + headers for the active provider. */
export function resolveProviderRequest(provider = activeLlmProvider()) {
  switch (provider.id) {
    case 'groq':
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
        headers: {
          'content-type': 'application/json',
          ...(provider.apiKey ? { authorization: `Bearer ${provider.apiKey}` } : {}),
        },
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

/** AWS SigV4 signing — the canonical-request/signing-key chain, no SDK needed. */
// SigV4 canonical path: AWS double-encodes every path segment for all
// services except S3 — the service expects the id in the URL already encoded
// once, so the canonical form encodes the percent signs themselves
// (verified against the error echo: v1%3A0 canonically signs as v1%253A0).
function sigv4EncodeSegment(segment) {
  return encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}
function sigv4CanonicalPath(path) {
  return path.split('/').map((seg) => sigv4EncodeSegment(seg)).join('/');
}

export function sigv4Sign({ method, host, path, service, region, payload, accessKey, secretKey, sessionToken }) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = crypto.createHash('sha256').update(payload).digest('hex');
  const signedHeadersList = ['host', 'x-amz-date'];
  if (sessionToken) signedHeadersList.push('x-amz-security-token');
  signedHeadersList.sort();
  const canonicalHeaders = [`host:${host}`, `x-amz-date:${amzDate}`];
  if (sessionToken) canonicalHeaders.push(`x-amz-security-token:${sessionToken}`);
  const headerString = canonicalHeaders.sort().map((h) => h + '\n').join('');
  const canonicalRequest = [
    method,
    sigv4CanonicalPath(path),
    '',
    headerString,
    signedHeadersList.join(';'),
    payloadHash,
  ].join('\n');
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
  ].join('\n');
  const kDate = crypto.createHmac('sha256', `AWS4${secretKey}`).update(dateStamp).digest();
  const kRegion = crypto.createHmac('sha256', kDate).update(region).digest();
  const kService = crypto.createHmac('sha256', kRegion).update(service).digest();
  const kSigning = crypto.createHmac('sha256', kService).update('aws4_request').digest();
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeadersList.join(';')}, Signature=${signature}`;
  const headers = {
    'content-type': 'application/json',
    'x-amz-date': amzDate,
    authorization,
  };
  if (sessionToken) headers['x-amz-security-token'] = sessionToken;
  return headers;
}

/** Adapt messages to the Bedrock Converse API shape. */
function toBedrockPayload(messages, provider, maxTokens, temperature) {
  const system = messages.filter((m) => m.role === 'system').map((m) => ({ text: m.content }));
  const convo = messages.filter((m) => m.role !== 'system').map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: [{ text: m.content }],
  }));
  return {
    ...(system.length ? { system } : {}),
    messages: convo,
    inferenceConfig: {
      maxTokens: maxTokens ?? provider.maxTokens ?? 1024,
      ...(temperature != null ? { temperature } : {}),
    },
  };
}

/** Adapt a Converse API response back to the OpenAI choices shape. */
function fromBedrockResponse(json) {
  const text = (json?.output?.message?.content ?? []).filter((b) => typeof b.text === 'string').map((b) => b.text).join('');
  return {
    id: 'bedrock',
    object: 'chat.completion',
    choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: json?.stopReason === 'end_turn' ? 'stop' : (json?.stopReason ?? 'stop') }],
    usage: json?.usage ? { prompt_tokens: json.usage.inputTokens ?? 0, completion_tokens: json.usage.outputTokens ?? 0, total_tokens: (json.usage.inputTokens ?? 0) + (json.usage.outputTokens ?? 0) } : undefined,
  };
}

/**
 * chatCompletion(messages, opts) — single entry point for every LLM call.
 * Returns { ok, content, raw?, error?, provider } — never throws; the caller
 * decides the deterministic fallback. jsonMode enforces strict JSON output
 * where the provider supports it.
 */
export async function chatCompletion(messages, { jsonMode = false, maxTokens, timeoutMs, temperature } = {}) {
  const provider = activeLlmProvider();
  if (provider.id === 'byo_hbs_paste') {
    return { ok: false, provider: provider.id, error: 'byo_hbs_paste: no network calls — use paste-back workflow or deterministic extractor' };
  }
  if (!provider.configured) {
    return { ok: false, provider: provider.id, error: `provider ${provider.id} not configured (missing api key)` };
  }
  // shared-key protection: meter every cloud provider when the operator sets a
  // daily budget. local inference runs on the user's own hardware — unmetered.
  if (provider.id !== 'local_model_server') {
    const budgetError = checkBudget();
    if (budgetError) return { ok: false, provider: provider.id, error: budgetError, budgetExhausted: true };
  }
  // bedrock bypasses the static-header resolver entirely: SigV4 signs each
  // request with a fresh timestamp, so url/headers/body are built per call.
  if (provider.id === 'bedrock') {
    if (!provider.apiKey || !provider.secretKey) {
      return { ok: false, provider: provider.id, error: 'bedrock not configured (missing access key or secret key)' };
    }
    const region = provider.region || 'us-east-1';
    const host = `bedrock-runtime.${region}.amazonaws.com`;
    // blank model falls back to the documented cheapest-tier default — the
    // connection probe in config.mjs uses the same fallback, so test and
    // inference always validate the same target
    const model = provider.model || 'amazon.nova-micro-v1:0';
    const path = `/model/${encodeURIComponent(model)}/converse`;
    const payload = JSON.stringify(toBedrockPayload(messages, provider, maxTokens, temperature));
    const headers = sigv4Sign({
      method: 'POST', host, path, service: 'bedrock', region, payload,
      accessKey: provider.apiKey, secretKey: provider.secretKey, sessionToken: provider.sessionToken,
    });
    const reserved = reserveForCall(messages, maxTokens ?? provider.maxTokens);
    let meteredActual = null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs ?? provider.timeoutMs ?? 30000);
    try {
      const res = await fetch(`https://${host}${path}`, { method: 'POST', headers, body: payload, signal: controller.signal });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        return { ok: false, provider: provider.id, error: `HTTP ${res.status}: ${json?.message ?? json?.error?.message ?? res.statusText}`, status: res.status };
      }
      const normalized = fromBedrockResponse(json);
      const content = normalized?.choices?.[0]?.message?.content ?? '';
      meteredActual = usageFromResponse(normalized) || estimateTokens(messages, content);
      return { ok: true, provider: provider.id, content, raw: normalized };
    } catch (err) {
      return { ok: false, provider: provider.id, error: String(err?.message ?? err) };
    } finally {
      clearTimeout(timer);
      if (reserved) {
        if (meteredActual != null) settleReservation(reserved, meteredActual);
        else releaseReservation(reserved);
      }
    }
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
      ...(temperature != null ? { temperature } : {}),
      ...(req.model ? { model: req.model } : {}),
      // jsonMode format enforcement is cloud-provider-safe but breaks small
      // local models: verified on ollama qwen2.5:0.5b — format=json constrained
      // decoding derails the model into repetition loops (skills repeated until
      // max_tokens, finish_reason 'length', truncated invalid json every time;
      // the identical call without format enforcement returns complete valid
      // json in a sixth of the tokens). local extraction relies on prompt
      // instructions plus the parse-and-corrective-retry path instead.
      ...(jsonMode && provider.id !== 'local_model_server' ? { response_format: { type: 'json_object' } } : {}),
      // groq's gpt-oss models are reasoning models: without an explicit low
      // effort they spend the entire max_tokens budget on hidden reasoning
      // and return empty content (observed 48/50 tokens reasoning, zero output).
      // extraction and verdict shapes need the answer, not the deliberation.
      ...(provider.id === 'groq' ? { reasoning_effort: 'low' } : {}),
    };
  }
  const usesLocalSlot = provider.id === 'local_model_server';
  // reserve worst-case synchronously BEFORE the first metered await — the only
  // race-free point in a single-threaded process. reconciled in finally.
  const reserved = usesLocalSlot ? 0 : reserveForCall(messages, maxTokens ?? provider.maxTokens);
  let meteredActual = null;
  if (usesLocalSlot) await acquireLocalSlot();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs ?? provider.timeoutMs ?? 30000);
  // local-model port fallback: the two real deployment layouts disagree —
  // host-native ollama serves :11434, while the compose stack publishes its
  // container on host :8000. a static default cannot satisfy both, and the
  // failure ('fetch failed' in 4ms) is indistinguishable from a dead setup.
  // on connection refusal, retry once against the alternate port.
  const alternateLocalUrl = (url) => {
    if (!usesLocalSlot) return null;
    if (/^https?:\/\/(127\.0\.0\.1|localhost):11434\b/.test(url)) return url.replace(':11434', ':8000');
    if (/^https?:\/\/(127\.0\.0\.1|localhost):8000\b/.test(url)) return url.replace(':8000', ':11434');
    return null;
  };
  const doFetch = (url) => fetch(url, { method: 'POST', headers: req.headers, body: JSON.stringify(body), signal: controller.signal });
  try {
    let res;
    try {
      res = await doFetch(req.url);
    } catch (firstErr) {
      const alt = alternateLocalUrl(req.url);
      if (alt && /fetch failed|ECONNREFUSED/i.test(String(firstErr?.message ?? firstErr) + String(firstErr?.cause?.message ?? ''))) {
        // never send resume text or tokens to an unknown listener: probe the
        // alternate port with a credential-free identity request first and
        // only fall back when it answers like ollama.
        let probed = false;
        try {
          const probeBase = alt.replace(/\/v1\/chat\/completions$/, '');
          const probe = await fetch(`${probeBase}/api/version`, { signal: AbortSignal.timeout(3000) });
          probed = probe.ok;
        } catch {
          probed = false;
        }
        if (probed) {
          res = await doFetch(alt);
        } else {
          throw firstErr;
        }
      } else {
        throw firstErr;
      }
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, provider: provider.id, error: `HTTP ${res.status}: ${json?.error?.message ?? res.statusText}`, status: res.status };
    }
    const normalized = provider.id === 'anthropic' ? fromAnthropicResponse(json) : json;
    const content = normalized?.choices?.[0]?.message?.content ?? '';
    meteredActual = usageFromResponse(normalized) || estimateTokens(messages, content);
    return { ok: true, provider: provider.id, content, raw: normalized };
  } catch (err) {
    return { ok: false, provider: provider.id, error: String(err?.message ?? err) };
  } finally {
    clearTimeout(timer);
    if (usesLocalSlot) releaseLocalSlot();
    if (reserved) {
      if (meteredActual != null) settleReservation(reserved, meteredActual);
      else releaseReservation(reserved);
    }
  }
}

/** Public provider metadata for the AI Lab editor (never exposes api keys). */
function providerSettings(id) {
  const { config } = loadPlatformConfig();
  const c = config.llm[id] ?? {};
  return {
    baseUrl: c.base_url ?? '',
    model: c.model ?? '',
    deployment: c.deployment ?? '',
    hasKey: Boolean(c.api_key),
  };
}

/**
 * bedrockToolCall — Converse API with toolConfig, adapted back to the
 * OpenAI tool_calls shape copilot already parses. toolUse blocks become
 * choices[0].message.tool_calls entries with JSON-stringified arguments.
 */
export async function bedrockToolCall({ provider, messages, tools, maxTokens = 400, timeoutMs = 20000 }) {
  const budgetError = checkBudget();
  if (budgetError) return { ok: false, error: budgetError, budgetExhausted: true };
  const region = provider.region || 'us-east-1';
  const host = `bedrock-runtime.${region}.amazonaws.com`;
  const path = `/model/${encodeURIComponent(provider.model || 'amazon.nova-micro-v1:0')}/converse`;
  const system = messages.filter((m) => m.role === 'system').map((m) => ({ text: m.content }));
  const convo = messages.filter((m) => m.role !== 'system').map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: [{ text: m.content }],
  }));
  const payload = JSON.stringify({
    ...(system.length ? { system } : {}),
    messages: convo,
    toolConfig: {
      tools: tools.map((t) => ({
        toolSpec: { name: t.name, description: t.description ?? '', inputSchema: { json: t.inputSchema ?? { type: 'object' } } },
      })),
    },
    inferenceConfig: { maxTokens, temperature: 0.1 },
  });
  const headers = sigv4Sign({
    method: 'POST', host, path, service: 'bedrock', region, payload,
    accessKey: provider.apiKey, secretKey: provider.secretKey, sessionToken: provider.sessionToken,
  });
  const reserved = reserveForCall(messages, maxTokens);
  let meteredActual = null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://${host}${path}`, { method: 'POST', headers, body: payload, signal: controller.signal });
    const json = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}: ${json?.message ?? res.statusText}` };
    const blocks = json?.output?.message?.content ?? [];
    const toolCalls = blocks.filter((b) => b.toolUse).map((b, i) => ({
      id: b.toolUse.toolUseId ?? `call_${i}`,
      type: 'function',
      function: { name: b.toolUse.name, arguments: JSON.stringify(b.toolUse.input ?? {}) },
    }));
    meteredActual = usageFromResponse(json) || estimateTokens(messages, JSON.stringify(toolCalls));
    return { ok: true, toolCalls };
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) };
  } finally {
    clearTimeout(timer);
    if (reserved) {
      if (meteredActual != null) settleReservation(reserved, meteredActual);
      else releaseReservation(reserved);
    }
  }
}

export function describeProviders() {
  const provider = activeLlmProvider();
  const labels = {
    local_model_server: ['Local Model Server', 'free · local', false],
    azure_openai: ['Azure OpenAI', 'cloud', true],
    openai: ['OpenAI', 'cloud', true],
    anthropic: ['Anthropic Claude', 'cloud', true],
    bedrock: ['AWS Bedrock', 'cloud · cheapest', true],
    groq: ['Groq', 'free tier · cloud', true],
    byo_hbs_paste: ['Free Copy-Paste Mode (ChatGPT / Gemini Web)', 'free · manual', false],
  };
  return {
    active: { id: provider.id, model: provider.model, configured: provider.configured, baseUrl: provider.baseUrl },
    providers: Object.entries(labels).map(([id, [label, cost, needsKey]]) => ({
      id, label, cost, needsKey, ...providerSettings(id),
    })),
  };
}
