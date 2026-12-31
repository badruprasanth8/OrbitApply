
// Branding migration: the platform was formerly named OrbitApply. Legacy
// ORBITAPPLY_* environment variables still work — they are copied to their
// RESUMESCAN_* equivalents at startup when the new name is unset.
for (const key of ["LLM_PROVIDER", "LLM_BASE_URL", "LLM_MODEL", "LLM_CONCURRENCY", "MODEL_SERVER_URL", "FRONTEND_URL", "BACKEND_URL", "ALLOWED_HOSTS", "MAX_NEW_TOKENS", "MODEL"]) {
  const legacyName = `ORBITAPPLY_${key}`;
  const newName = `RESUMESCAN_${key}`;
  if (process.env[newName] === undefined && process.env[legacyName] !== undefined) {
    process.env[newName] = process.env[legacyName];
  }
}

/**
 * Platform configuration — resume-scan.config.toml loader.
 *
 * Single source of truth for service topology, LLM provider selection,
 * automation guardrails, and hardware floors. Supports ${ENV_VAR}
 * interpolation so secrets never live in the TOML file. Watched/live-edited
 * via AI Lab > AI Providers; missing file falls back to safe defaults
 * (zero-config open-core edition).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parse } = require('smol-toml');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_FILE = path.join(__dirname, '..', '..', 'resume-scan.config.toml');
const LEGACY_CONFIG_FILE = path.join(__dirname, '..', '..', 'orbitapply.config.toml');

// Installations upgraded from the resume-scan era may carry edited settings in
// the legacy filename. Prefer the new name, fall back to the legacy one so an
// upgrade never silently drops a user's provider settings.
function resolveConfigFile() {
  if (fs.existsSync(CONFIG_FILE)) return CONFIG_FILE;
  if (fs.existsSync(LEGACY_CONFIG_FILE)) return LEGACY_CONFIG_FILE;
  return CONFIG_FILE;
}

const DEFAULTS = {
  platform: { edition: 'open-core', database: 'sqlite' },
  services: {
    frontend_url: 'http://localhost:5173',
    backend_url: 'http://localhost:4177',
    model_server_url: 'http://127.0.0.1:8000',
    job_runner_enabled: true,
  },
  llm: {
    active_provider: 'byo_hbs_paste',
    timeout_ms: 30000,
    max_tokens: 2048,
    local_model_server: { base_url: 'http://127.0.0.1:8000', model: 'qwen2.5-1.5b-instruct', api_key: '' },
    azure_openai: { base_url: '', api_key: '', deployment: 'gpt-4o-mini', api_version: '2024-08-01-preview' },
    openai: { base_url: 'https://api.openai.com', api_key: '', model: 'gpt-4o-mini' },
    anthropic: { base_url: 'https://api.anthropic.com', api_key: '', model: 'claude-haiku-4-5' },
  },
  automation: { max_workers: 'auto', per_domain_mutex: true, typing_delay_ms_min: 45, typing_delay_ms_max: 120, otp_guard: true },
  hardware: { low_spec_total_ram_gb: 8, low_spec_free_ram_gb: 3.5, low_spec_cpu_cores: 4 },
};

export const LLM_PROVIDERS = ['local_model_server', 'azure_openai', 'openai', 'anthropic', 'bedrock', 'groq', 'byo_hbs_paste'];

/** Recursively interpolate ${ENV_VAR} placeholders in string values. */
function interpolateEnv(value, missing = []) {
  if (typeof value === 'string') {
    return value.replace(/\$\{([A-Z0-9_]+)\}/g, (match, name) => {
      if (process.env[name]) return process.env[name];
      missing.push(name);
      return '';
    });
  }
  if (Array.isArray(value)) return value.map((v) => interpolateEnv(v, missing));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = interpolateEnv(v, missing);
    return out;
  }
  return value;
}

