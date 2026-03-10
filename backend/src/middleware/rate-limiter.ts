import rateLimit from 'express-rate-limit';
import { Request, Response } from 'express';
import type { UserTier } from './auth';

// ---------------------------------------------------------------------------
// Per-tier rate limits (requests per hour)
// ---------------------------------------------------------------------------

const TIER_LIMITS: Record<UserTier, number> = {
  free: parseInt(process.env.RATE_LIMIT_FREE ?? '5', 10) || 5,
  pro: parseInt(process.env.RATE_LIMIT_PRO ?? '60', 10) || 60,
  team: parseInt(process.env.RATE_LIMIT_TEAM ?? '200', 10) || 200,
};

const WINDOW_MS =
  parseInt(process.env.RATE_LIMIT_WINDOW_MS ?? String(60 * 60 * 1000), 10) || 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Global IP-based rate limiter (defense-in-depth)
// ---------------------------------------------------------------------------
// Applied BEFORE authentication to prevent brute-force key guessing.
// Generous limit: 30 requests per 15 minutes per IP.

const IP_WINDOW_MS =
  parseInt(process.env.IP_RATE_LIMIT_WINDOW_MS ?? String(15 * 60 * 1000), 10) || 15 * 60 * 1000;
const IP_MAX_REQUESTS = parseInt(process.env.IP_RATE_LIMIT_MAX ?? '30', 10) || 30;

export const ipRateLimiter = rateLimit({
  windowMs: IP_WINDOW_MS,
  max: IP_MAX_REQUESTS,
  keyGenerator: (req: Request): string => req.ip ?? 'unknown',
  standardHeaders: true, // IETF RateLimit-* headers
  legacyHeaders: true, // X-RateLimit-* headers for legacy clients
  handler: (_req: Request, res: Response): void => {
    res.status(429).json({
      error: 'Too many requests',
      message: 'Too many requests from this IP. Please try again later.',
    });
  },
});

// ---------------------------------------------------------------------------
// Per-user tier rate limiter (after authentication)
// ---------------------------------------------------------------------------

export const tierRateLimiter = rateLimit({
  windowMs: WINDOW_MS,

  // Dynamic max based on the authenticated user's tier
  max: (req: Request): number => {
    const tier: UserTier = req.user?.tier ?? 'free';
    return TIER_LIMITS[tier];
  },

  // Key on the authenticated user id (set by auth middleware)
  keyGenerator: (req: Request): string => {
    return req.user?.id ?? req.ip ?? 'anonymous';
  },

  standardHeaders: true, // IETF RateLimit-* headers
  legacyHeaders: true, // X-RateLimit-* headers for legacy clients

  handler: (_req: Request, res: Response): void => {
    const tier = _req.user?.tier ?? 'free';
    res.status(429).json({
      error: 'Rate limit exceeded',
      message: `Your "${tier}" tier allows ${TIER_LIMITS[tier]} requests per hour. Please wait or upgrade your plan.`,
      retryAfter: Math.ceil(WINDOW_MS / 1000),
    });
  },
});
