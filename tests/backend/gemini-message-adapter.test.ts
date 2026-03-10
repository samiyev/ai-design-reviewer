import { describe, it, expect } from 'vitest';
import { toGeminiContents } from '../../backend/src/services/gemini-message-adapter';
import type { MessageArray } from '../../backend/src/services/ai-provider';

describe('Gemini Message Adapter: toGeminiContents', () => {
  it('should translate plain string content to text parts', () => {
    const messages: MessageArray = [{ role: 'user', content: 'Hello, analyze this design.' }];
    const result = toGeminiContents(messages);

    expect(result).toEqual([{ role: 'user', parts: [{ text: 'Hello, analyze this design.' }] }]);
  });

  it('should map "assistant" role to "model"', () => {
    const messages: MessageArray = [{ role: 'assistant', content: 'Here is my analysis.' }];
    const result = toGeminiContents(messages);

    expect(result).toEqual([{ role: 'model', parts: [{ text: 'Here is my analysis.' }] }]);
  });

  it('should keep "user" role unchanged', () => {
    const messages: MessageArray = [{ role: 'user', content: 'Test' }];
    const result = toGeminiContents(messages);
    expect(result[0].role).toBe('user');
  });

  it('should translate text blocks from Anthropic format', () => {
    const messages: MessageArray = [
      {
        role: 'user',
        content: [{ type: 'text', text: 'Describe the design.' }],
      },
    ];
    const result = toGeminiContents(messages);

    expect(result).toEqual([{ role: 'user', parts: [{ text: 'Describe the design.' }] }]);
  });

  it('should translate image blocks from Anthropic to Gemini format', () => {
    const messages: MessageArray = [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/png',
              data: 'iVBORw0KGgoAAAANSUhEUg==',
            },
          },
        ],
      },
    ];
    const result = toGeminiContents(messages);

    expect(result).toEqual([
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: 'image/png',
              data: 'iVBORw0KGgoAAAANSUhEUg==',
            },
          },
        ],
      },
    ]);
  });

  it('should handle mixed content (image + text)', () => {
    const messages: MessageArray = [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/png',
              data: 'base64data',
            },
          },
          { type: 'text', text: 'What do you see?' },
        ],
      },
    ];
    const result = toGeminiContents(messages);

    expect(result).toHaveLength(1);
    expect(result[0].parts).toHaveLength(2);
    expect(result[0].parts[0]).toEqual({
      inlineData: { mimeType: 'image/png', data: 'base64data' },
    });
    expect(result[0].parts[1]).toEqual({ text: 'What do you see?' });
  });

  it('should handle multi-turn conversations', () => {
    const messages: MessageArray = [
      { role: 'user', content: 'First message' },
      { role: 'assistant', content: 'Response' },
      { role: 'user', content: 'Follow up' },
    ];
    const result = toGeminiContents(messages);

    expect(result).toHaveLength(3);
    expect(result[0].role).toBe('user');
    expect(result[1].role).toBe('model');
    expect(result[2].role).toBe('user');
  });

  it('should stringify unknown block types as text fallback', () => {
    const messages: MessageArray = [
      {
        role: 'user',
        content: [{ type: 'unknown_type', foo: 'bar' }],
      },
    ];
    const result = toGeminiContents(messages);

    expect(result[0].parts[0]).toHaveProperty('text');
    expect(result[0].parts[0].text).toContain('unknown_type');
    expect(result[0].parts[0].text).toContain('bar');
  });

  it('should handle empty message array', () => {
    const result = toGeminiContents([]);
    expect(result).toEqual([]);
  });

  it('should handle JPEG images correctly', () => {
    const messages: MessageArray = [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/jpeg',
              data: '/9j/4AAQSkZJRg==',
            },
          },
        ],
      },
    ];
    const result = toGeminiContents(messages);

    expect(result[0].parts[0]).toEqual({
      inlineData: { mimeType: 'image/jpeg', data: '/9j/4AAQSkZJRg==' },
    });
  });
});