function deepMerge(base, override) {
  if (!override || typeof override !== 'object') return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base?.[k] && typeof base[k] === 'object') {
      out[k] = deepMerge(base[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

let cached = null;
let cachedMtime = 0;
let cachedFile = null;

/** Load (and cache by mtime) the platform config with env interpolation applied. */
export function loadPlatformConfig() {
  const file = resolveConfigFile();
  let stat = null;
  try {
    stat = fs.statSync(file);
  } catch {
    // no config file — pure defaults
    if (!cached) cached = { config: structuredClone(DEFAULTS), missingEnv: [], source: 'defaults' };
    return cached;
  }
  if (cached && cachedMtime === stat.mtimeMs && cachedFile === file) return cached;
  let parsed = {};
  const missing = [];
  try {
    const raw = fs.readFileSync(file, 'utf8');
    parsed = parse(raw);
    parsed = interpolateEnv(parsed, missing);
  } catch (err) {
    cached = { config: structuredClone(DEFAULTS), missingEnv: [], source: 'defaults', error: String(err) };
    cachedMtime = stat.mtimeMs;
    cachedFile = file;
    return cached;
  }
  const config = deepMerge(structuredClone(DEFAULTS), parsed);
  cached = { config, missingEnv: missing, source: 'toml', file };
  cachedMtime = stat.mtimeMs;
  cachedFile = file;
  return cached;
}

/** Active LLM provider block, resolved with credentials (never logged). */
export function activeLlmProvider() {
  const { config } = loadPlatformConfig();
  // RESUMESCAN_LLM_PROVIDER env override — dev/CI can pin the provider
  // (e.g. byo_hbs_paste) without editing the user's config file.
  const id = process.env.RESUMESCAN_LLM_PROVIDER || config.llm.active_provider;
  const providerConfig = config.llm[id] ?? {};
  return {
    id,
    label: id.replace(/_/g, ' '),
    // Containers need a service-network URL while the TOML remains the
    // host-native configuration. That override is only for the local model
    // server; cloud providers keep their own configured endpoints.
    baseUrl: id === 'local_model_server'
      ? (process.env.RESUMESCAN_LLM_BASE_URL || process.env.RESUMESCAN_MODEL_SERVER_URL || providerConfig.base_url || '')
      : (providerConfig.base_url ?? ''),
    model: id === 'local_model_server'
      ? (process.env.RESUMESCAN_LLM_MODEL || providerConfig.model || providerConfig.deployment || '')
      : (providerConfig.model ?? providerConfig.deployment ?? ''),
    deployment: providerConfig.deployment ?? '',
    apiVersion: providerConfig.api_version ?? '',
    apiKey: providerConfig.api_key ?? '',
    // bedrock carries AWS-shaped credentials through the same TOML block —
    // env interpolation (${AWS_ACCESS_KEY_ID} etc.) keeps secrets out of the file
    secretKey: providerConfig.secret_key ?? '',
    sessionToken: providerConfig.session_token ?? '',
    region: providerConfig.region ?? '',
    timeoutMs: config.llm.timeout_ms,
    maxTokens: config.llm.max_tokens,
    configured: id === 'byo_hbs_paste' || id === 'local_model_server' || Boolean(providerConfig.api_key),
  };
}

/** Hardware low-spec evaluation against config floors. */
export function evaluateLowSpec(resources) {
  const { config } = loadPlatformConfig();
  const floors = config.hardware;
  const totalRamGb = resources?.ram?.totalGb ?? resources?.totalRamGb ?? 0;
  const freeRamGb = resources?.ram?.freeGb ?? resources?.freeRamGb ?? 0;
  const cpuCores = resources?.cpu?.cores ?? resources?.cpuCores ?? 0;
  const lowSpec = totalRamGb <= floors.low_spec_total_ram_gb || freeRamGb < floors.low_spec_free_ram_gb || cpuCores < floors.low_spec_cpu_cores;
  return {
    lowSpec,
    reasons: [
      totalRamGb <= floors.low_spec_total_ram_gb ? `total RAM ${totalRamGb}GB <= ${floors.low_spec_total_ram_gb}GB` : null,
      freeRamGb < floors.low_spec_free_ram_gb ? `free RAM ${freeRamGb}GB < ${floors.low_spec_free_ram_gb}GB` : null,
      cpuCores < floors.low_spec_cpu_cores ? `CPU cores ${cpuCores} < ${floors.low_spec_cpu_cores}` : null,
    ].filter(Boolean),
    recommendation: lowSpec
      ? 'Lightweight hardware detected — recommending qwen2.5-1.5b (1.1 GB), Cloud API, or Free Copy-Paste Mode, and capping parallel workers to 1-2.'
      : null,
    workerCap: lowSpec ? 2 : null,
  };
}

/** Write updated config back to TOML (AI Lab live editor). Preserves structure of existing file where possible. */
export function updatePlatformConfig(patch) {
  // Merge into the RAW (non-interpolated) file contents so ${ENV_VAR}
  // placeholders survive — secrets must never be baked into the TOML.
  const file = resolveConfigFile();
  let raw = structuredClone(DEFAULTS);
  try {
    raw = deepMerge(structuredClone(DEFAULTS), parse(fs.readFileSync(file, 'utf8')));
  } catch {
    // no readable file — write defaults + patch
  }
  const next = deepMerge(raw, patch);
  const lines = [];
  const sections = new Map();
  const collect = (prefix, obj) => {
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        collect(prefix ? `${prefix}.${k}` : k, v);
      } else {
        if (!sections.has(prefix)) sections.set(prefix, []);
        sections.get(prefix).push([k, v]);
      }
    }
  };
  collect('', next);
  const fmt = (v) => (typeof v === 'number' ? String(v) : typeof v === 'boolean' ? String(v) : JSON.stringify(String(v)).replace(/"\$\{/g, '"${'));
  for (const [section, entries] of sections) {
    if (section) lines.push(`[${section}]`);
    for (const [k, v] of entries) lines.push(`${k} = ${fmt(v)}`);
    lines.push('');
  }
  fs.writeFileSync(file, '# resume-scan v2 — platform configuration (regenerated by AI Lab editor)\n\n' + lines.join('\n'));
  cachedMtime = 0; // force reload
  return loadPlatformConfig();
}
