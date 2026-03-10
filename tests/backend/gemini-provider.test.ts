import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { MessageArray } from '../../backend/src/services/ai-provider';

// ---------------------------------------------------------------------------
// Mock @google/genai — use vi.hoisted so mocks are available before vi.mock
// ---------------------------------------------------------------------------
const { mockGenerateContent, mockGenerateContentStream } = vi.hoisted(() => ({
  mockGenerateContent: vi.fn(),
  mockGenerateContentStream: vi.fn(),
}));

vi.mock('@google/genai', () => {
  return {
    GoogleGenAI: class MockGoogleGenAI {
      models = {
        generateContent: mockGenerateContent,
        generateContentStream: mockGenerateContentStream,
      };
    },
  };
});

import { GeminiProvider, createGeminiProvider } from '../../backend/src/services/gemini-provider';

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------
const systemPrompt = 'You are a design reviewer.';
const textMessages: MessageArray = [{ role: 'user', content: 'Analyze this design.' }];
const multimodalMessages: MessageArray = [
  {
    role: 'user',
    content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } },
      { type: 'text', text: 'Review this screenshot.' },
    ],
  },
];

function makeResponse(text: string, promptTokens = 100, candidateTokens = 200) {
  return {
    text,
    usageMetadata: {
      promptTokenCount: promptTokens,
      candidatesTokenCount: candidateTokens,
    },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe('GeminiProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = 'test-gemini-key';
  });

  describe('constructor / tier mapping', () => {
    it('should select gemini-2.0-flash for free tier', async () => {
      mockGenerateContent.mockResolvedValueOnce(makeResponse('{}'));
      const provider = new GeminiProvider('free');
      await provider.analyze(systemPrompt, textMessages);
      expect(mockGenerateContent).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gemini-2.0-flash' }),
      );
    });

    it('should select gemini-2.5-pro for pro tier', async () => {
      mockGenerateContent.mockResolvedValueOnce(makeResponse('{}'));
      const provider = new GeminiProvider('pro');
      await provider.analyze(systemPrompt, textMessages);
      expect(mockGenerateContent).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gemini-2.5-pro' }),
      );
    });

    it('should select gemini-2.5-pro for team tier', async () => {
      mockGenerateContent.mockResolvedValueOnce(makeResponse('{}'));
      const provider = new GeminiProvider('team');
      await provider.analyze(systemPrompt, textMessages);
      expect(mockGenerateContent).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gemini-2.5-pro' }),
      );
    });
  });

  describe('analyze()', () => {
    it('should return AIProviderResponse with correct shape', async () => {
      mockGenerateContent.mockResolvedValueOnce(makeResponse('{"score": 85}', 150, 300));
      const provider = new GeminiProvider('pro');
      const result = await provider.analyze(systemPrompt, textMessages);

      expect(result).toEqual({
        text: '{"score": 85}',
        model: 'gemini-2.5-pro',
        usage: { inputTokens: 150, outputTokens: 300 },
      });
    });

    it('should pass systemInstruction in config', async () => {
      mockGenerateContent.mockResolvedValueOnce(makeResponse('{}'));
      const provider = new GeminiProvider('free');
      await provider.analyze(systemPrompt, textMessages);

      expect(mockGenerateContent).toHaveBeenCalledWith(
        expect.objectContaining({
          config: expect.objectContaining({
            systemInstruction: systemPrompt,
          }),
        }),
      );
    });

    it('should pass maxOutputTokens based on tier', async () => {
      mockGenerateContent.mockResolvedValueOnce(makeResponse('{}'));
      const provider = new GeminiProvider('free');
      await provider.analyze(systemPrompt, textMessages);

      expect(mockGenerateContent).toHaveBeenCalledWith(
        expect.objectContaining({
          config: expect.objectContaining({
            maxOutputTokens: 4096,
          }),
        }),
      );
    });

    it('should translate multimodal messages to Gemini format', async () => {
      mockGenerateContent.mockResolvedValueOnce(makeResponse('{}'));
      const provider = new GeminiProvider('pro');
      await provider.analyze(systemPrompt, multimodalMessages);

      const callArgs = mockGenerateContent.mock.calls[0][0];
      const contents = callArgs.contents;
      expect(contents).toHaveLength(1);
      expect(contents[0].role).toBe('user');
      expect(contents[0].parts[0]).toEqual({
        inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' },
      });
      expect(contents[0].parts[1]).toEqual({ text: 'Review this screenshot.' });
    });

    it('should handle missing usageMetadata gracefully', async () => {
      mockGenerateContent.mockResolvedValueOnce({ text: 'result', usageMetadata: undefined });
      const provider = new GeminiProvider('free');
      const result = await provider.analyze(systemPrompt, textMessages);

      expect(result.usage).toEqual({ inputTokens: 0, outputTokens: 0 });
    });

    it('should handle null text response', async () => {
      mockGenerateContent.mockResolvedValueOnce({
        text: null,
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 },
      });
      const provider = new GeminiProvider('free');
      const result = await provider.analyze(systemPrompt, textMessages);

      expect(result.text).toBe('');
    });
  });

  describe('analyzeStream()', () => {
    function makeStreamChunks(
      chunks: Array<{ text?: string; usageMetadata?: Record<string, number> }>,
    ) {
      return (async function* () {
        for (const chunk of chunks) yield chunk;
      })();
    }

    it('should accumulate text from stream chunks', async () => {
      mockGenerateContentStream.mockResolvedValueOnce(
        makeStreamChunks([
          { text: '{"score' },
          { text: '": 90}' },
          { text: '', usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50 } },
        ]),
      );

      const provider = new GeminiProvider('pro');
      const deltas: string[] = [];
      const result = await provider.analyzeStream(systemPrompt, textMessages, (d) =>
        deltas.push(d),
      );

      expect(result.text).toBe('{"score": 90}');
      expect(deltas).toEqual(['{"score', '": 90}']);
      expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 50 });
    });

    it('should call onDelta for each non-empty chunk', async () => {
      mockGenerateContentStream.mockResolvedValueOnce(
        makeStreamChunks([{ text: 'a' }, { text: '' }, { text: 'b' }, { text: 'c' }]),
      );

      const provider = new GeminiProvider('free');
      const onDelta = vi.fn();
      await provider.analyzeStream(systemPrompt, textMessages, onDelta);

      expect(onDelta).toHaveBeenCalledTimes(3);
      expect(onDelta).toHaveBeenCalledWith('a');
      expect(onDelta).toHaveBeenCalledWith('b');
      expect(onDelta).toHaveBeenCalledWith('c');
    });

    it('should capture usage from last chunk with usageMetadata', async () => {
      mockGenerateContentStream.mockResolvedValueOnce(
        makeStreamChunks([
          { text: 'chunk1', usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 10 } },
          { text: 'chunk2', usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 25 } },
          { text: 'chunk3', usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 40 } },
        ]),
      );

      const provider = new GeminiProvider('pro');
      const result = await provider.analyzeStream(systemPrompt, textMessages, () => {});

      expect(result.usage).toEqual({ inputTokens: 50, outputTokens: 40 });
    });

    it('should return model name in response', async () => {
      mockGenerateContentStream.mockResolvedValueOnce(makeStreamChunks([{ text: 'done' }]));

      const provider = new GeminiProvider('team');
      const result = await provider.analyzeStream(systemPrompt, textMessages, () => {});

      expect(result.model).toBe('gemini-2.5-pro');
    });
  });

  describe('error handling', () => {
    it('should wrap 401 errors as auth errors', async () => {
      mockGenerateContent.mockRejectedValueOnce(new Error('401 UNAUTHENTICATED: bad api key'));
      const provider = new GeminiProvider('free');

      await expect(provider.analyze(systemPrompt, textMessages)).rejects.toThrow(
        'Gemini API key is invalid or missing',
      );
    });

    it('should wrap 429 errors as rate limit errors', async () => {
      mockGenerateContent.mockRejectedValueOnce(
        new Error('429 RESOURCE_EXHAUSTED: quota exceeded'),
      );
      const provider = new GeminiProvider('free');

      await expect(provider.analyze(systemPrompt, textMessages)).rejects.toThrow(
        'Gemini rate limit reached',
      );
    });

    it('should wrap 503 errors as overload errors', async () => {
      mockGenerateContent.mockRejectedValueOnce(new Error('503 UNAVAILABLE: service overloaded'));
      const provider = new GeminiProvider('free');

      await expect(provider.analyze(systemPrompt, textMessages)).rejects.toThrow(
        'Gemini API is temporarily overloaded',
      );
    });

    it('should wrap generic errors with Gemini prefix', async () => {
      mockGenerateContent.mockRejectedValueOnce(new Error('Something unexpected happened'));
      const provider = new GeminiProvider('free');

      await expect(provider.analyze(systemPrompt, textMessages)).rejects.toThrow(
        'Gemini API error: Something unexpected happened',
      );
    });

    it('should handle non-Error throws', async () => {
      mockGenerateContent.mockRejectedValueOnce('string error');
      const provider = new GeminiProvider('free');

      await expect(provider.analyze(systemPrompt, textMessages)).rejects.toThrow('string error');
    });

    it('should wrap stream errors the same way', async () => {
      mockGenerateContentStream.mockRejectedValueOnce(new Error('429 RESOURCE_EXHAUSTED'));
      const provider = new GeminiProvider('free');

      await expect(provider.analyzeStream(systemPrompt, textMessages, () => {})).rejects.toThrow(
        'Gemini rate limit reached',
      );
    });
  });

  describe('createGeminiProvider factory', () => {
    it('should return a GeminiProvider instance', () => {
      const provider = createGeminiProvider('pro');
      expect(provider).toBeInstanceOf(GeminiProvider);
    });
  });
});
