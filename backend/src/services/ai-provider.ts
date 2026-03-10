// ---------------------------------------------------------------------------
// AIProvider -- abstract interface for LLM backends
// ---------------------------------------------------------------------------

export interface AIProviderResponse {
  text: string;
  model: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
}

export type MessageArray = Array<{
  role: 'user' | 'assistant';
  content: string | Array<Record<string, unknown>>;
}>;

/**
 * Callback invoked for each text delta during streaming.
 */
export type StreamDeltaCallback = (delta: string) => void;

export interface AIProvider {
  /**
   * Send a system prompt + conversation messages to the model and return the
   * assistant's text reply together with token-usage metadata.
   *
   * `messages` follows the Anthropic SDK shape: each element has a `role`
   * ("user" | "assistant") and `content` which can be a string or an array
   * of content blocks (text / image).
   */
  analyze(systemPrompt: string, messages: MessageArray): Promise<AIProviderResponse>;

  /**
   * Same as analyze, but streams text deltas via `onDelta` callback.
   * Returns the full response when streaming is complete.
   */
  analyzeStream(
    systemPrompt: string,
    messages: MessageArray,
    onDelta: StreamDeltaCallback,
  ): Promise<AIProviderResponse>;
}
