import { describe, it, expect } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { resolveOllamaPullRequest, isInferenceOnlyPullStatus }: any = await import('./ollamaPull.mjs');

describe('resolveOllamaPullRequest', () => {
  const local = { base_url: 'http://toml-ollama:11434', model: 'qwen2.5:1.5b', api_key: '' };

  it('targets the explicit inference URL before the health/model-server URL', () => {
    const req = resolveOllamaPullRequest({
      ORBITAPPLY_MODEL_SERVER_URL: 'http://model-server:11434',
      ORBITAPPLY_LLM_BASE_URL: 'https://inference.example.com',
    }, local);
    expect(req.url).toBe('https://inference.example.com/api/pull');
    expect(req.model).toBe('qwen2.5:1.5b');
  });

  it('falls back to the health endpoint and then the TOML endpoint', () => {
    expect(resolveOllamaPullRequest({ ORBITAPPLY_MODEL_SERVER_URL: 'http://model-server:11434' }, local).url)
      .toBe('http://model-server:11434/api/pull');
    expect(resolveOllamaPullRequest({}, local).url).toBe('http://toml-ollama:11434/api/pull');
  });

  it('forwards the configured bearer key only when one exists', () => {
    const secure = resolveOllamaPullRequest({}, { ...local, api_key: 'gateway-secret' });
    expect(secure.headers.authorization).toBe('Bearer gateway-secret');
    expect(resolveOllamaPullRequest({}, local).headers.authorization).toBeUndefined();
  });

  it('uses the explicit model override', () => {
    expect(resolveOllamaPullRequest({ ORBITAPPLY_LLM_MODEL: 'qwen2.5:0.5b' }, local).model).toBe('qwen2.5:0.5b');
  });

  it('classifies inference-only endpoints without treating real pull failures as success', () => {
    expect(isInferenceOnlyPullStatus(404)).toBe(true);
    expect(isInferenceOnlyPullStatus(405)).toBe(true);
    expect(isInferenceOnlyPullStatus(501)).toBe(true);
    expect(isInferenceOnlyPullStatus(401)).toBe(false);
    expect(isInferenceOnlyPullStatus(500)).toBe(false);
  });
});
