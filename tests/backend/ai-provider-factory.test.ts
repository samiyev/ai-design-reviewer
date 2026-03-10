import { describe, it, expect, beforeEach, vi } from 'vitest';

// We need to test env var logic, so we manipulate process.env between tests
// and re-import the module fresh each time.

describe('AI Provider Factory', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    // Reset env vars
    delete process.env.AI_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    vi.resetModules();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe('resolveProviderName', () => {
    it('should default to "claude" when no env vars are set', async () => {
      const { resolveProviderName } =
        await import('../../backend/src/services/ai-provider-factory');
      expect(resolveProviderName()).toBe('claude');
    });

    it('should return "gemini" when AI_PROVIDER=gemini', async () => {
      process.env.AI_PROVIDER = 'gemini';
      const { resolveProviderName } =
        await import('../../backend/src/services/ai-provider-factory');
      expect(resolveProviderName()).toBe('gemini');
    });

    it('should return "claude" when AI_PROVIDER=claude', async () => {
      process.env.AI_PROVIDER = 'claude';
      const { resolveProviderName } =
        await import('../../backend/src/services/ai-provider-factory');
      expect(resolveProviderName()).toBe('claude');
    });

    it('should be case-insensitive for AI_PROVIDER', async () => {
      process.env.AI_PROVIDER = 'GEMINI';
      const { resolveProviderName } =
        await import('../../backend/src/services/ai-provider-factory');
      expect(resolveProviderName()).toBe('gemini');
    });

    it('should auto-select gemini when only GEMINI_API_KEY is set', async () => {
      process.env.GEMINI_API_KEY = 'AIza-test-key';
      // No ANTHROPIC_API_KEY
      const { resolveProviderName } =
        await import('../../backend/src/services/ai-provider-factory');
      expect(resolveProviderName()).toBe('gemini');
    });

    it('should default to claude when both keys are set and no AI_PROVIDER', async () => {
      process.env.GEMINI_API_KEY = 'AIza-test-key';
      process.env.ANTHROPIC_API_KEY = 'sk-ant-test-key';
      const { resolveProviderName } =
        await import('../../backend/src/services/ai-provider-factory');
      expect(resolveProviderName()).toBe('claude');
    });

    it('should respect AI_PROVIDER over implicit key detection', async () => {
      process.env.AI_PROVIDER = 'gemini';
      process.env.ANTHROPIC_API_KEY = 'sk-ant-test-key';
      // No GEMINI_API_KEY but AI_PROVIDER says gemini
      const { resolveProviderName } =
        await import('../../backend/src/services/ai-provider-factory');
      expect(resolveProviderName()).toBe('gemini');
    });

    it('should default to claude for unknown AI_PROVIDER values', async () => {
      process.env.AI_PROVIDER = 'openai';
      const { resolveProviderName } =
        await import('../../backend/src/services/ai-provider-factory');
      expect(resolveProviderName()).toBe('claude');
    });
  });

  describe('getActiveProviderName', () => {
    it('should return the same result as resolveProviderName', async () => {
      process.env.AI_PROVIDER = 'gemini';
      const { resolveProviderName, getActiveProviderName } =
        await import('../../backend/src/services/ai-provider-factory');
      expect(getActiveProviderName()).toBe(resolveProviderName());
    });
  });

  describe('createAIProvider', () => {
    it('should return a provider with analyze and analyzeStream methods', async () => {
      process.env.ANTHROPIC_API_KEY = 'sk-ant-test-key';
      const { createAIProvider } = await import('../../backend/src/services/ai-provider-factory');
      const provider = createAIProvider('free');
      expect(provider).toHaveProperty('analyze');
      expect(provider).toHaveProperty('analyzeStream');
      expect(typeof provider.analyze).toBe('function');
      expect(typeof provider.analyzeStream).toBe('function');
    });

    it('should create a GeminiProvider when AI_PROVIDER=gemini', async () => {
      process.env.AI_PROVIDER = 'gemini';
      process.env.GEMINI_API_KEY = 'AIza-test-key';
      const { createAIProvider } = await import('../../backend/src/services/ai-provider-factory');
      const { GeminiProvider } = await import('../../backend/src/services/gemini-provider');
      const provider = createAIProvider('pro');
      expect(provider).toBeInstanceOf(GeminiProvider);
    });

    it('should create a ClaudeProvider when AI_PROVIDER=claude', async () => {
      process.env.AI_PROVIDER = 'claude';
      process.env.ANTHROPIC_API_KEY = 'sk-ant-test-key';
      const { createAIProvider } = await import('../../backend/src/services/ai-provider-factory');
      const { ClaudeProvider } = await import('../../backend/src/services/claude-provider');
      const provider = createAIProvider('pro');
      expect(provider).toBeInstanceOf(ClaudeProvider);
    });
  });
});
