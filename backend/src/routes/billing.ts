import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { checkoutSessionSchema } from '../middleware/schemas';
import { isDBConnected } from '../db/connection';
import { User } from '../db/models';
import {
  isBillingConfigured,
  LS_VARIANTS,
  variantIdToTier,
  verifyWebhookSignature,
  createCheckout,
  getSubscription,
} from '../services/lemonsqueezy';
import { trackEvent } from '../services/analytics';

export const billingRouter = Router();

/** Track processed webhook event IDs to prevent duplicate handling. */
const processedWebhookEvents = new Set<string>();

// ---------------------------------------------------------------------------
// POST /billing/checkout-session — Create a Lemon Squeezy Checkout
// ---------------------------------------------------------------------------

billingRouter.post(
  '/billing/checkout-session',
  authMiddleware,
  validateBody(checkoutSessionSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isBillingConfigured()) {
        res.status(503).json({ error: 'Billing is not configured.' });
        return;
      }

      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { plan } = req.body;

      const variantId = LS_VARIANTS[plan as keyof typeof LS_VARIANTS];
      if (!variantId) {
        res.status(500).json({ error: `Variant not configured for ${plan} plan.` });
        return;
      }

      const user = await User.findById(req.user!.id);
      if (!user) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const checkoutUrl = await createCheckout({
        variantId,
        userId: user._id.toString(),
        userEmail: user.email,
        userName: user.displayName,
      });

      res.status(200).json({ url: checkoutUrl });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[billing/checkout]', message);
      res.status(500).json({ error: 'Failed to create checkout session.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /billing/portal — Get Lemon Squeezy Customer Portal URL
// ---------------------------------------------------------------------------

billingRouter.post(
  '/billing/portal',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isBillingConfigured()) {
        res.status(503).json({ error: 'Billing is not configured.' });
        return;
      }

      const user = await User.findById(req.user!.id).lean();
      if (!user?.lemonSqueezySubscriptionId) {
        res.status(400).json({ error: 'No billing account found. Subscribe to a plan first.' });
        return;
      }

      const subscription = await getSubscription(user.lemonSqueezySubscriptionId);
      const portalUrl = subscription.data.attributes.urls.customer_portal;

      res.status(200).json({ url: portalUrl });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[billing/portal]', message);
      res.status(500).json({ error: 'Failed to create portal session.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /billing/webhook — Lemon Squeezy webhook handler
// ---------------------------------------------------------------------------
// NOTE: This route needs raw body for HMAC signature verification.
// It's mounted with express.raw() in index.ts BEFORE express.json().

billingRouter.post('/billing/webhook', async (req: Request, res: Response): Promise<void> => {
  if (!isBillingConfigured()) {
    res.status(503).json({ error: 'Billing not configured.' });
    return;
  }

  const signature = req.headers['x-signature'] as string;
  if (!signature || !process.env.LEMONSQUEEZY_WEBHOOK_SECRET) {
    res.status(400).json({ error: 'Missing signature or webhook secret.' });
    return;
  }

  if (!verifyWebhookSignature(req.body as Buffer, signature)) {
    console.error('[webhook] Signature verification failed');
    res.status(400).json({ error: 'Webhook signature verification failed.' });
    return;
  }

  let payload;
  try {
    payload = JSON.parse((req.body as Buffer).toString());
  } catch {
    res.status(400).json({ error: 'Invalid JSON payload.' });
    return;
  }

  // Idempotency: prevent duplicate webhook processing
  const webhookEventId = payload.meta?.webhook_id ?? payload.meta?.event_id;
  if (webhookEventId && processedWebhookEvents.has(webhookEventId)) {
    res.status(200).json({ received: true, duplicate: true });
    return;
  }
  if (webhookEventId) {
    processedWebhookEvents.add(webhookEventId);
    // Evict old entries to prevent unbounded growth
    if (processedWebhookEvents.size > 5000) {
      const first = processedWebhookEvents.values().next().value;
      if (first) processedWebhookEvents.delete(first);
    }
  }

  const eventName: string = payload.meta?.event_name;
  const customData = payload.meta?.custom_data;
  const attrs = payload.data?.attributes;

  try {
    switch (eventName) {
      case 'subscription_created': {
        // Initial subscription — link user via custom.user_id passed at checkout
        const userId = customData?.user_id;
        const plan = variantIdToTier(String(attrs?.variant_id ?? ''));
        if (userId && plan) {
          await User.updateOne(
            { _id: userId },
            {
              tier: plan,
              lemonSqueezyCustomerId: String(attrs.customer_id),
              lemonSqueezySubscriptionId: payload.data.id,
              trialEndsAt: undefined,
            },
          );
          console.log(`[webhook] User ${userId} upgraded to ${plan}`);
          trackEvent('subscription_created', userId, { plan });
        }
        break;
      }

      case 'subscription_updated': {
        // Plan change (upgrade/downgrade) or renewal
        const subscriptionId = payload.data.id;
        const variantId = String(attrs?.variant_id ?? '');
        const tier = variantIdToTier(variantId);
        if (tier && subscriptionId) {
          await User.updateOne({ lemonSqueezySubscriptionId: subscriptionId }, { tier });
          console.log(`[webhook] Subscription ${subscriptionId} updated to ${tier}`);
        }
        break;
      }

      case 'subscription_cancelled':
      case 'subscription_expired': {
        // Subscription ended → downgrade to free
        const subscriptionId = payload.data.id;
        await User.updateOne(
          { lemonSqueezySubscriptionId: subscriptionId },
          { tier: 'free', lemonSqueezySubscriptionId: undefined },
        );
        console.log(`[webhook] Subscription ${subscriptionId} cancelled → free tier`);
        trackEvent('subscription_cancelled', undefined, { subscriptionId });
        break;
      }

      case 'subscription_payment_success': {
        // Successful renewal — ensure tier is correct
        const subscriptionId = String(attrs?.subscription_id ?? '');
        const variantId = String(attrs?.variant_id ?? '');
        const tier = variantIdToTier(variantId);
        if (tier && subscriptionId) {
          await User.updateOne(
            { lemonSqueezySubscriptionId: subscriptionId },
            { tier, isActive: true },
          );
        }
        break;
      }

      default:
        console.log(`[webhook] Unhandled event type: ${eventName}`);
    }

    res.status(200).json({ received: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('[webhook] Error processing event:', message);
    res.status(500).json({ error: 'Webhook processing failed.' });
  }
});
