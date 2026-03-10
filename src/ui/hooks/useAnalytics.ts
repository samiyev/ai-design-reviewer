import { useCallback, useRef } from 'react';

// ---------------------------------------------------------------------------
// Client-side analytics for the Figma plugin UI
// ---------------------------------------------------------------------------
// Lightweight event tracker that batches events and sends them to the backend.
// In development, events are logged to console. In production, they can be
// forwarded to PostHog/Mixpanel via a backend proxy endpoint.

type AnalyticsEvent =
  | 'plugin_opened'
  | 'analysis_started'
  | 'analysis_completed'
  | 'issue_focused'
  | 'issue_expanded'
  | 'annotation_created'
  | 'annotation_cleared'
  | 'report_exported'
  | 'category_toggled'
  | 'settings_opened'
  | 'history_opened'
  | 'onboarding_completed'
  | 'onboarding_skipped';

interface EventEntry {
  event: AnalyticsEvent;
  properties: Record<string, unknown>;
  timestamp: number;
}

const FLUSH_INTERVAL_MS = 30_000;
const MAX_BUFFER_SIZE = 50;

/**
 * Hook that provides a `track()` function for UI analytics.
 * Events are buffered and flushed periodically or when the buffer fills.
 */
export function useAnalytics(userTier: string) {
  const bufferRef = useRef<EventEntry[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    if (bufferRef.current.length === 0) return;

    const events = [...bufferRef.current];
    bufferRef.current = [];

    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    // In development: log to console
    // In production: this could POST to a backend analytics endpoint
    console.log(
      JSON.stringify({
        type: 'analytics_batch',
        count: events.length,
        events: events.map((e) => ({
          event: e.event,
          ...e.properties,
          ts: e.timestamp,
        })),
      }),
    );
  }, []);

  const startFlushTimer = useCallback(() => {
    if (timerRef.current) return;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      flush();
    }, FLUSH_INTERVAL_MS);
  }, [flush]);

  const track = useCallback(
    (event: AnalyticsEvent, properties: Record<string, unknown> = {}) => {
      bufferRef.current.push({
        event,
        properties: { ...properties, tier: userTier },
        timestamp: Date.now(),
      });

      if (bufferRef.current.length >= MAX_BUFFER_SIZE) {
        flush();
      } else {
        startFlushTimer();
      }
    },
    [userTier, flush, startFlushTimer],
  );

  return { track, flush };
}
