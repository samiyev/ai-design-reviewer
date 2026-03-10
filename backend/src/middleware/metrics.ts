import { Request, Response, NextFunction } from 'express';

// ---------------------------------------------------------------------------
// In-memory metrics collector
// ---------------------------------------------------------------------------
// Keeps a circular buffer of the last MAX_SAMPLES latencies per route group.
// Exposes percentiles (p50, p95, p99) via getMetrics().

const MAX_SAMPLES = 1000;

interface RouteMetrics {
  latencies: number[];
  writeIndex: number;
  totalRequests: number;
  totalErrors: number; // status >= 500
}

const store = new Map<string, RouteMetrics>();

function getOrCreate(key: string): RouteMetrics {
  let m = store.get(key);
  if (!m) {
    m = { latencies: [], writeIndex: 0, totalRequests: 0, totalErrors: 0 };
    store.set(key, m);
  }
  return m;
}

function record(key: string, latencyMs: number, statusCode: number): void {
  const m = getOrCreate(key);
  m.totalRequests++;
  if (statusCode >= 500) m.totalErrors++;

  if (m.latencies.length < MAX_SAMPLES) {
    m.latencies.push(latencyMs);
  } else {
    m.latencies[m.writeIndex] = latencyMs;
  }
  m.writeIndex = (m.writeIndex + 1) % MAX_SAMPLES;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, idx)];
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Express middleware that records latency per route group. */
export function metricsCollector(req: Request, res: Response, next: NextFunction): void {
  const startMs = Date.now();

  res.on('finish', () => {
    const latencyMs = Date.now() - startMs;
    // Group by method + first two path segments: "POST /api/v1/analyze" → "POST /api/v1/analyze"
    const key = `${req.method} ${req.route?.path ? req.baseUrl + req.route.path : req.originalUrl}`;
    record(key, latencyMs, res.statusCode);
  });

  next();
}

export interface EndpointMetrics {
  totalRequests: number;
  totalErrors: number;
  p50: number;
  p95: number;
  p99: number;
}

/** Get metrics summary for all tracked endpoints. */
export function getMetrics(): Record<string, EndpointMetrics> {
  const result: Record<string, EndpointMetrics> = {};

  for (const [key, m] of store) {
    const sorted = [...m.latencies].sort((a, b) => a - b);
    result[key] = {
      totalRequests: m.totalRequests,
      totalErrors: m.totalErrors,
      p50: Math.round(percentile(sorted, 50)),
      p95: Math.round(percentile(sorted, 95)),
      p99: Math.round(percentile(sorted, 99)),
    };
  }

  return result;
}

/** Reset all metrics (useful for tests). */
export function resetMetrics(): void {
  store.clear();
}
