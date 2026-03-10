import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';

/**
 * Middleware that assigns a unique request ID to every incoming request.
 *
 * - If the client sends an `X-Request-Id` header, we reuse it (for tracing across services).
 * - Otherwise, we generate a new UUID v4.
 * - The ID is set on `req.requestId` and echoed back in the `X-Request-Id` response header.
 */

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const id = (req.headers['x-request-id'] as string) || uuidv4();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}
