import { Request, Response, NextFunction } from 'express';

// ---------------------------------------------------------------------------
// Idempotency Key Middleware
// ---------------------------------------------------------------------------
// Prevents duplicate processing of POST requests when the client sends
// an Idempotency-Key header. Caches responses for 5 minutes.
//
// Flow:
// 1. Client sends POST with Idempotency-Key: <unique-key>
// 2. If key is new: process request, cache response, return result
// 3. If key already seen: return cached response immediately

interface CachedResponse {
  statusCode: number;
  body: unknown;
  createdAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_CACHE_SIZE = 1000;
const cache = new Map<string, CachedResponse>();

// Periodic cleanup of expired entries
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of cache) {
    if (now - entry.createdAt > CACHE_TTL_MS) {
      cache.delete(key);
    }
  }
}, 60_000).unref();

/**
 * Idempotency middleware — caches responses by Idempotency-Key header.
 * Only applies to POST requests with the header present.
 */
export function idempotencyCheck(req: Request, res: Response, next: NextFunction): void {
  if (req.method !== 'POST') {
    next();
    return;
  }

  const idempotencyKey = req.headers['idempotency-key'] as string | undefined;
  if (!idempotencyKey) {
    next();
    return;
  }

  // Scope key per user to prevent cross-user collisions
  const userId = req.user?.id ?? 'anon';
  const cacheKey = `${userId}:${idempotencyKey}`;

  // Check cache
  const cached = cache.get(cacheKey);
  if (cached) {
    if (Date.now() - cached.createdAt <= CACHE_TTL_MS) {
      res.status(cached.statusCode).json(cached.body);
      return;
    }
    // Expired — delete and proceed
    cache.delete(cacheKey);
  }

  // Intercept res.json to capture the response
  const originalJson = res.json.bind(res);
  res.json = (body: unknown) => {
    // Evict oldest entries if cache is full
    if (cache.size >= MAX_CACHE_SIZE) {
      const firstKey = cache.keys().next().value;
      if (firstKey) cache.delete(firstKey);
    }

    cache.set(cacheKey, {
      statusCode: res.statusCode,
      body,
      createdAt: Date.now(),
    });

    return originalJson(body);
  };

  next();
}

/** Get cache size (for tests). */
export function getIdempotencyCacheSize(): number {
  return cache.size;
}
