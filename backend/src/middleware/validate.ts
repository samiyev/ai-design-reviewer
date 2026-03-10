import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';

/**
 * Express middleware factory: validates req.body against a Zod schema.
 * Returns 400 with structured errors on failure, proceeds on success.
 */
export function validateBody(schema: z.ZodType) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const issues = result.error.issues ?? [];
      const errors = issues.map((issue) => ({
        field: (issue.path as (string | number)[]).join('.'),
        message: issue.message,
      }));
      res.status(400).json({ error: 'Validation failed.', details: errors });
      return;
    }
    // Replace body with parsed/coerced data
    req.body = result.data;
    next();
  };
}

/**
 * Express middleware factory: validates req.query against a Zod schema.
 * Coerces strings to numbers/booleans as defined by the schema.
 * Returns 400 with structured errors on failure, proceeds on success.
 */
export function validateQuery(schema: z.ZodType) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      const issues = result.error.issues ?? [];
      const errors = issues.map((issue) => ({
        field: (issue.path as (string | number)[]).join('.'),
        message: issue.message,
      }));
      res.status(400).json({ error: 'Invalid query parameters.', details: errors });
      return;
    }
    // Replace query with parsed/coerced data
    req.query = result.data as typeof req.query;
    next();
  };
}
