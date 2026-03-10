// ---------------------------------------------------------------------------
// Cron scheduler — wires periodic jobs into the Express lifecycle
// ---------------------------------------------------------------------------

import cron, { type ScheduledTask } from 'node-cron';
import { sendWeeklyDigests } from './scheduler';
import { retryFailedWebhooks } from './webhook-dispatch';

/** Active cron tasks (used for graceful shutdown). */
const tasks: ScheduledTask[] = [];

// ---------------------------------------------------------------------------
// Health tracking per job
// ---------------------------------------------------------------------------

interface JobHealth {
  name: string;
  lastRunAt: string | null;
  lastError: string | null;
  failureCount: number;
  /** Expected max interval between runs (ms) — used for staleness detection */
  expectedIntervalMs: number;
}

const jobHealth: Record<string, JobHealth> = {
  weekly_digest: {
    name: 'weekly_digest',
    lastRunAt: null,
    lastError: null,
    failureCount: 0,
    expectedIntervalMs: 8 * 24 * 60 * 60 * 1000, // 8 days (weekly + buffer)
  },
  webhook_retries: {
    name: 'webhook_retries',
    lastRunAt: null,
    lastError: null,
    failureCount: 0,
    expectedIntervalMs: 2 * 60 * 1000, // 2 minutes (30s + generous buffer)
  },
};

function recordSuccess(jobName: string): void {
  const job = jobHealth[jobName];
  if (!job) return;
  job.lastRunAt = new Date().toISOString();
  job.lastError = null;
  job.failureCount = 0;
}

function recordFailure(jobName: string, error: string): void {
  const job = jobHealth[jobName];
  if (!job) return;
  job.lastRunAt = new Date().toISOString();
  job.lastError = error;
  job.failureCount += 1;
}

/**
 * Get health status for all cron jobs.
 * Used by /health/deep endpoint.
 */
export function getCronHealth(): {
  status: 'ok' | 'degraded';
  jobs: Record<
    string,
    { lastRunAt: string | null; lastError: string | null; failureCount: number; stale: boolean }
  >;
} {
  const now = Date.now();
  let allOk = true;

  const jobs: Record<
    string,
    { lastRunAt: string | null; lastError: string | null; failureCount: number; stale: boolean }
  > = {};

  for (const [key, job] of Object.entries(jobHealth)) {
    const stale =
      job.lastRunAt !== null && now - new Date(job.lastRunAt).getTime() > job.expectedIntervalMs;

    if (stale || job.failureCount >= 3) {
      allOk = false;
    }

    jobs[key] = {
      lastRunAt: job.lastRunAt,
      lastError: job.lastError,
      failureCount: job.failureCount,
      stale,
    };
  }

  return { status: allOk ? 'ok' : 'degraded', jobs };
}

// ---------------------------------------------------------------------------
// Job scheduling
// ---------------------------------------------------------------------------

/**
 * Start all scheduled jobs.
 * Call once after database connection is established.
 */
export function startCronJobs(): void {
  // Weekly digest — every Monday at 09:00 UTC
  tasks.push(
    cron.schedule('0 9 * * 1', async () => {
      console.log('[cron] Running weekly digest...');
      try {
        const result = await sendWeeklyDigests();
        recordSuccess('weekly_digest');
        console.log(
          `[cron] Weekly digest complete: ${result.sent} sent, ${result.skipped} skipped`,
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        recordFailure('weekly_digest', msg);
        console.error('[cron] Weekly digest failed:', msg);
      }
    }),
  );

  // Webhook retries — every 30 seconds
  tasks.push(
    cron.schedule('*/30 * * * * *', async () => {
      try {
        const result = await retryFailedWebhooks();
        recordSuccess('webhook_retries');
        if (result.retried > 0 || result.exhausted > 0) {
          console.log(
            `[cron] Webhook retries: ${result.retried} retried, ${result.exhausted} exhausted`,
          );
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        recordFailure('webhook_retries', msg);
        console.error('[cron] Webhook retry failed:', msg);
      }
    }),
  );

  console.log('[cron] Scheduled jobs started (weekly digest, webhook retries)');
}

/**
 * Stop all running cron jobs.
 * Call during graceful shutdown.
 */
export function stopCronJobs(): void {
  for (const task of tasks) {
    task.stop();
  }
  tasks.length = 0;
  console.log('[cron] All scheduled jobs stopped');
}
