/**
 * Tests for auth-related utilities: JWT, password hashing, API key generation.
 *
 * Note: Route-level tests (register/login/refresh) require MongoDB and are
 * covered by integration tests. These tests focus on the cryptographic and
 * JWT primitives used by those routes.
 */
import { describe, it, expect } from 'vitest';
import {
  signAccessToken,
  signRefreshToken,
  verifyToken,
  hashPassword,
  verifyPassword,
  generateApiKey,
} from '../../backend/src/services/jwt';
import { hashKey } from '../../backend/src/middleware/auth';

// ---------------------------------------------------------------------------
// JWT tests
// ---------------------------------------------------------------------------

describe('JWT Tokens', () => {
  it('should sign and verify an access token', () => {
    const token = signAccessToken('user-123', 'pro');
    const payload = verifyToken(token);

    expect(payload.userId).toBe('user-123');
    expect(payload.tier).toBe('pro');
    expect(payload.type).toBe('access');
  });

  it('should sign and verify a refresh token', () => {
    const token = signRefreshToken('user-456', 'free');
    const payload = verifyToken(token);

    expect(payload.userId).toBe('user-456');
    expect(payload.tier).toBe('free');
    expect(payload.type).toBe('refresh');
  });

  it('should reject tampered tokens', () => {
    const token = signAccessToken('user-123', 'pro');
    const tampered = token.slice(0, -3) + 'abc'; // corrupt signature

    expect(() => verifyToken(tampered)).toThrow();
  });

  it('should produce different tokens for different users', () => {
    const t1 = signAccessToken('user-1', 'pro');
    const t2 = signAccessToken('user-2', 'pro');

    expect(t1).not.toBe(t2);
  });

  it('should produce different access and refresh tokens', () => {
    const access = signAccessToken('user-1', 'pro');
    const refresh = signRefreshToken('user-1', 'pro');

    expect(access).not.toBe(refresh);

    const accessPayload = verifyToken(access);
    const refreshPayload = verifyToken(refresh);
    expect(accessPayload.type).toBe('access');
    expect(refreshPayload.type).toBe('refresh');
  });

  it('should encode tier in token payload', () => {
    for (const tier of ['free', 'pro', 'team']) {
      const token = signAccessToken('user-1', tier);
      const payload = verifyToken(token);
      expect(payload.tier).toBe(tier);
    }
  });
});

// ---------------------------------------------------------------------------
// Password hashing
// ---------------------------------------------------------------------------

describe('Password Hashing', () => {
  it('should hash and verify a password', async () => {
    const hash = await hashPassword('my-secure-password');
    const valid = await verifyPassword('my-secure-password', hash);

    expect(valid).toBe(true);
  });

  it('should reject wrong passwords', async () => {
    const hash = await hashPassword('correct-password');
    const valid = await verifyPassword('wrong-password', hash);

    expect(valid).toBe(false);
  });

  it('should produce different hashes for the same password (salt)', async () => {
    const h1 = await hashPassword('same-password');
    const h2 = await hashPassword('same-password');

    expect(h1).not.toBe(h2); // Different salts
  });

  it('should produce hash in format salt:derivedKey', async () => {
    const hash = await hashPassword('test-password');
    const parts = hash.split(':');

    expect(parts).toHaveLength(2);
    expect(parts[0]).toHaveLength(32); // 16 bytes hex = 32 chars
    expect(parts[1]).toHaveLength(128); // 64 bytes hex = 128 chars
  });

  it('should handle unicode passwords', async () => {
    const hash = await hashPassword('пароль-с-юникодом-🔐');
    const valid = await verifyPassword('пароль-с-юникодом-🔐', hash);

    expect(valid).toBe(true);
  });

  it('should handle empty string password', async () => {
    const hash = await hashPassword('');
    const valid = await verifyPassword('', hash);

    expect(valid).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// API key generation
// ---------------------------------------------------------------------------

describe('API Key Generation', () => {
  it('should generate keys with sk- prefix', () => {
    const key = generateApiKey();
    expect(key.startsWith('sk-')).toBe(true);
  });

  it('should generate keys of correct length (sk- + 48 hex chars)', () => {
    const key = generateApiKey();
    expect(key).toHaveLength(3 + 48); // "sk-" + 24 bytes hex
  });

  it('should generate unique keys', () => {
    const keys = new Set(Array.from({ length: 100 }, () => generateApiKey()));
    expect(keys.size).toBe(100);
  });

  it('should generate keys with valid hex characters', () => {
    const key = generateApiKey();
    const hexPart = key.slice(3);
    expect(/^[0-9a-f]+$/.test(hexPart)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Key hashing (SHA-256)
// ---------------------------------------------------------------------------

describe('API Key Hashing', () => {
  it('should hash a key deterministically', () => {
    const h1 = hashKey('test-key');
    const h2 = hashKey('test-key');

    expect(h1).toBe(h2);
  });

  it('should produce different hashes for different keys', () => {
    const h1 = hashKey('key-1');
    const h2 = hashKey('key-2');

    expect(h1).not.toBe(h2);
  });

  it('should produce 64-char hex digest (SHA-256)', () => {
    const hash = hashKey('any-key');
    expect(hash).toHaveLength(64);
    expect(/^[0-9a-f]+$/.test(hash)).toBe(true);
  });
});
