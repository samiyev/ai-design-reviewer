// Sentry must be initialized before other imports to instrument them
import { initSentry, Sentry } from './sentry';
initSentry();

import express from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { connectDB } from './db/connection';
import { analyzeRouter } from './routes/analyze';
import { healthRouter } from './routes/health';
import { authRouter } from './routes/auth';
import { billingRouter } from './routes/billing';
import { meRouter } from './routes/me';
import { teamsRouter } from './routes/teams';
import { adminRouter } from './routes/admin';
import { reviewsRouter } from './routes/reviews';
import { openapiRouter } from './routes/openapi';
import { batchRouter } from './routes/batch';
import { waitlistRouter } from './routes/waitlist';
import { requestLogger } from './middleware/logger';
import { ipRateLimiter } from './middleware/rate-limiter';
import { metricsCollector } from './middleware/metrics';
import { requestIdMiddleware } from './middleware/request-id';
import { csrfProtection } from './middleware/csrf';
import { getActiveProviderName } from './services/ai-provider-factory';
import { requestTimeout, longRequestTimeout } from './middleware/timeout';
import { idempotencyCheck } from './middleware/idempotency';
import { disconnectDB } from './db/connection';
import { flush as flushAnalytics } from './services/analytics';
import { startCronJobs, stopCronJobs } from './services/cron';

const app = express();
const PORT = parseInt(process.env.PORT || '3001', 10);

// ---------------------------------------------------------------------------
// CORS origin configuration
// ---------------------------------------------------------------------------
function getCorsOrigin(): cors.CorsOptions['origin'] {
  if (process.env.NODE_ENV !== 'production') {
    return '*';
  }

  const raw = process.env.ALLOWED_ORIGINS;
  if (!raw) {
    // If no origins are configured in production, deny all cross-origin requests
    return false;
  }

  const allowed = raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return (origin, callback) => {
    // Allow requests with no origin (e.g. server-to-server, curl)
    if (!origin || allowed.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  };
}

// ---------------------------------------------------------------------------
// Global middleware
// ---------------------------------------------------------------------------
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        scriptSrc: ["'none'"],
        styleSrc: ["'none'"],
        imgSrc: ["'none'"],
        connectSrc: ["'self'"],
        fontSrc: ["'none'"],
        objectSrc: ["'none'"],
        mediaSrc: ["'none'"],
        frameSrc: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: true,
    crossOriginOpenerPolicy: true,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
  }),
);
app.use(compression()); // gzip responses
app.use(
  cors({
    origin: getCorsOrigin(),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Api-Key', 'X-Request-Id', 'X-CSRF-Token', 'Authorization'],
  }),
);

// Request ID — assigned early so all downstream middleware/routes can use it
app.use(requestIdMiddleware);

// Lemon Squeezy webhook needs raw body for HMAC signature verification — mount BEFORE json parser
app.use('/api/v1/billing/webhook', express.raw({ type: 'application/json' }));

// Per-route body size limits: /analyze and /batch need 10MB for screenshots,
// all other endpoints get a strict 100KB limit to prevent abuse.
const strictJsonParser = express.json({ limit: '100kb' });
const largeJsonParser = express.json({ limit: '10mb' });

app.use('/api/v1/analyze', largeJsonParser);
app.use('/api/v1/batch', largeJsonParser);
app.use(strictJsonParser);

// Cookie parser — required for CSRF double-submit cookie validation
app.use(cookieParser());

// CSRF protection — opt-in via CSRF_ENABLED=true, applies to JWT-authed state-changing requests
app.use(csrfProtection);

// Request logging — must come before routes so it captures every request
app.use(requestLogger);

// Metrics collection — latency per endpoint
app.use(metricsCollector);

// Global IP-based rate limiter — before auth, catches brute-force attempts
app.use('/api/v1/analyze', ipRateLimiter);

// Request timeouts — long timeout for AI routes, default for everything else
app.use('/api/v1/analyze', longRequestTimeout);
app.use('/api/v1/batch', longRequestTimeout);
app.use(requestTimeout);

