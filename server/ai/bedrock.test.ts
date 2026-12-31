import { describe, expect, it } from 'vitest';

// structural verification of the bedrock provider path — SigV4 correctness
// against live AWS is the credential-gated smoke test; these lock the shapes
// every caller depends on.

describe('bedrock provider shapes', async () => {
  const mod = await import('./llmClient.mjs');

  it('chatCompletion routes bedrock without leaking credentials into errors', async () => {
    // unconfigured bedrock — missing keys must fail honestly before any network attempt
    process.env.RESUMESCAN_LLM_PROVIDER = 'bedrock';
    const out = await mod.chatCompletion([{ role: 'user', content: 'hi' }], { timeoutMs: 2000 });
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/bedrock|not configured|missing/i);
    expect(out.error).not.toMatch(/AWS4-HMAC/);
    delete process.env.RESUMESCAN_LLM_PROVIDER;
  });
});
