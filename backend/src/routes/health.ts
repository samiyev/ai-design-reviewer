import { Router } from 'express';
import { isDBConnected } from '../db/connection';
import { getMetrics } from '../middleware/metrics';
import { getCronHealth } from '../services/cron';
import { aiCircuitBreaker } from '../services/circuit-breaker';
import { getActiveProviderName } from '../services/ai-provider-factory';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  const mem = process.memoryUsage();

  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: Math.round(process.uptime()),
    version: process.env.npm_package_version ?? '0.1.0',
    db: isDBConnected() ? 'connected' : 'disconnected',
    memory: {
      rss: Math.round(mem.rss / 1024 / 1024), // MB
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
      heapTotal: Math.round(mem.heapTotal / 1024 / 1024),
    },
    metrics: getMetrics(),
  });
});

// ---------------------------------------------------------------------------
// GET /health/deep — Deep health check for monitoring services
// ---------------------------------------------------------------------------
// Returns HTTP 200 only when ALL critical services are healthy.
// Monitoring tools (UptimeRobot, Better Uptime, Datadog) can alert on non-200.

healthRouter.get('/health/deep', async (_req, res) => {
  const checks: Record<
    string,
    { status: 'ok' | 'degraded' | 'down'; latencyMs?: number; details?: string }
  > = {};
  let allHealthy = true;

  // Check 1: Database connectivity
  const dbStart = Date.now();
  const dbConnected = isDBConnected();
  checks.database = {
    status: dbConnected ? 'ok' : 'down',
    latencyMs: Date.now() - dbStart,
  };
  if (!dbConnected) allHealthy = false;

  // Check 2: Memory pressure (heap > 90% = degraded, > 95% = down)
  const mem = process.memoryUsage();
  const heapUsedPercent = (mem.heapUsed / mem.heapTotal) * 100;
  checks.memory = {
    status: heapUsedPercent > 95 ? 'down' : heapUsedPercent > 90 ? 'degraded' : 'ok',
    details: `${Math.round(heapUsedPercent)}% heap used (${Math.round(mem.heapUsed / 1024 / 1024)}MB / ${Math.round(mem.heapTotal / 1024 / 1024)}MB)`,
  };
  if (checks.memory.status === 'down') allHealthy = false;

  // Check 3: Event loop responsiveness (> 100ms = degraded, > 500ms = down)
  const loopStart = Date.now();
  await new Promise((resolve) => setImmediate(resolve));
  const loopLatency = Date.now() - loopStart;
  checks.eventLoop = {
    status: loopLatency > 500 ? 'down' : loopLatency > 100 ? 'degraded' : 'ok',
    latencyMs: loopLatency,
  };
  if (checks.eventLoop.status === 'down') allHealthy = false;

  // Check 4: AI provider API key configured
  const providerName = getActiveProviderName();
  const hasProviderKey =
    providerName === 'gemini' ? !!process.env.GEMINI_API_KEY : !!process.env.ANTHROPIC_API_KEY;
  checks.aiProvider = {
    status: hasProviderKey ? 'ok' : 'degraded',
    details: hasProviderKey
      ? `${providerName} configured`
      : `${providerName} API key not configured (analysis will fail)`,
  };

  // Check 5: Cron job health (stale or repeated failures = degraded)
  const cronHealth = getCronHealth();
  checks.cron = {
    status: cronHealth.status,
    details: JSON.stringify(cronHealth.jobs),
  };

  // Check 6: AI provider circuit breaker
  const cbHealth = aiCircuitBreaker.getHealth();
  checks.circuitBreaker = {
    status:
      cbHealth.state === 'CLOSED' ? 'ok' : cbHealth.state === 'HALF_OPEN' ? 'degraded' : 'down',
    details: `state=${cbHealth.state}, failures=${cbHealth.recentFailures}${cbHealth.lastOpenedAt ? `, lastOpened=${cbHealth.lastOpenedAt}` : ''}`,
  };
  if (cbHealth.state === 'OPEN') allHealthy = false;

  const overallStatus = allHealthy ? 'healthy' : 'unhealthy';

  res.status(allHealthy ? 200 : 503).json({
    status: overallStatus,
    timestamp: new Date().toISOString(),
    uptime: Math.round(process.uptime()),
    checks,
  });
});
