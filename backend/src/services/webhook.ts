// ---------------------------------------------------------------------------
// Generic webhook dispatch service
// ---------------------------------------------------------------------------
// Sends event payloads to user-configured webhook URLs.
// Fire-and-forget — errors are logged but never block the caller.

export interface WebhookConfig {
  url: string;
  events: string[];
  label?: string;
  active: boolean;
}

interface WebhookPayload {
  event: string;
  timestamp: string;
  data: Record<string, unknown>;
}

export interface WebhookDeliveryResult {
  url: string;
  success: boolean;
  statusCode: number | null;
  error?: string;
  timestamp: string;
}

/**
 * Dispatch an event to all matching webhooks for a user.
 * Fire-and-forget — catches all errors internally.
 * Returns delivery results for logging purposes.
 */
export async function dispatchWebhooks(
  webhooks: WebhookConfig[],
  event: string,
  data: Record<string, unknown>,
): Promise<WebhookDeliveryResult[]> {
  const matching = webhooks.filter((wh) => wh.active && wh.events.includes(event));

  if (matching.length === 0) return [];

  const payload: WebhookPayload = {
    event,
    timestamp: new Date().toISOString(),
    data,
  };

  const body = JSON.stringify(payload);
  const now = new Date().toISOString();

  const results = await Promise.allSettled(
    matching.map(async (wh): Promise<WebhookDeliveryResult> => {
      try {
        const response = await fetch(wh.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'AI-Design-Reviewer-Webhook/1.0',
          },
          body,
          signal: AbortSignal.timeout(5000), // 5s timeout per webhook
        });

        if (!response.ok) {
          console.error(`[webhook] ${wh.url} returned ${response.status}`);
        }

        return {
          url: wh.url,
          success: response.ok,
          statusCode: response.status,
          timestamp: now,
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        console.error(`[webhook] ${wh.url} failed: ${msg}`);
        return {
          url: wh.url,
          success: false,
          statusCode: null,
          error: msg,
          timestamp: now,
        };
      }
    }),
  );

  return results.map((r) =>
    r.status === 'fulfilled'
      ? r.value
      : {
          url: 'unknown',
          success: false,
          statusCode: null,
          error: 'Promise rejected',
          timestamp: now,
        },
  );
}
