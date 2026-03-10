import jwt from 'jsonwebtoken';
import { scrypt, randomBytes, timingSafeEqual } from 'crypto';
import { promisify } from 'util';

const scryptAsync = promisify(scrypt);

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-in-production';
const JWT_EXPIRES_IN = '7d';
const JWT_REFRESH_EXPIRES_IN = '30d';

// ---------------------------------------------------------------------------
// JWT
// ---------------------------------------------------------------------------

export interface JWTPayload {
  userId: string;
  tier: string;
  type: 'access' | 'refresh';
  tokenVersion?: number;
}

export function signAccessToken(userId: string, tier: string, tokenVersion?: number): string {
  return jwt.sign(
    { userId, tier, type: 'access', tokenVersion: tokenVersion ?? 0 } satisfies JWTPayload,
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN },
  );
}

export function signRefreshToken(userId: string, tier: string, tokenVersion?: number): string {
  return jwt.sign(
    { userId, tier, type: 'refresh', tokenVersion: tokenVersion ?? 0 } satisfies JWTPayload,
    JWT_SECRET,
    { expiresIn: JWT_REFRESH_EXPIRES_IN },
  );
}

export function verifyToken(token: string): JWTPayload {
  return jwt.verify(token, JWT_SECRET) as JWTPayload;
}

// ---------------------------------------------------------------------------
// Password hashing (scrypt — no native deps needed)
// ---------------------------------------------------------------------------

const SALT_LENGTH = 16;
const KEY_LENGTH = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH).toString('hex');
  const derivedKey = (await scryptAsync(password, salt, KEY_LENGTH)) as Buffer;
  return `${salt}:${derivedKey.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':');
  const derivedKey = (await scryptAsync(password, salt, KEY_LENGTH)) as Buffer;
  const storedKey = Buffer.from(hash, 'hex');
  return timingSafeEqual(derivedKey, storedKey);
}

// ---------------------------------------------------------------------------
// API key generation
// ---------------------------------------------------------------------------

export function generateApiKey(): string {
  return `sk-${randomBytes(24).toString('hex')}`;
}
