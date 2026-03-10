// ---------------------------------------------------------------------------
// Gemini message adapter — translates Anthropic-shaped MessageArray to
// the Gemini SDK's Content[] format.
// ---------------------------------------------------------------------------

import type { MessageArray } from './ai-provider';

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

/**
 * Convert an Anthropic-shaped MessageArray into Gemini Content[].
 *
 * Translation rules:
 *   role 'assistant' → 'model'
 *   {type:'text', text}          → {text}
 *   {type:'image', source:{…}}   → {inlineData:{mimeType, data}}
 *   plain string content         → {text: content}
 */
export function toGeminiContents(messages: MessageArray): GeminiContent[] {
  return messages.map((msg) => {
    const role: 'user' | 'model' = msg.role === 'assistant' ? 'model' : 'user';

    if (typeof msg.content === 'string') {
      return { role, parts: [{ text: msg.content }] };
    }

    const parts: GeminiPart[] = msg.content.map((block) => {
      const b = block as Record<string, unknown>;

      if (b.type === 'text') {
        return { text: b.text as string };
      }

      if (b.type === 'image') {
        const source = b.source as Record<string, unknown>;
        return {
          inlineData: {
            mimeType: source.media_type as string,
            data: source.data as string,
          },
        };
      }

      // Unknown block type — stringify as text fallback
      return { text: JSON.stringify(block) };
    });

    return { role, parts };
  });
}
