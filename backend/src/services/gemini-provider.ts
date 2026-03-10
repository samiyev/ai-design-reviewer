import { GoogleGenAI } from '@google/genai';
import type {
  AIProvider,
  AIProviderResponse,
  MessageArray,
  StreamDeltaCallback,
} from './ai-provider';
import type { UserTier } from '../middleware/auth';
import { toGeminiContents } from './gemini-message-adapter';

// ---------------------------------------------------------------------------
// Model selection by tier
// ---------------------------------------------------------------------------

const TIER_MODELS: Record<UserTier, string> = {
  free: 'gemini-2.0-flash',
  pro: 'gemini-2.5-pro',
  team: 'gemini-2.5-pro',
};

const TIER_MAX_TOKENS: Record<UserTier, number> = {
  free: 4096,
  pro: 8192,
  team: 8192,
};

// ---------------------------------------------------------------------------
// GeminiProvider
// ---------------------------------------------------------------------------

export class GeminiProvider implements AIProvider {
  private ai: GoogleGenAI;
  private model: string;
  private maxOutputTokens: number;

  constructor(tier: UserTier) {
    this.ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    this.model = TIER_MODELS[tier];
    this.maxOutputTokens = TIER_MAX_TOKENS[tier];
  }

  async analyze(systemPrompt: string, messages: MessageArray): Promise<AIProviderResponse> {
    try {
      const contents = toGeminiContents(messages);

      const response = await this.ai.models.generateContent({
        model: this.model,
        contents,
        config: {
          systemInstruction: systemPrompt,
          maxOutputTokens: this.maxOutputTokens,
        },
      });

      const text = response.text ?? '';
      const usage = response.usageMetadata;

      return {
        text,
        model: this.model,
        usage: {
          inputTokens: usage?.promptTokenCount ?? 0,
          outputTokens: usage?.candidatesTokenCount ?? 0,
        },
      };
    } catch (err: unknown) {
      throw this.wrapError(err);
    }
  }

  async analyzeStream(
    systemPrompt: string,
    messages: MessageArray,
    onDelta: StreamDeltaCallback,
  ): Promise<AIProviderResponse> {
    try {
      const contents = toGeminiContents(messages);

      const stream = await this.ai.models.generateContentStream({
        model: this.model,
        contents,
        config: {
          systemInstruction: systemPrompt,
          maxOutputTokens: this.maxOutputTokens,
        },
      });

      let fullText = '';
      let finalUsage = { promptTokenCount: 0, candidatesTokenCount: 0 };

      for await (const chunk of stream) {
        const delta = chunk.text ?? '';
        if (delta) {
          fullText += delta;
          onDelta(delta);
        }
        if (chunk.usageMetadata) {
          finalUsage = {
            promptTokenCount: chunk.usageMetadata.promptTokenCount ?? 0,
            candidatesTokenCount: chunk.usageMetadata.candidatesTokenCount ?? 0,
          };
        }
      }

      return {
        text: fullText,
        model: this.model,
        usage: {
          inputTokens: finalUsage.promptTokenCount,
          outputTokens: finalUsage.candidatesTokenCount,
        },
      };
    } catch (err: unknown) {
      throw this.wrapError(err);
    }
  }

  private wrapError(err: unknown): Error {
    if (err instanceof Error) {
      const msg = err.message;
      if (/401|UNAUTHENTICATED/i.test(msg)) {
        return new Error('Gemini API key is invalid or missing. Check GEMINI_API_KEY.');
      }
      if (/429|RESOURCE_EXHAUSTED/i.test(msg)) {
        return new Error('Gemini rate limit reached. Please try again later.');
      }
      if (/503|UNAVAILABLE|overloaded/i.test(msg)) {
        return new Error('Gemini API is temporarily overloaded. Please retry shortly.');
      }
      return new Error(`Gemini API error: ${msg}`);
    }
    return new Error(String(err));
  }
}

/**
 * Factory helper — returns a GeminiProvider configured for the given tier.
 */
export function createGeminiProvider(tier: UserTier): GeminiProvider {
  return new GeminiProvider(tier);
}
