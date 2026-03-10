// ---------------------------------------------------------------------------
// Server-side analytics event tracking
// ---------------------------------------------------------------------------
// MVP: in-memory buffer flushed to structured JSON logs (stdout).
// Later: swap `flush()` to POST events to PostHog/Mixpanel.

export type AnalyticsEvent =
  | 'user_registered'
  | 'user_logged_in'
  | 'analysis_started'
  | 'analysis_completed'
  | 'analysis_failed'
  | 'subscription_created'
  | 'subscription_cancelled'
  | 'api_key_rotated'
  | 'team_created'
  | 'team_member_joined'
  | 'team_member_left'
  | 'password_reset_requested'
  | 'password_reset_completed'
  | 'batch_analysis_started'
  | 'batch_analysis_completed'
  | 'batch_analysis_failed'
  | 'account_deleted'
  | 'password_changed'
  | 'email_verified'
  | 'user_logged_out_all';

interface EventEntry {
  event: AnalyticsEvent;
  userId?: string;
  properties: Record<string, unknown>;
  timestamp: string;
}

// ---------------------------------------------------------------------------
// Buffer + auto-flush
// ---------------------------------------------------------------------------

const FLUSH_INTERVAL_MS = 30_000; // 30 seconds
const MAX_BUFFER_SIZE = 100;

let buffer: EventEntry[] = [];
let flushTimer: ReturnType<typeof setInterval> | null = null;

function startFlushTimer(): void {
  if (flushTimer) return;
  flushTimer = setInterval(flush, FLUSH_INTERVAL_MS);
  // Don't prevent Node from exiting
  if (flushTimer && typeof flushTimer === 'object' && 'unref' in flushTimer) {
    flushTimer.unref();
  }
}

/** Flush buffered events to stdout as structured JSON. */
export function flush(): void {
  if (buffer.length === 0) return;

  const batch = buffer;
  buffer = [];

  // Structured log — one line per event for log aggregators (Datadog, Loki, etc.)
  for (const entry of batch) {
    console.log(
      JSON.stringify({
        _type: 'analytics',
        ...entry,
      }),
    );
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Track a product analytics event.
 *
 * Events are buffered and flushed periodically to stdout as structured JSON.
 * In production, replace `flush()` with an HTTP call to PostHog/Mixpanel.
 */
export function trackEvent(
  event: AnalyticsEvent,
  userId?: string,
  properties: Record<string, unknown> = {},
): void {
  buffer.push({
    event,
    userId,
    properties,
    timestamp: new Date().toISOString(),
  });

  startFlushTimer();

  // Auto-flush when buffer is full
  if (buffer.length >= MAX_BUFFER_SIZE) {
    flush();
  }
}

// ---------------------------------------------------------------------------
// Aggregate counters (for admin dashboard)
// ---------------------------------------------------------------------------

const counters = new Map<string, number>();

/** Increment a named counter (e.g. 'analysis_completed:2026-02'). */
export function incrementCounter(key: string, amount = 1): void {
  counters.set(key, (counters.get(key) ?? 0) + amount);
}

/** Get all counters. */
export function getCounters(): Record<string, number> {
  return Object.fromEntries(counters);
}

/** Reset counters (for tests). */
export function resetCounters(): void {
  counters.clear();
}

/** Reset buffer (for tests). */
export function resetBuffer(): void {
  buffer = [];
}

/** Get current buffer size (for tests). */
export function getBufferSize(): number {
  return buffer.length;
}
