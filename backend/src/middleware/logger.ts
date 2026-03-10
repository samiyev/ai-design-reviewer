import { Request, Response, NextFunction } from 'express';

/**
 * Request logging middleware.
 *
 * Emits a single structured JSON log line per request containing:
 *   method, path, statusCode, responseTimeMs, userId, tier
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const startMs = Date.now();

  // Hook into the response finish event so we can capture the final status code
  res.on('finish', () => {
    const entry = {
      timestamp: new Date().toISOString(),
      requestId: req.requestId ?? null,
      method: req.method,
      path: req.originalUrl || req.url,
      statusCode: res.statusCode,
      responseTimeMs: Date.now() - startMs,
      userId: req.user?.id ?? null,
      tier: req.user?.tier ?? null,
    };

    console.log(JSON.stringify(entry));
  });

  next();
}
