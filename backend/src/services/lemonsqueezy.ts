import crypto from 'node:crypto';

// ---------------------------------------------------------------------------
// Lemon Squeezy configuration
// ---------------------------------------------------------------------------

export const LS_API_KEY = process.env.LEMONSQUEEZY_API_KEY || '';
export const LS_STORE_ID = process.env.LEMONSQUEEZY_STORE_ID || '';
export const LS_WEBHOOK_SECRET = process.env.LEMONSQUEEZY_WEBHOOK_SECRET || '';

export const LS_VARIANTS = {
  pro: process.env.LEMONSQUEEZY_VARIANT_PRO || '',
  team: process.env.LEMONSQUEEZY_VARIANT_TEAM || '',
} as const;

const LS_API_BASE = 'https://api.lemonsqueezy.com/v1';

// ---------------------------------------------------------------------------
// Check whether billing is configured
// ---------------------------------------------------------------------------

export function isBillingConfigured(): boolean {
  // Read from process.env directly so tests can override at runtime
  return Boolean(process.env.LEMONSQUEEZY_API_KEY && process.env.LEMONSQUEEZY_STORE_ID);
}

// ---------------------------------------------------------------------------
// Variant ↔ Tier mapping
// ---------------------------------------------------------------------------

export function variantIdToTier(variantId: string): 'pro' | 'team' | null {
  if (variantId === LS_VARIANTS.pro) return 'pro';
  if (variantId === LS_VARIANTS.team) return 'team';
  return null;
}

// ---------------------------------------------------------------------------
// Webhook signature verification (HMAC-SHA256)
// ---------------------------------------------------------------------------

export function verifyWebhookSignature(rawBody: Buffer, signature: string): boolean {
  const secret = process.env.LEMONSQUEEZY_WEBHOOK_SECRET || '';
  if (!secret || !signature) return false;

  const hmac = crypto.createHmac('sha256', secret);
  const digest = hmac.update(rawBody).digest('hex');

  try {
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(digest));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Generic API helper
// ---------------------------------------------------------------------------

interface LsApiOptions {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: Record<string, unknown>;
}

async function lsApi<T = unknown>(opts: LsApiOptions): Promise<T> {
  const res = await fetch(`${LS_API_BASE}${opts.path}`, {
    method: opts.method,
    headers: {
      Authorization: `Bearer ${LS_API_KEY}`,
      Accept: 'application/vnd.api+json',
      'Content-Type': 'application/vnd.api+json',
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => 'no body');
    throw new Error(`Lemon Squeezy API ${res.status}: ${text}`);
  }

  return res.json() as Promise<T>;
}

// ---------------------------------------------------------------------------
// Create a checkout URL
// ---------------------------------------------------------------------------

interface CreateCheckoutParams {
  variantId: string;
  userId: string;
  userEmail?: string;
  userName?: string;
}

interface CheckoutResponse {
  data: {
    attributes: {
      url: string;
    };
  };
}

export async function createCheckout(params: CreateCheckoutParams): Promise<string> {
  const result = await lsApi<CheckoutResponse>({
    method: 'POST',
    path: '/checkouts',
    body: {
      data: {
        type: 'checkouts',
        attributes: {
          checkout_data: {
            email: params.userEmail,
            name: params.userName,
            custom: {
              user_id: params.userId,
            },
          },
          checkout_options: {
            embed: false,
          },
          product_options: {
            redirect_url: `${process.env.APP_URL || 'http://localhost:3000'}/billing/success`,
            receipt_button_text: 'Return to Dashboard',
            receipt_link_url: `${process.env.APP_URL || 'http://localhost:3000'}/settings`,
          },
        },
        relationships: {
          store: {
            data: { type: 'stores', id: LS_STORE_ID },
          },
          variant: {
            data: { type: 'variants', id: params.variantId },
          },
        },
      },
    },
  });

  return result.data.attributes.url;
}

// ---------------------------------------------------------------------------
// Get subscription (for portal URL)
// ---------------------------------------------------------------------------

interface SubscriptionAttributes {
  store_id: number;
  customer_id: number;
  product_id: number;
  variant_id: number;
  status: string;
  renews_at: string | null;
  ends_at: string | null;
  urls: {
    update_payment_method: string;
    customer_portal: string;
  };
}

interface SubscriptionResponse {
  data: {
    id: string;
    attributes: SubscriptionAttributes;
  };
}

export async function getSubscription(subscriptionId: string): Promise<SubscriptionResponse> {
  return lsApi<SubscriptionResponse>({
    method: 'GET',
    path: `/subscriptions/${subscriptionId}`,
  });
}
