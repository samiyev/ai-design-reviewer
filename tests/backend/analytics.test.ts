/**
 * Tests for the analytics event tracking service.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  trackEvent,
  flush,
  getCounters,
  incrementCounter,
  resetCounters,
  resetBuffer,
  getBufferSize,
} from '../../backend/src/services/analytics';

describe('Analytics Service', () => {
  beforeEach(() => {
    resetBuffer();
    resetCounters();
  });

  describe('trackEvent', () => {
    it('should buffer events', () => {
      trackEvent('user_registered', 'user-1', { tier: 'pro' });
      expect(getBufferSize()).toBe(1);
    });

    it('should buffer multiple events', () => {
      trackEvent('user_registered', 'user-1');
      trackEvent('user_logged_in', 'user-1');
      trackEvent('analysis_started', 'user-1');
      expect(getBufferSize()).toBe(3);
    });

    it('should accept events without userId', () => {
      trackEvent('analysis_failed', undefined, { error: 'timeout' });
      expect(getBufferSize()).toBe(1);
    });

    it('should auto-flush when buffer reaches 100', () => {
      const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
      for (let i = 0; i < 100; i++) {
        trackEvent('analysis_started', `user-${i}`);
      }
      // Buffer should have been flushed (back to 0)
      expect(getBufferSize()).toBe(0);
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
    });
  });

  describe('flush', () => {
    it('should output events as structured JSON to stdout', () => {
      const spy = vi.spyOn(console, 'log').mockImplementation(() => {});

      trackEvent('user_registered', 'user-1', { tier: 'pro' });
      trackEvent('analysis_completed', 'user-2', { score: 85 });
      flush();

      expect(spy).toHaveBeenCalledTimes(2);

      // Verify first event structure
      const firstCall = spy.mock.calls[0][0];
      const parsed = JSON.parse(firstCall);
      expect(parsed._type).toBe('analytics');
      expect(parsed.event).toBe('user_registered');
      expect(parsed.userId).toBe('user-1');
      expect(parsed.properties.tier).toBe('pro');
      expect(parsed.timestamp).toBeDefined();

      spy.mockRestore();
    });

    it('should not output anything when buffer is empty', () => {
      const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
      flush();
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it('should clear buffer after flush', () => {
      trackEvent('user_registered', 'user-1');
      expect(getBufferSize()).toBe(1);

      const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
      flush();
      spy.mockRestore();

      expect(getBufferSize()).toBe(0);
    });
  });

  describe('counters', () => {
    it('should increment a counter', () => {
      incrementCounter('analysis_completed:2026-02');
      incrementCounter('analysis_completed:2026-02');
      incrementCounter('analysis_completed:2026-02');

      const counters = getCounters();
      expect(counters['analysis_completed:2026-02']).toBe(3);
    });

    it('should track multiple counters independently', () => {
      incrementCounter('analysis_completed:2026-01', 5);
      incrementCounter('analysis_completed:2026-02', 3);

      const counters = getCounters();
      expect(counters['analysis_completed:2026-01']).toBe(5);
      expect(counters['analysis_completed:2026-02']).toBe(3);
    });

    it('should reset counters', () => {
      incrementCounter('some_key', 10);
      resetCounters();
      expect(getCounters()).toEqual({});
    });
  });
});
