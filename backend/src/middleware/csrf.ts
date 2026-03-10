import { Request, Response, NextFunction } from 'express';
import { randomBytes } from 'crypto';

// ---------------------------------------------------------------------------
// CSRF Protection — Double-Submit Cookie Pattern
// ---------------------------------------------------------------------------
// Enabled via CSRF_ENABLED=true env var. Only applies to state-changing methods
// (POST, PUT, PATCH, DELETE) on JWT-authenticated routes (Authorization header).
// API key routes are exempt (no cookies involved).
//
// Flow:
// 1. Server sets a random CSRF token in a cookie (csrf_token)
// 2. Client reads the cookie and sends it in X-CSRF-Token header
// 3. Server validates that cookie value === header value

const CSRF_COOKIE = 'csrf_token';
const CSRF_HEADER = 'x-csrf-token';
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Issue a CSRF token cookie if one doesn't exist.
 * Always runs — sets the cookie on every response.
 */
function ensureCsrfCookie(req: Request, res: Response): void {
  if (!req.cookies?.[CSRF_COOKIE]) {
    const token = randomBytes(32).toString('hex');
    res.cookie(CSRF_COOKIE, token, {
      httpOnly: false, // Client-side JS must read this cookie
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
    });
  }
}

/**
 * CSRF middleware — validates X-CSRF-Token header matches csrf_token cookie.
 * Only enabled when CSRF_ENABLED=true.
 * Only applies to state-changing methods with JWT auth (not API key auth).
 */
export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  // Disabled by default — opt-in via env var
  if (process.env.CSRF_ENABLED !== 'true') {
    next();
    return;
  }

  // Set/renew CSRF cookie
  ensureCsrfCookie(req, res);

  // Only check state-changing methods
  if (!STATE_CHANGING_METHODS.has(req.method)) {
    next();
    return;
  }

  // Skip CSRF for API key auth (stateless, no cookies)
  if (req.headers['x-api-key']) {
    next();
    return;
  }

  // Skip CSRF if no Authorization header (unauthenticated request)
  if (!req.headers.authorization) {
    next();
    return;
  }

  // Validate double-submit
  const cookieToken = req.cookies?.[CSRF_COOKIE];
  const headerToken = req.headers[CSRF_HEADER] as string | undefined;

  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    res.status(403).json({ error: 'CSRF token mismatch.' });
    return;
  }

  next();
}
