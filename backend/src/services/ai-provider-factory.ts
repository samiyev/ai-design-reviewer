// ---------------------------------------------------------------------------
// Unified AI provider factory — env-based provider selection
// ---------------------------------------------------------------------------

import type { AIProvider } from './ai-provider';
import type { UserTier } from '../middleware/auth';
import { createClaudeProvider } from './claude-provider';
import { createGeminiProvider } from './gemini-provider';

export type AIProviderName = 'claude' | 'gemini';

/**
 * Determine which AI provider to use.
 *
 * Priority:
 * 1. AI_PROVIDER env var ("claude" | "gemini")
 * 2. If only GEMINI_API_KEY is set (no ANTHROPIC_API_KEY) → gemini
 * 3. Default → claude (backward compatible)
 */
export function resolveProviderName(): AIProviderName {
  const explicit = process.env.AI_PROVIDER?.toLowerCase();
  if (explicit === 'gemini') return 'gemini';
  if (explicit === 'claude') return 'claude';

  if (process.env.GEMINI_API_KEY && !process.env.ANTHROPIC_API_KEY) {
    return 'gemini';
  }

  return 'claude';
}

/**
 * Factory — returns an AIProvider configured for the given tier.
 * Drop-in replacement for the old createClaudeProvider(tier) calls.
 */
export function createAIProvider(tier: UserTier): AIProvider {
  const name = resolveProviderName();
  if (name === 'gemini') {
    return createGeminiProvider(tier);
  }
  return createClaudeProvider(tier);
}

/** Expose the active provider name for health checks and logging. */
export function getActiveProviderName(): AIProviderName {
  return resolveProviderName();
}
