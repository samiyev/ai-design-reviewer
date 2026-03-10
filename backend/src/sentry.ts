import * as Sentry from '@sentry/node';

/**
 * Initialize Sentry error tracking.
 * No-op when SENTRY_DSN is not set (dev/test environments).
 */
export function initSentry(): void {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) {
    console.log('[sentry] SENTRY_DSN not set — error tracking disabled');
    return;
  }

  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV ?? 'development',
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.2 : 1.0,
    // Don't send PII by default
    sendDefaultPii: false,
  });

  console.log('[sentry] Error tracking initialized');
}

export { Sentry };
