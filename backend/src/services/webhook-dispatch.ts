import { createHmac, randomBytes } from 'crypto';
import { isDBConnected } from '../db/connection';
import { User } from '../db/models/User';
import { WebhookDelivery } from '../db/models/WebhookDelivery';

export type WebhookEvent =
  | 'analysis_completed'
  | 'review_status_changed'
  | 'issue_status_changed'
  | 'review_exported'
  | 'comment_added'
  | 'review_assigned';

interface WebhookPayload {
  event: WebhookEvent;
  timestamp: string;
  data: Record<string, unknown>;
}

interface DeliveryResult {
  webhookIndex: number;
  url: string;
  success: boolean;
  statusCode: number | null;
  latencyMs: number;
  error?: string;
}

/**
 * Sign a payload with HMAC-SHA256.
 */
function signPayload(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

/**
 * Dispatch an event to all matching webhooks for a user.
 * Fire-and-forget — never blocks the caller.
 * Returns a promise of delivery results (for optional tracking).
 */
export async function dispatchWebhooks(
  userId: string,
  event: WebhookEvent,
  data: Record<string, unknown>,
): Promise<DeliveryResult[]> {
  if (!isDBConnected()) return [];

  const user = await User.findById(userId).select('webhooks webhookSecret').lean();
  if (!user?.webhooks?.length) return [];

  const payload: WebhookPayload = {
    event,
    timestamp: new Date().toISOString(),
    data,
  };

  const body = JSON.stringify(payload);
  const results: DeliveryResult[] = [];

  const deliveries = user.webhooks.map(async (webhook, index) => {
    // Skip inactive webhooks or those not subscribed to this event
    if (!webhook.active) return;
    if (!webhook.events.includes(event)) return;

    const start = Date.now();
    const result: DeliveryResult = {
      webhookIndex: index,
      url: webhook.url,
      success: false,
      statusCode: null,
      latencyMs: 0,
    };

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': 'AIDesignReviewer-Webhook/1.0',
      };

      // Sign with HMAC if user has a secret
      if (user.webhookSecret) {
        headers['X-Signature'] = `sha256=${signPayload(body, user.webhookSecret)}`;
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5_000);

      const response = await fetch(webhook.url, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
      });

      clearTimeout(timeout);

      result.success = response.ok;
      result.statusCode = response.status;
      result.latencyMs = Date.now() - start;
    } catch (err: unknown) {
      result.latencyMs = Date.now() - start;
      result.error = err instanceof Error ? err.message : 'Unknown error';
    }

    results.push(result);

    // Update lastDelivery on the webhook (fire-and-forget)
    User.updateOne(
      { _id: userId },
      {
        $set: {
          [`webhooks.${index}.lastDelivery`]: {
            success: result.success,
            statusCode: result.statusCode,
            timestamp: new Date().toISOString(),
            error: result.error,
          },
        },
      },
    ).catch((err: unknown) => {
      console.error(
        '[webhook-dispatch] Failed to update lastDelivery:',
        err instanceof Error ? err.message : err,
      );
    });

    // Record delivery in history (fire-and-forget)
    // Schedule retry if failed
    const retryDelays = [60_000, 300_000, 1_800_000]; // 60s, 5m, 30m
    const nextRetryAt = !result.success ? new Date(Date.now() + retryDelays[0]) : undefined;

    WebhookDelivery.create({
      userId,
      webhookIndex: index,
      event,
      url: webhook.url,
      success: result.success,
      statusCode: result.statusCode,
      error: result.error,
      latencyMs: result.latencyMs,
      payload: !result.success ? body : undefined,
      retryCount: 0,
      retryExhausted: false,
      nextRetryAt,
    }).catch((err: unknown) => {
      console.error(
        '[webhook-dispatch] Failed to record delivery:',
        err instanceof Error ? err.message : err,
      );
    });
  });

  await Promise.allSettled(deliveries);

  return results;
}

// ---------------------------------------------------------------------------
// Retry backoff schedule: 60s, 5m, 30m (3 attempts max)
// ---------------------------------------------------------------------------

const RETRY_DELAYS = [60_000, 300_000, 1_800_000];
const MAX_RETRIES = 3;

/**
 * Process pending webhook retries. Call from a cron job (e.g., every 30s).
 */
export async function retryFailedWebhooks(): Promise<{ retried: number; exhausted: number }> {
  if (!isDBConnected()) return { retried: 0, exhausted: 0 };

  const now = new Date();
  const pendingRetries = await WebhookDelivery.find({
    success: false,
    retryExhausted: false,
    nextRetryAt: { $lte: now },
    payload: { $exists: true },
  })
    .limit(50)
    .lean();

  let retried = 0;
  let exhausted = 0;

  for (const delivery of pendingRetries) {
    if (!delivery.payload) continue;

    const user = await User.findById(delivery.userId).select('webhooks webhookSecret').lean();
    if (!user) continue;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'AIDesignReviewer-Webhook/1.0',
    };

    if (user.webhookSecret) {
      headers['X-Signature'] = `sha256=${signPayload(delivery.payload, user.webhookSecret)}`;
    }

    let success = false;
    let statusCode: number | null = null;
    let error: string | undefined;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5_000);

      const response = await fetch(delivery.url, {
        method: 'POST',
        headers,
        body: delivery.payload,
        signal: controller.signal,
      });

      clearTimeout(timeout);
      success = response.ok;
      statusCode = response.status;
    } catch (err: unknown) {
      error = err instanceof Error ? err.message : 'Unknown error';
    }

    const newRetryCount = delivery.retryCount + 1;
    const isExhausted = !success && newRetryCount >= MAX_RETRIES;

    await WebhookDelivery.updateOne(
      { _id: delivery._id },
      {
        success,
        statusCode,
        error,
        retryCount: newRetryCount,
        retryExhausted: isExhausted,
        nextRetryAt:
          !success && !isExhausted
            ? new Date(
                Date.now() + (RETRY_DELAYS[newRetryCount] ?? RETRY_DELAYS[RETRY_DELAYS.length - 1]),
              )
            : undefined,
        // Clear payload on success to save space
        ...(success ? { payload: undefined } : {}),
      },
    );

    if (success) retried++;
    if (isExhausted) exhausted++;
  }

  return { retried, exhausted };
}

/**
 * Generate a webhook signing secret for a user.
 */
export function generateWebhookSecret(): string {
  return randomBytes(32).toString('hex');
}
