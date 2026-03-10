import { Request, Response, NextFunction } from 'express';
import { createHash } from 'crypto';
import { isDBConnected } from '../db/connection';
import { User } from '../db/models';
import { verifyToken } from '../services/jwt';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type UserTier = 'free' | 'pro' | 'team';

export interface AuthenticatedUser {
  id: string;
  tier: UserTier;
}

// Extend Express Request so downstream handlers can access `req.user`
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Hash a plaintext API key with SHA-256 and return the hex digest. */
export function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

// ---------------------------------------------------------------------------
// In-memory fallback (env var based, for dev/testing without MongoDB)
// ---------------------------------------------------------------------------

/**
 * VALID_API_KEYS env var: comma-separated `<key>:<tier>` entries.
 *   VALID_API_KEYS="sk-abc123:pro,sk-xyz789:free,sk-team1:team"
 *
 * Keys are stored as SHA-256 hashes in memory.
 */
function loadKeyMap(): Map<string, { id: string; tier: UserTier }> {
  const raw = process.env.VALID_API_KEYS ?? '';
  const map = new Map<string, { id: string; tier: UserTier }>();

  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;

    const [key, tierRaw] = trimmed.split(':');
    const tier = (['free', 'pro', 'team'].includes(tierRaw) ? tierRaw : 'free') as UserTier;

    const hashed = hashKey(key);
    const truncatedId = key.slice(0, 8) + '...';
    map.set(hashed, { id: truncatedId, tier });
  }
  return map;
}

let keyMap = loadKeyMap();

/** Re-build env key map (useful during testing) */
export function _reloadKeys(): void {
  keyMap = loadKeyMap();
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------

export function authMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Strategy 1: Bearer JWT token (from dashboard web app)
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7);
    try {
      const payload = verifyToken(token);
      if (payload.type !== 'access') {
        res.status(401).json({ error: 'Invalid token type. Use an access token.' });
        return;
      }
      req.user = { id: payload.userId, tier: payload.tier as UserTier };
      next();
      return;
    } catch {
      res.status(401).json({ error: 'Invalid or expired token.' });
      return;
    }
  }

  // Strategy 2: X-Api-Key header (from Figma plugin)
  const apiKey = req.headers['x-api-key'] as string | undefined;

  if (!apiKey) {
    res
      .status(401)
      .json({
        error: 'Missing authentication. Provide Authorization: Bearer <token> or X-Api-Key header.',
      });
    return;
  }

  const hashedApiKey = hashKey(apiKey);

  // Try MongoDB first, fall back to env-var map
  if (isDBConnected()) {
    User.findOne({ apiKeyHash: hashedApiKey, isActive: true })
      .lean()
      .then((dbUser) => {
        if (!dbUser) {
          // Fall back to env var map
          const envUser = keyMap.get(hashedApiKey);
          if (!envUser) {
            res.status(401).json({ error: 'Invalid API key.' });
            return;
          }
          req.user = envUser;
        } else {
          req.user = {
            id: dbUser._id.toString(),
            tier: dbUser.tier as UserTier,
          };
        }
        next();
      })
      .catch((err) => {
        console.error('[auth] DB lookup failed, using env fallback:', err.message);
        const envUser = keyMap.get(hashedApiKey);
        if (!envUser) {
          res.status(401).json({ error: 'Invalid API key.' });
          return;
        }
        req.user = envUser;
        next();
      });
  } else {
    // No DB — use env var map only
    const user = keyMap.get(hashedApiKey);
    if (!user) {
      res.status(401).json({ error: 'Invalid API key.' });
      return;
    }
    req.user = user;
    next();
  }
}