// Idempotency — prevents duplicate processing of POST requests
app.use('/api/v1/analyze', idempotencyCheck);
app.use('/api/v1/batch', idempotencyCheck);

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
app.use('/api/v1', healthRouter);
app.use('/api/v1', analyzeRouter);
app.use('/api/v1', authRouter);
app.use('/api/v1', billingRouter);
app.use('/api/v1', meRouter);
app.use('/api/v1', teamsRouter);
app.use('/api/v1', adminRouter);
app.use('/api/v1', reviewsRouter);
app.use('/api/v1', openapiRouter);
app.use('/api/v1', batchRouter);
app.use('/api/v1', waitlistRouter);

// ---------------------------------------------------------------------------
// 404 fallback
// ---------------------------------------------------------------------------
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ---------------------------------------------------------------------------
// Sentry error handler — must be before custom error handler
// ---------------------------------------------------------------------------
Sentry.setupExpressErrorHandler(app);

// ---------------------------------------------------------------------------
// Global error handler
// ---------------------------------------------------------------------------
app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction, // eslint-disable-line @typescript-eslint/no-unused-vars
  ) => {
    console.error('[unhandled error]', err);

    const isProduction = process.env.NODE_ENV === 'production';

    res.status(500).json({
      error: 'Internal server error',
      message: isProduction ? undefined : err.message,
      stack: isProduction ? undefined : err.stack,
    });
  },
);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
function validateEnv(): void {
  const isProduction = process.env.NODE_ENV === 'production';
  const warnings: string[] = [];
  const errors: string[] = [];

  const aiProvider = getActiveProviderName();
  if (isProduction) {
    if (aiProvider === 'claude' && !process.env.ANTHROPIC_API_KEY) {
      errors.push('ANTHROPIC_API_KEY is required when using Claude provider');
    }
    if (aiProvider === 'gemini' && !process.env.GEMINI_API_KEY) {
      errors.push('GEMINI_API_KEY is required when using Gemini provider');
    }
  }
  if (isProduction && !process.env.ALLOWED_ORIGINS) {
    warnings.push('ALLOWED_ORIGINS not set — all cross-origin requests will be denied');
  }
  if (!process.env.VALID_API_KEYS) {
    warnings.push('VALID_API_KEYS not set — API key auth will only work with MongoDB');
  }
  if (isProduction && !process.env.SENTRY_DSN) {
    warnings.push('SENTRY_DSN not set — error tracking disabled');
  }

  for (const w of warnings) console.warn(`[env] WARNING: ${w}`);
  if (errors.length > 0) {
    for (const e of errors) console.error(`[env] FATAL: ${e}`);
    process.exit(1);
  }

  console.log(
    `[env] NODE_ENV=${process.env.NODE_ENV ?? 'development'} PORT=${PORT} DB=${process.env.MONGODB_URI ? 'mongodb' : 'in-memory'} AI_PROVIDER=${aiProvider}`,
  );
}

async function start() {
  validateEnv();

  // Connect to MongoDB (gracefully falls back to in-memory if unavailable)
  await connectDB();

  // Start background cron jobs (webhook retries, weekly digests)
  startCronJobs();

  const server = app.listen(PORT, () => {
    console.log(`AI Design Reviewer backend listening on port ${PORT}`);
  });

  // ---------------------------------------------------------------------------
  // Graceful shutdown — critical for zero-downtime deploys (Railway, Docker, K8s)
  // ---------------------------------------------------------------------------
  function shutdown(signal: string) {
    console.log(`[shutdown] ${signal} received — closing server...`);

    server.close(() => {
      console.log('[shutdown] HTTP server closed');

      // Stop cron jobs
      stopCronJobs();

      // Flush buffered analytics events
      flushAnalytics();

      // Disconnect MongoDB
      disconnectDB()
        .then(() => {
          console.log('[shutdown] MongoDB disconnected');
          process.exit(0);
        })
        .catch((err) => {
          console.error('[shutdown] MongoDB disconnect failed:', err);
          process.exit(1);
        });
    });

    // Force exit after 10 seconds if graceful shutdown stalls
    setTimeout(() => {
      console.error('[shutdown] Forced exit after 10s timeout');
      process.exit(1);
    }, 10_000).unref();
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  console.error('[startup] Fatal error:', err);
  process.exit(1);
});

export default app;
