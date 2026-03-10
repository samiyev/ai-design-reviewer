import Anthropic from '@anthropic-ai/sdk';
import type {
  AIProvider,
  AIProviderResponse,
  MessageArray,
  StreamDeltaCallback,
} from './ai-provider';
import type { UserTier } from '../middleware/auth';

// ---------------------------------------------------------------------------
// Model selection by tier
// ---------------------------------------------------------------------------

const TIER_MODELS: Record<UserTier, string> = {
  free: 'claude-haiku-4-5-20250514',
  pro: 'claude-sonnet-4-5-20250514',
  team: 'claude-sonnet-4-5-20250514',
};

// Max output tokens by tier (keep costs controlled for free tier)
const TIER_MAX_TOKENS: Record<UserTier, number> = {
  free: 4096,
  pro: 8192,
  team: 8192,
};

// ---------------------------------------------------------------------------
// ClaudeProvider
// ---------------------------------------------------------------------------

export class ClaudeProvider implements AIProvider {
  private client: Anthropic;
  private model: string;
  private maxTokens: number;

  constructor(tier: UserTier) {
    this.client = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
    });
    this.model = TIER_MODELS[tier];
    this.maxTokens = TIER_MAX_TOKENS[tier];
  }

  async analyze(systemPrompt: string, messages: MessageArray): Promise<AIProviderResponse> {
    try {
      const response = await this.client.messages.create({
        model: this.model,
        max_tokens: this.maxTokens,
        system: systemPrompt,
        messages: messages as Anthropic.MessageCreateParams['messages'],
      });

      // Extract text from the response content blocks
      const textBlocks = response.content.filter(
        (block): block is Anthropic.TextBlock => block.type === 'text',
      );
      const text = textBlocks.map((b) => b.text).join('');

      return {
        text,
        model: response.model,
        usage: {
          inputTokens: response.usage.input_tokens,
          outputTokens: response.usage.output_tokens,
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
      const stream = this.client.messages.stream({
        model: this.model,
        max_tokens: this.maxTokens,
        system: systemPrompt,
        messages: messages as Anthropic.MessageCreateParams['messages'],
      });

      let fullText = '';

      stream.on('text', (delta) => {
        fullText += delta;
        onDelta(delta);
      });

      const finalMessage = await stream.finalMessage();

      return {
        text: fullText,
        model: finalMessage.model,
        usage: {
          inputTokens: finalMessage.usage.input_tokens,
          outputTokens: finalMessage.usage.output_tokens,
        },
      };
    } catch (err: unknown) {
      throw this.wrapError(err);
    }
  }

  private wrapError(err: unknown): Error {
    if (err instanceof Anthropic.APIError) {
      const status = err.status;
      if (status === 401) {
        return new Error('Anthropic API key is invalid or missing. Check ANTHROPIC_API_KEY.');
      }
      if (status === 429) {
        return new Error('Anthropic rate limit reached. Please try again later.');
      }
      if (status === 529) {
        return new Error('Anthropic API is temporarily overloaded. Please retry shortly.');
      }
      return new Error(`Anthropic API error (${status}): ${err.message}`);
    }
    return err instanceof Error ? err : new Error(String(err));
  }
}

/**
 * Factory helper -- returns a ClaudeProvider configured for the given tier.
 */
export function createClaudeProvider(tier: UserTier): ClaudeProvider {
  return new ClaudeProvider(tier);
}
