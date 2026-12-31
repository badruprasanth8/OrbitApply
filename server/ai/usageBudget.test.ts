import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// isolate the usage file in a temp data dir per run
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-budget-'));
process.env.ORBIT_DATA_DIR = tmp;

const mod = await import('./usageBudget.mjs');
const { budgetConfig, checkBudget, recordUsage, usageToday, usageFromResponse, estimateTokens } = mod as any;

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('usageBudget', () => {
  beforeEach(() => {
    fs.rmSync(path.join(tmp, 'ai-usage.json'), { force: true });
  });

  it('is disabled without the env var — self-hosters never hit a wall they did not ask for', () => {
    delete process.env.RESUMESCAN_AI_DAILY_TOKEN_BUDGET;
    expect(budgetConfig().enabled).toBe(false);
    expect(checkBudget()).toBeNull();
  });

  it('enforces once the day total crosses the budget', () => {
    process.env.RESUMESCAN_AI_DAILY_TOKEN_BUDGET = '100';
    expect(checkBudget()).toBeNull();
    recordUsage(60);
    expect(checkBudget()).toBeNull();
    recordUsage(50);
    const err = checkBudget();
    expect(err).toMatch(/budget reached/i);
    expect(err).toMatch(/midnight UTC/);
  });

  it('persists across reads — a process restart does not reset the day', () => {
    process.env.RESUMESCAN_AI_DAILY_TOKEN_BUDGET = '1000';
    recordUsage(200);
    recordUsage(300);
    expect(usageToday()).toEqual({ tokens: 500, requests: 2 });
  });

  it('parses every provider usage shape', () => {
    expect(usageFromResponse({ usage: { total_tokens: 42 } })).toBe(42); // openai/groq
    expect(usageFromResponse({ usage: { prompt_tokens: 10, completion_tokens: 5 } })).toBe(15);
    expect(usageFromResponse({ usage: { totalTokens: 77 } })).toBe(77); // bedrock converse
    expect(usageFromResponse({ usage: { inputTokens: 20, outputTokens: 8 } })).toBe(28);
    expect(usageFromResponse({ usage: { input_tokens: 3, output_tokens: 4 } })).toBe(7); // anthropic-normalized
    expect(usageFromResponse({})).toBe(0);
    expect(usageFromResponse(null)).toBe(0);
  });

  it('estimates chars/4 when the provider reports nothing', () => {
    const est = estimateTokens([{ role: 'user', content: 'a'.repeat(400) }], 'b'.repeat(40));
    expect(est).toBe(110);
  });
});
