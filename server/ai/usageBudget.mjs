/**
 * Daily AI usage budget — protects a shared operator key.
 *
 * In the hosted multi-tenant deployment every tenant container authenticates
 * with the operator's cloud-provider key (groq/openai/…), so uncontrolled
 * tenant usage would burn the operator's quota and, on a paid tier, money.
 * The enforcement granularity is per-container — which in the hosted model is
 * exactly per-tenant, since each tenant runs its own container.
 *
 * Activated by RESUMESCAN_AI_DAILY_TOKEN_BUDGET=<tokens/day>. Absent or 0 means
 * no budget (self-hosters with their own key should never hit a wall they did
 * not ask for). Only non-local providers are metered: local inference runs on
 * the user's own hardware and costs nothing.
 *
 * Counting is honest actuals: the provider's reported usage when present,
 * a chars/4 estimate otherwise. Resets at midnight UTC, persisted to a small
 * json file so container restarts do not reset the day.
 */
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.ORBIT_DATA_DIR
  ? path.resolve(process.env.ORBIT_DATA_DIR)
  : path.join(process.cwd(), 'data');
const USAGE_FILE = path.join(DATA_DIR, 'ai-usage.json');

export function budgetConfig() {
  const raw = Number.parseInt(process.env.RESUMESCAN_AI_DAILY_TOKEN_BUDGET ?? '', 10);
  const dailyTokenBudget = Number.isFinite(raw) && raw > 0 ? raw : 0;
  return { enabled: dailyTokenBudget > 0, dailyTokenBudget };
}

function todayKey() {
  return new Date().toISOString().slice(0, 10); // UTC calendar day
}

function readUsage() {
  try {
    const parsed = JSON.parse(fs.readFileSync(USAGE_FILE, 'utf8'));
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function writeUsage(usage) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    // keep only today's and yesterday's keys — the file must never grow unbounded
    const keys = Object.keys(usage).sort().slice(-2);
    const trimmed = {};
    for (const k of keys) trimmed[k] = usage[k];
    fs.writeFileSync(USAGE_FILE, JSON.stringify(trimmed));
  } catch {
    // persistence failure must never block inference — worst case a restart
    // loses intra-day counts, which errs toward the user
  }
}

export function usageToday() {
  const day = readUsage()[todayKey()];
  return { tokens: day?.tokens ?? 0, requests: day?.requests ?? 0 };
}

/** Returns an honest error string when the day's budget is exhausted, else null. */
export function checkBudget() {
  const { enabled, dailyTokenBudget } = budgetConfig();
  if (!enabled) return null;
  const { tokens } = usageToday();
  if (tokens < dailyTokenBudget) return null;
  return `Daily AI usage budget reached (${tokens.toLocaleString()} of ${dailyTokenBudget.toLocaleString()} tokens) — resets at midnight UTC. This cap protects the shared inference key; local-model inference is unaffected.`;
}

/** Estimate tokens for a call when the provider reports no usage: chars/4 both ways. */
export function estimateTokens(messages, content) {
  const inChars = (messages ?? []).reduce((n, m) => n + String(m?.content ?? '').length, 0);
  const outChars = String(content ?? '').length;
  return Math.ceil((inChars + outChars) / 4);
}

export function recordUsage(tokens) {
  if (!budgetConfig().enabled) return;
  if (!Number.isFinite(tokens) || tokens <= 0) return;
  const usage = readUsage();
  const key = todayKey();
  const day = usage[key] ?? { tokens: 0, requests: 0 };
  day.tokens += Math.ceil(tokens);
  day.requests += 1;
  usage[key] = day;
  writeUsage(usage);
}

/** Extract total tokens from a provider response's usage block, any shape. */
export function usageFromResponse(raw) {
  const u = raw?.usage;
  if (!u) return 0;
  if (Number.isFinite(u.total_tokens)) return u.total_tokens;
  if (Number.isFinite(u.totalTokens)) return u.totalTokens; // bedrock converse shape
  const input = u.prompt_tokens ?? u.input_tokens ?? u.inputTokens ?? 0;
  const output = u.completion_tokens ?? u.output_tokens ?? u.outputTokens ?? 0;
  return input + output;
}
