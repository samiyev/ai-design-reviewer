// ---------------------------------------------------------------------------
// Circuit Breaker — protects against cascading failures from AI provider
// ---------------------------------------------------------------------------
// States: CLOSED (normal) → OPEN (failing, reject immediately) → HALF_OPEN (test one request)
//
// Tracks consecutive failures within a time window. After threshold failures,
// opens the circuit for a cooldown period. After cooldown, allows one test
// request through (half-open). If it succeeds, circuit closes. If it fails,
// circuit reopens.

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

interface CircuitBreakerOptions {
  /** Number of consecutive failures to trigger OPEN state */
  failureThreshold: number;
  /** Time window for counting failures (ms) */
  failureWindowMs: number;
  /** How long to stay OPEN before allowing a test request (ms) */
  cooldownMs: number;
  /** Name for logging */
  name: string;
}

export class CircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private failures: number[] = []; // timestamps of recent failures
  private lastOpenedAt = 0;
  private readonly opts: CircuitBreakerOptions;

  constructor(opts: Partial<CircuitBreakerOptions> = {}) {
    this.opts = {
      failureThreshold: parseInt(process.env.CIRCUIT_BREAKER_THRESHOLD ?? '5', 10) || 5,
      failureWindowMs: parseInt(process.env.CIRCUIT_BREAKER_WINDOW_MS ?? '60000', 10) || 60_000,
      cooldownMs: parseInt(process.env.CIRCUIT_BREAKER_COOLDOWN_MS ?? '30000', 10) || 30_000,
      name: 'ai-provider',
      ...opts,
    };
  }

  /**
   * Check if the circuit allows a request through.
   * Returns true if the request should proceed, false if it should be rejected.
   */
  allowRequest(): boolean {
    if (this.state === 'CLOSED') return true;

    if (this.state === 'OPEN') {
      // Check if cooldown has elapsed
      if (Date.now() - this.lastOpenedAt >= this.opts.cooldownMs) {
        this.state = 'HALF_OPEN';
        console.log(`[circuit-breaker/${this.opts.name}] → HALF_OPEN (testing one request)`);
        return true; // Allow one test request
      }
      return false; // Still in cooldown
    }

    // HALF_OPEN — already allowing one request, reject others
    return false;
  }

  /**
   * Record a successful request. Closes the circuit if half-open.
   */
  recordSuccess(): void {
    if (this.state === 'HALF_OPEN') {
      this.state = 'CLOSED';
      this.failures = [];
      console.log(`[circuit-breaker/${this.opts.name}] → CLOSED (test request succeeded)`);
    }
    // In CLOSED state, just prune old failures
    this.pruneOldFailures();
  }

  /**
   * Record a failed request. May trip the circuit to OPEN.
   */
  recordFailure(): void {
    const now = Date.now();

    if (this.state === 'HALF_OPEN') {
      // Test request failed — reopen circuit
      this.state = 'OPEN';
      this.lastOpenedAt = now;
      console.log(`[circuit-breaker/${this.opts.name}] → OPEN (test request failed, reopened)`);
      return;
    }

    // CLOSED state — track failure
    this.failures.push(now);
    this.pruneOldFailures();

    if (this.failures.length >= this.opts.failureThreshold) {
      this.state = 'OPEN';
      this.lastOpenedAt = now;
      console.log(
        `[circuit-breaker/${this.opts.name}] → OPEN (${this.failures.length} failures in ${this.opts.failureWindowMs}ms)`,
      );
    }
  }

  /** Get current state for health checks. */
  getHealth(): {
    state: CircuitState;
    recentFailures: number;
    lastOpenedAt: string | null;
  } {
    this.pruneOldFailures();
    return {
      state: this.state,
      recentFailures: this.failures.length,
      lastOpenedAt: this.lastOpenedAt > 0 ? new Date(this.lastOpenedAt).toISOString() : null,
    };
  }

  /** Remove failures outside the time window. */
  private pruneOldFailures(): void {
    const cutoff = Date.now() - this.opts.failureWindowMs;
    this.failures = this.failures.filter((t) => t > cutoff);
  }
}

// Singleton instance for the AI provider
export const aiCircuitBreaker = new CircuitBreaker({ name: 'ai-provider' });
