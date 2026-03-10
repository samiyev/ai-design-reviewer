import { describe, it, expect } from 'vitest';
import {
  isValidBase64,
  base64DecodedLength,
  validateBody,
  extractJSON,
  estimateCost,
  filterBySeverity,
} from '../../backend/src/routes/analyze';

// ---------------------------------------------------------------------------
// isValidBase64
// ---------------------------------------------------------------------------

describe('isValidBase64', () => {
  it('should accept valid base64 strings', () => {
    expect(isValidBase64('aGVsbG8=')).toBe(true);
    expect(isValidBase64('SGVsbG8gV29ybGQ=')).toBe(true);
    expect(isValidBase64('AAAA')).toBe(true);
  });

  it('should accept base64 with data-URI prefix', () => {
    expect(isValidBase64('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
  });

  it('should accept URL-safe base64 (- and _)', () => {
    expect(isValidBase64('abc-def_ghi')).toBe(true);
  });

  it('should accept empty string', () => {
    expect(isValidBase64('')).toBe(true);
  });

  it('should reject strings with invalid characters', () => {
    expect(isValidBase64('hello world!')).toBe(false); // space and !
    expect(isValidBase64('abc@def')).toBe(false);
    expect(isValidBase64('abc\ndef')).toBe(false); // newline
  });
});

// ---------------------------------------------------------------------------
// base64DecodedLength
// ---------------------------------------------------------------------------

describe('base64DecodedLength', () => {
  it('should calculate decoded size for padded base64', () => {
    // "hello" = "aGVsbG8=" (8 chars, 1 padding) => 5 bytes
    expect(base64DecodedLength('aGVsbG8=')).toBe(5);
  });

  it('should calculate decoded size for unpadded base64', () => {
    // "AAAA" (4 chars, 0 padding) => 3 bytes
    expect(base64DecodedLength('AAAA')).toBe(3);
  });

  it('should handle data-URI prefix', () => {
    const size = base64DecodedLength('data:image/png;base64,aGVsbG8=');
    expect(size).toBe(5);
  });

  it('should handle double padding', () => {
    // "AA==" (4 chars, 2 padding) => 1 byte
    expect(base64DecodedLength('AA==')).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// validateBody
// ---------------------------------------------------------------------------

describe('validateBody', () => {
  const validBody = {
    sceneGraph: { root: { id: '1', name: 'F', type: 'FRAME' } },
    screenshot: 'iVBORw0KGgo=',
  };

  it('should accept a valid minimal body', () => {
    const result = validateBody(validBody);
    expect(result.valid).toBe(true);
  });

  it('should reject null/undefined body', () => {
    expect(validateBody(null).valid).toBe(false);
    expect(validateBody(undefined).valid).toBe(false);
  });

  it('should reject non-object body', () => {
    expect(validateBody('string').valid).toBe(false);
    expect(validateBody(42).valid).toBe(false);
  });

  it('should reject missing sceneGraph', () => {
    const result = validateBody({ screenshot: 'aGVsbG8=' });
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toContain('sceneGraph');
    }
  });

  it('should reject missing screenshot', () => {
    const result = validateBody({ sceneGraph: { root: {} } });
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toContain('screenshot');
    }
  });

  it('should reject invalid base64 screenshot', () => {
    const result = validateBody({
      sceneGraph: { root: {} },
      screenshot: 'not valid base64!!!',
    });
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toContain('base64');
    }
  });

  it('should reject oversized scene graph (>5MB)', () => {
    const bigObject = { root: { data: 'x'.repeat(6_000_000) } };
    const result = validateBody({
      sceneGraph: bigObject,
      screenshot: 'aGVsbG8=',
    });
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.status).toBe(413);
      expect(result.error).toContain('too large');
    }
  });

  it('should reject oversized screenshot (>10MB decoded)', () => {
    // Create a base64 string that would decode to >10MB
    // 10MB = 10485760 bytes, base64 ratio is 4/3, so we need ~14MB of base64 chars
    const bigBase64 = 'A'.repeat(15_000_000);
    const result = validateBody({
      sceneGraph: { root: {} },
      screenshot: bigBase64,
    });
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.status).toBe(413);
      expect(result.error).toContain('too large');
    }
  });

  it('should accept valid categories', () => {
    const result = validateBody({
      ...validBody,
      categories: ['SPACING', 'ALIGNMENT'],
    });
    expect(result.valid).toBe(true);
  });

  it('should reject invalid categories', () => {
    const result = validateBody({
      ...validBody,
      categories: ['SPACING', 'INVALID_CATEGORY'],
    });
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toContain('INVALID_CATEGORY');
    }
  });

  it('should reject non-array categories', () => {
    const result = validateBody({
      ...validBody,
      categories: 'SPACING',
    });
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toContain('array');
    }
  });

  it('should accept body without categories (optional field)', () => {
    const result = validateBody(validBody);
    expect(result.valid).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// extractJSON
// ---------------------------------------------------------------------------

describe('extractJSON', () => {
  it('should parse clean JSON directly', () => {
    const input = '{"overallScore": 85, "issues": [], "summary": "Great"}';
    const result = extractJSON(input);
    expect(result).toEqual({ overallScore: 85, issues: [], summary: 'Great' });
  });

  it('should extract JSON from markdown code fences', () => {
    const input = 'Here is my review:\n```json\n{"overallScore": 72}\n```\nDone.';
    const result = extractJSON(input);
    expect(result).toEqual({ overallScore: 72 });
  });

  it('should extract JSON from plain code fences (no language tag)', () => {
    const input = '```\n{"score": 90}\n```';
    const result = extractJSON(input);
    expect(result).toEqual({ score: 90 });
  });

  it('should extract JSON by finding first { and last }', () => {
    const input = 'Some preamble text {"value": 42} some trailing text';
    const result = extractJSON(input);
    expect(result).toEqual({ value: 42 });
  });

  it('should handle nested braces correctly', () => {
    const input = 'Text {"a": {"b": 1}, "c": [{"d": 2}]} more text';
    const result = extractJSON(input);
    expect(result).toEqual({ a: { b: 1 }, c: [{ d: 2 }] });
  });

  it('should return null for completely invalid input', () => {
    expect(extractJSON('no json here at all')).toBeNull();
    expect(extractJSON('')).toBeNull();
    expect(extractJSON('{ broken json')).toBeNull();
  });

  it('should handle JSON with newlines and whitespace', () => {
    const input = `{
      "overallScore": 65,
      "issues": [],
      "summary": "Needs work"
    }`;
    const result = extractJSON(input) as any;
    expect(result.overallScore).toBe(65);
    expect(result.summary).toBe('Needs work');
  });
});

// ---------------------------------------------------------------------------
// estimateCost
// ---------------------------------------------------------------------------

describe('estimateCost', () => {
  it('should calculate cost for Haiku model', () => {
    const cost = estimateCost('claude-haiku-4-5-20250514', 10000, 5000);
    // Input: 10000 / 1M * 0.80 = 0.008
    // Output: 5000 / 1M * 4.00 = 0.02
    // Total: 0.028
    expect(cost).toBeCloseTo(0.028, 5);
  });

  it('should calculate cost for Sonnet model', () => {
    const cost = estimateCost('claude-sonnet-4-5-20250514', 10000, 5000);
    // Input: 10000 / 1M * 3.00 = 0.03
    // Output: 5000 / 1M * 15.00 = 0.075
    // Total: 0.105
    expect(cost).toBeCloseTo(0.105, 5);
  });

  it('should use Sonnet pricing as fallback for unknown models', () => {
    const cost = estimateCost('some-unknown-model', 1_000_000, 0);
    // Input: 1M / 1M * 3.00 = 3.00
    expect(cost).toBeCloseTo(3.0, 5);
  });

  it('should return 0 for zero tokens', () => {
    expect(estimateCost('claude-haiku-4-5-20250514', 0, 0)).toBe(0);
  });

  it('should scale linearly with token count', () => {
    const cost1 = estimateCost('claude-sonnet-4-5-20250514', 100000, 10000);
    const cost2 = estimateCost('claude-sonnet-4-5-20250514', 200000, 20000);
    expect(cost2).toBeCloseTo(cost1 * 2, 5);
  });
});

// ---------------------------------------------------------------------------
// filterBySeverity
// ---------------------------------------------------------------------------

describe('filterBySeverity', () => {
  const issues = [
    { severity: 'CRITICAL', title: 'Critical issue' },
    { severity: 'WARNING', title: 'Warning issue' },
    { severity: 'INFO', title: 'Info issue' },
  ];

  it('should return all issues when threshold is ALL', () => {
    expect(filterBySeverity(issues, 'ALL')).toHaveLength(3);
  });

  it('should return all issues when threshold is undefined', () => {
    expect(filterBySeverity(issues, undefined)).toHaveLength(3);
  });

  it('should filter to WARNING and above with WARNING_UP', () => {
    const result = filterBySeverity(issues, 'WARNING_UP');
    expect(result).toHaveLength(2);
    expect(result.map((i) => i.severity)).toEqual(['CRITICAL', 'WARNING']);
  });

  it('should filter to CRITICAL only with CRITICAL_ONLY', () => {
    const result = filterBySeverity(issues, 'CRITICAL_ONLY');
    expect(result).toHaveLength(1);
    expect(result[0].severity).toBe('CRITICAL');
  });

  it('should handle empty array', () => {
    expect(filterBySeverity([], 'CRITICAL_ONLY')).toHaveLength(0);
  });

  it('should handle issues without severity field', () => {
    const noSev = [{ title: 'no severity' }, { severity: 'CRITICAL', title: 'crit' }];
    expect(filterBySeverity(noSev, 'WARNING_UP')).toHaveLength(1);
  });
});
