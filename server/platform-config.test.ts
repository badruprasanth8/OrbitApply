import { describe, it, expect } from 'vitest';
// @ts-expect-error mjs module without types
import { loadPlatformConfig, activeLlmProvider, evaluateLowSpec, LLM_PROVIDERS } from './config/platformConfig.mjs';
// @ts-expect-error mjs module without types
import { describeProviders, resolveProviderRequest } from './ai/llmClient.mjs';

describe('platform config (resume-scan.config.toml)', () => {
  it('loads the TOML file with all four service boundaries', () => {
    const { config, source } = loadPlatformConfig();
    expect(source).toBe('toml');
    expect(config.services.backend_url).toContain('4177');
    expect(config.services.frontend_url).toContain('5173');
    expect(config.services.model_server_url).toContain('8000');
    expect(config.services.job_runner_enabled).toBe(true);
  });

  it('supports all 7 pluggable LLM providers', () => {
    expect(LLM_PROVIDERS).toEqual(['local_model_server', 'azure_openai', 'openai', 'anthropic', 'bedrock', 'groq', 'byo_hbs_paste']);
    const described = describeProviders();
    expect(described.providers).toHaveLength(7);
    expect(described.providers.map((p: { id: string }) => p.id)).toEqual(LLM_PROVIDERS);
  });

  it('byo_hbs_paste is zero-cost, always configured, never hits the network', () => {
    // Independent of the user's active config: pin via env override.
    const prev = process.env.RESUMESCAN_LLM_PROVIDER;
    process.env.RESUMESCAN_LLM_PROVIDER = 'byo_hbs_paste';
    try {
      const provider = activeLlmProvider();
      expect(provider.id).toBe('byo_hbs_paste');
      expect(provider.configured).toBe(true);
      // paste-back never hits the network
      expect(resolveProviderRequest(provider)).toBeNull();
    } finally {
      if (prev === undefined) delete process.env.RESUMESCAN_LLM_PROVIDER;
      else process.env.RESUMESCAN_LLM_PROVIDER = prev;
    }
  });

  it('honors local model endpoint and model environment overrides without treating empty compose values as configured', () => {
    const prevBase = process.env.RESUMESCAN_LLM_BASE_URL;
    const prevModelServer = process.env.RESUMESCAN_MODEL_SERVER_URL;
    const prevModel = process.env.RESUMESCAN_LLM_MODEL;
    try {
      process.env.RESUMESCAN_MODEL_SERVER_URL = 'http://model-server:11434';
      process.env.RESUMESCAN_LLM_BASE_URL = '';
      process.env.RESUMESCAN_LLM_MODEL = '';
      expect(activeLlmProvider().baseUrl).toBe('http://model-server:11434');
      expect(activeLlmProvider().model).toBe('qwen2.5:1.5b');
      process.env.RESUMESCAN_LLM_BASE_URL = 'http://host.docker.internal:11434';
      process.env.RESUMESCAN_LLM_MODEL = 'qwen2.5:0.5b';
      expect(activeLlmProvider().baseUrl).toBe('http://host.docker.internal:11434');
      expect(activeLlmProvider().model).toBe('qwen2.5:0.5b');
    } finally {
      if (prevBase === undefined) delete process.env.RESUMESCAN_LLM_BASE_URL;
      else process.env.RESUMESCAN_LLM_BASE_URL = prevBase;
      if (prevModelServer === undefined) delete process.env.RESUMESCAN_MODEL_SERVER_URL;
      else process.env.RESUMESCAN_MODEL_SERVER_URL = prevModelServer;
      if (prevModel === undefined) delete process.env.RESUMESCAN_LLM_MODEL;
      else process.env.RESUMESCAN_LLM_MODEL = prevModel;
    }
  });

  it('resolves OpenAI-compatible endpoint shapes per provider', () => {
    const openai = resolveProviderRequest({ id: 'openai', baseUrl: 'https://api.openai.com', apiKey: 'k', model: 'gpt-4o-mini' });
    expect(openai?.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(openai?.headers.authorization).toBe('Bearer k');

    const azure = resolveProviderRequest({ id: 'azure_openai', baseUrl: 'https://res.openai.azure.com', apiKey: 'k', deployment: 'dep', apiVersion: '2024-08-01-preview' });
    expect(azure?.url).toContain('/openai/deployments/dep/chat/completions');
    expect(azure?.headers['api-key']).toBe('k');

    const anthropic = resolveProviderRequest({ id: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'k', model: 'claude-haiku-4-5' });
    expect(anthropic?.url).toBe('https://api.anthropic.com/v1/messages');
    expect(anthropic?.headers['x-api-key']).toBe('k');

    const local = resolveProviderRequest({ id: 'local_model_server', baseUrl: 'http://127.0.0.1:8000', model: 'qwen2.5-1.5b-instruct' });
    expect(local?.url).toBe('http://127.0.0.1:8000/v1/chat/completions');
    expect(local?.headers.authorization).toBeUndefined();

    const authenticatedLocal = resolveProviderRequest({ id: 'local_model_server', baseUrl: 'https://inference.example.com', apiKey: 'k', model: 'qwen2.5:1.5b' });
    expect(authenticatedLocal?.headers.authorization).toBe('Bearer k');
  });

  it('flags low-spec hardware at the configured floors', () => {
    const low = evaluateLowSpec({ ram: { totalGb: 8, freeGb: 4 }, cpu: { cores: 8 } });
    expect(low.lowSpec).toBe(true);
    expect(low.workerCap).toBe(2);
    expect(low.recommendation).toContain('qwen2.5-1.5b');

    const lowRam = evaluateLowSpec({ ram: { totalGb: 16, freeGb: 2.0 }, cpu: { cores: 8 } });
    expect(lowRam.lowSpec).toBe(true);

    const lowCpu = evaluateLowSpec({ ram: { totalGb: 16, freeGb: 8 }, cpu: { cores: 2 } });
    expect(lowCpu.lowSpec).toBe(true);

    const ample = evaluateLowSpec({ ram: { totalGb: 32, freeGb: 16 }, cpu: { cores: 12 } });
    expect(ample.lowSpec).toBe(false);
    expect(ample.workerCap).toBeNull();
  });

  it('keeps ${ENV_VAR} placeholders unresolved when env is missing', () => {
    delete process.env.AZURE_OPENAI_KEY;
    const { missingEnv } = loadPlatformConfig();
    expect(missingEnv).toContain('AZURE_OPENAI_KEY');
  });
});
