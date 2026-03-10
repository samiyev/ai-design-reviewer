import { Request, Response, NextFunction } from 'express';

// ---------------------------------------------------------------------------
// Request Timeout Middleware
// ---------------------------------------------------------------------------
// Sets per-request timeouts to prevent hung connections.
// Sends 504 Gateway Timeout if the handler doesn't respond in time.

const DEFAULT_TIMEOUT_MS = parseInt(process.env.REQUEST_TIMEOUT_MS ?? '30000', 10) || 30_000;
const LONG_TIMEOUT_MS = parseInt(process.env.REQUEST_TIMEOUT_LONG_MS ?? '120000', 10) || 120_000;

/**
 * Create a request timeout middleware with the specified timeout.
 */
function createTimeout(timeoutMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    // Skip for SSE/streaming responses (they are long-lived by design)
    if (req.headers.accept === 'text/event-stream') {
      next();
      return;
    }

    const timer = setTimeout(() => {
      if (!res.headersSent) {
        res.status(504).json({
          error: 'Request timeout',
          message: `Request did not complete within ${timeoutMs / 1000}s.`,
        });
      }
    }, timeoutMs);

    // Clear timeout when response finishes
    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));

    next();
  };
}

/** Default timeout (30s) for most routes. */
export const requestTimeout = createTimeout(DEFAULT_TIMEOUT_MS);

/** Extended timeout (120s) for AI analysis and batch routes. */
export const longRequestTimeout = createTimeout(LONG_TIMEOUT_MS);
