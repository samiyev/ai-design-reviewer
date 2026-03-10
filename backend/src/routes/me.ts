import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import { validateBody, validateQuery } from '../middleware/validate';
import {
  changePasswordSchema,
  updateProfileSchema,
  updateNotificationsSchema,
  updatePreferencesSchema,
  deliveriesQuerySchema,
} from '../middleware/schemas';
import { isDBConnected } from '../db/connection';
import { User, Usage, Review, WebhookDelivery } from '../db/models';
import { Team } from '../db/models/Team';
import { hashKey } from '../middleware/auth';
import { randomBytes, createHash } from 'crypto';
import { generateApiKey, verifyPassword } from '../services/jwt';
import { trackEvent } from '../services/analytics';
import { logAudit } from '../services/audit';
import { sendVerificationEmail } from '../services/email';
import { SUPPORTED_INDUSTRIES } from '../services/prompt-builder';

export const meRouter = Router();

// ---------------------------------------------------------------------------
// GET /me — User profile + usage
// ---------------------------------------------------------------------------

meRouter.get('/me', authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isDBConnected()) {
      // Minimal response without DB
      res.status(200).json({
        id: req.user!.id,
        tier: req.user!.tier,
        usage: null,
        recentReviews: [],
      });
      return;
    }

    const user = await User.findById(req.user!.id).select('-passwordHash -apiKeyHash').lean();

    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    // Current month usage
    const month = new Date().toISOString().slice(0, 7); // "YYYY-MM"
    const usage = await Usage.findOne({
      userId: user._id,
      month,
    }).lean();

    // Last 5 reviews
    const recentReviews = await Review.find({ userId: user._id })
      .sort({ createdAt: -1 })
      .limit(5)
      .select('frameName overallScore issuesCount aiModel latencyMs createdAt')
      .lean();

    res.status(200).json({
      id: user._id.toString(),
      email: user.email,
      displayName: user.displayName,
      tier: user.tier,
      trialEndsAt: user.trialEndsAt,
      hasSubscription: !!user.lemonSqueezySubscriptionId,
      preferences: {
        severityThreshold: user.severityThreshold ?? 'ALL',
        preferredIndustry: user.preferredIndustry ?? 'general',
      },
      designTokens: user.designTokens ?? null,
      hasSlackWebhook: !!user.slackWebhookUrl,
      lastLoginAt: user.lastLoginAt ?? null,
      lastAnalysisAt: user.lastAnalysisAt ?? null,
      createdAt: user.createdAt,
      usage: usage
        ? {
            month: usage.month,
            reviewCount: usage.reviewCount,
            tokensConsumed: usage.tokensConsumed,
            estimatedCost: usage.estimatedCost,
          }
        : { month, reviewCount: 0, tokensConsumed: 0, estimatedCost: 0 },
      recentReviews,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('[me]', message);
    res.status(500).json({ error: 'Failed to fetch profile.' });
  }
});

// ---------------------------------------------------------------------------
// POST /me/rotate-key — Generate new API key, invalidate old one
// ---------------------------------------------------------------------------

meRouter.post(
  '/me/rotate-key',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const newApiKey = generateApiKey();
      const newHash = hashKey(newApiKey);

      const updated = await User.findByIdAndUpdate(
        req.user!.id,
        { apiKeyHash: newHash },
        { new: true },
      );

      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      trackEvent('api_key_rotated', req.user!.id);
      logAudit({
        action: 'api_key_rotated',
        actorId: req.user!.id,
        targetType: 'user',
        targetId: req.user!.id,
        ip: req.ip,
      });

      res.status(200).json({
        apiKey: newApiKey, // Shown once
        message: 'API key rotated. Update your Figma plugin settings with the new key.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/rotate-key]', message);
      res.status(500).json({ error: 'Failed to rotate API key.' });
    }
  },
);

// ---------------------------------------------------------------------------
// PATCH /me/preferences — Update user preferences
// ---------------------------------------------------------------------------

meRouter.patch(
  '/me/preferences',
  authMiddleware,
  validateBody(updatePreferencesSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { severityThreshold, preferredIndustry } = req.body;
      const updates: Record<string, unknown> = {};

      if (severityThreshold !== undefined) {
        updates.severityThreshold = severityThreshold;
      }

      if (preferredIndustry !== undefined) {
        // Additional check against supported industries list
        if (!(SUPPORTED_INDUSTRIES as readonly string[]).includes(preferredIndustry)) {
          res.status(400).json({
            error: `Invalid preferredIndustry. Must be one of: ${SUPPORTED_INDUSTRIES.join(', ')}`,
          });
          return;
        }
        updates.preferredIndustry = preferredIndustry;
      }

      const updated = await User.findByIdAndUpdate(req.user!.id, updates, { new: true })
        .select('severityThreshold preferredIndustry')
        .lean();

      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      res.status(200).json({
        preferences: {
          severityThreshold: updated.severityThreshold ?? 'ALL',
          preferredIndustry: updated.preferredIndustry ?? 'general',
        },
        message: 'Preferences updated.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/preferences]', message);
      res.status(500).json({ error: 'Failed to update preferences.' });
    }
  },
);

// ---------------------------------------------------------------------------
// PUT /me/design-tokens — Save custom design tokens
// ---------------------------------------------------------------------------

meRouter.put(
  '/me/design-tokens',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      // Validate token fields
      const { spacingScale, allowedFonts, maxColors, primaryColors, minBodyFontSize, customRules } =
        req.body;
      const tokens: Record<string, unknown> = {};

      if (spacingScale !== undefined) {
        if (
          !Array.isArray(spacingScale) ||
          !spacingScale.every((v: unknown) => typeof v === 'number' && v >= 0)
        ) {
          res.status(400).json({ error: 'spacingScale must be an array of non-negative numbers.' });
          return;
        }
        if (spacingScale.length > 20) {
          res.status(400).json({ error: 'spacingScale can have at most 20 values.' });
          return;
        }
        tokens.spacingScale = spacingScale;
      }

      if (allowedFonts !== undefined) {
        if (
          !Array.isArray(allowedFonts) ||
          !allowedFonts.every((v: unknown) => typeof v === 'string')
        ) {
          res.status(400).json({ error: 'allowedFonts must be an array of strings.' });
          return;
        }
        if (allowedFonts.length > 10) {
          res.status(400).json({ error: 'allowedFonts can have at most 10 entries.' });
          return;
        }
        tokens.allowedFonts = allowedFonts;
      }

      if (maxColors !== undefined) {
        if (typeof maxColors !== 'number' || maxColors < 1 || maxColors > 50) {
          res.status(400).json({ error: 'maxColors must be a number between 1 and 50.' });
          return;
        }
        tokens.maxColors = maxColors;
      }

      if (primaryColors !== undefined) {
        if (
          !Array.isArray(primaryColors) ||
          !primaryColors.every((v: unknown) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v))
        ) {
          res
            .status(400)
            .json({ error: 'primaryColors must be an array of hex color strings (#RRGGBB).' });
          return;
        }
        if (primaryColors.length > 10) {
          res.status(400).json({ error: 'primaryColors can have at most 10 entries.' });
          return;
        }
        tokens.primaryColors = primaryColors;
      }

      if (minBodyFontSize !== undefined) {
        if (typeof minBodyFontSize !== 'number' || minBodyFontSize < 8 || minBodyFontSize > 32) {
          res.status(400).json({ error: 'minBodyFontSize must be a number between 8 and 32.' });
          return;
        }
        tokens.minBodyFontSize = minBodyFontSize;
      }

      if (customRules !== undefined) {
        if (
          !Array.isArray(customRules) ||
          !customRules.every((v: unknown) => typeof v === 'string')
        ) {
          res.status(400).json({ error: 'customRules must be an array of strings.' });
          return;
        }
        if (customRules.length > 10) {
          res.status(400).json({ error: 'customRules can have at most 10 entries.' });
          return;
        }
        tokens.customRules = customRules;
      }

      const updated = await User.findByIdAndUpdate(
        req.user!.id,
        { designTokens: Object.keys(tokens).length > 0 ? tokens : null },
        { new: true },
      )
        .select('designTokens')
        .lean();

      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      res.status(200).json({
        designTokens: updated.designTokens ?? null,
        message: Object.keys(tokens).length > 0 ? 'Design tokens saved.' : 'Design tokens cleared.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/design-tokens]', message);
      res.status(500).json({ error: 'Failed to save design tokens.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /me/design-tokens — Get current design tokens
// ---------------------------------------------------------------------------

meRouter.get(
  '/me/design-tokens',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(200).json({ designTokens: null });
        return;
      }

      const user = await User.findById(req.user!.id).select('designTokens').lean();
      res.status(200).json({ designTokens: user?.designTokens ?? null });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/design-tokens]', message);
      res.status(500).json({ error: 'Failed to fetch design tokens.' });
    }
  },
);

// ---------------------------------------------------------------------------
// PUT /me/integrations/slack — Save Slack webhook URL
// ---------------------------------------------------------------------------

meRouter.put(
  '/me/integrations/slack',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { webhookUrl } = req.body;

      // Allow clearing
      if (webhookUrl === null || webhookUrl === '') {
        await User.findByIdAndUpdate(req.user!.id, { slackWebhookUrl: null });
        res.status(200).json({ message: 'Slack webhook cleared.' });
        return;
      }

      if (typeof webhookUrl !== 'string' || !webhookUrl.startsWith('https://hooks.slack.com/')) {
        res
          .status(400)
          .json({ error: 'Invalid Slack webhook URL. Must start with https://hooks.slack.com/' });
        return;
      }

      await User.findByIdAndUpdate(req.user!.id, { slackWebhookUrl: webhookUrl });

      res.status(200).json({ message: 'Slack webhook saved.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/integrations/slack]', message);
      res.status(500).json({ error: 'Failed to save Slack webhook.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /me/webhooks — List configured webhooks
// ---------------------------------------------------------------------------

meRouter.get('/me/webhooks', authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isDBConnected()) {
      res.status(200).json({ webhooks: [] });
      return;
    }

    const user = await User.findById(req.user!.id).select('webhooks').lean();
    res.status(200).json({ webhooks: user?.webhooks ?? [] });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('[me/webhooks-get]', message);
    res.status(500).json({ error: 'Failed to fetch webhooks.' });
  }
});

// ---------------------------------------------------------------------------
// POST /me/webhooks — Add a new webhook
// ---------------------------------------------------------------------------

const VALID_WEBHOOK_EVENTS = new Set([
  'analysis_completed',
  'review_status_changed',
  'issue_status_changed',
  'review_exported',
  'comment_added',
  'review_assigned',
]);

meRouter.post(
  '/me/webhooks',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { url, events, label } = req.body;

      if (!url || typeof url !== 'string') {
        res.status(400).json({ error: 'Webhook "url" is required.' });
        return;
      }

      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:') {
          res.status(400).json({ error: 'Webhook URL must use HTTPS.' });
          return;
        }
      } catch {
        res.status(400).json({ error: 'Invalid webhook URL.' });
        return;
      }

      if (!events || !Array.isArray(events) || events.length === 0) {
        res.status(400).json({
          error: `"events" must be a non-empty array. Valid: ${[...VALID_WEBHOOK_EVENTS].join(', ')}`,
        });
        return;
      }

      for (const ev of events) {
        if (!VALID_WEBHOOK_EVENTS.has(ev)) {
          res.status(400).json({
            error: `Invalid event "${ev}". Valid: ${[...VALID_WEBHOOK_EVENTS].join(', ')}`,
          });
          return;
        }
      }

      const user = await User.findById(req.user!.id);
      if (!user) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      if ((user.webhooks?.length ?? 0) >= 10) {
        res.status(400).json({ error: 'Maximum 10 webhooks per user.' });
        return;
      }

      const webhook = { url, events, label: label ?? null, active: true };
      user.webhooks = [...(user.webhooks ?? []), webhook];
      await user.save();

      res.status(201).json({
        webhook,
        total: user.webhooks.length,
        message: 'Webhook added.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/webhooks-add]', message);
      res.status(500).json({ error: 'Failed to add webhook.' });
    }
  },
);

// ---------------------------------------------------------------------------
// DELETE /me/webhooks/:index — Remove a webhook by index
// ---------------------------------------------------------------------------

meRouter.delete(
  '/me/webhooks/:index',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const index = parseInt(req.params.index as string, 10);
      if (isNaN(index) || index < 0) {
        res.status(400).json({ error: 'Invalid webhook index.' });
        return;
      }

      const user = await User.findById(req.user!.id);
      if (!user) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      if (!user.webhooks || index >= user.webhooks.length) {
        res.status(404).json({ error: 'Webhook not found at this index.' });
        return;
      }

      user.webhooks.splice(index, 1);
      await user.save();

      res.status(200).json({
        total: user.webhooks.length,
        message: 'Webhook removed.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/webhooks-delete]', message);
      res.status(500).json({ error: 'Failed to remove webhook.' });
    }
  },
);

// ---------------------------------------------------------------------------
// DELETE /me/account — GDPR: delete account and all associated data
// ---------------------------------------------------------------------------

meRouter.delete(
  '/me/account',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { password } = req.body ?? {};

      // Require password confirmation for registered users
      const user = await User.findById(req.user!.id);
      if (!user) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      if (user.passwordHash) {
        if (!password || typeof password !== 'string') {
          res
            .status(400)
            .json({ error: 'Password confirmation is required to delete your account.' });
          return;
        }
        const valid = await verifyPassword(password, user.passwordHash);
        if (!valid) {
          res.status(401).json({ error: 'Incorrect password.' });
          return;
        }
      }

      const userId = user._id;

      // --- Cascade delete ---

      // 1. Leave or disband team
      const team = await Team.findOne({ 'members.userId': userId, isActive: true });
      if (team) {
        const member = team.members.find((m) => m.userId.toString() === userId.toString());
        if (member?.role === 'owner') {
          // Owner: if sole member → delete team; otherwise → transfer to next admin/member
          if (team.members.length === 1) {
            team.isActive = false;
            await team.save();
          } else {
            // Transfer ownership to the next admin, or first member
            const nextOwner =
              team.members.find(
                (m) => m.userId.toString() !== userId.toString() && m.role === 'admin',
              ) ?? team.members.find((m) => m.userId.toString() !== userId.toString());
            if (nextOwner) nextOwner.role = 'owner';
            team.members = team.members.filter((m) => m.userId.toString() !== userId.toString());
            await team.save();
          }
        } else {
          // Non-owner: just remove from team
          team.members = team.members.filter((m) => m.userId.toString() !== userId.toString());
          await team.save();
        }
      }

      // 2. Delete all reviews
      await Review.deleteMany({ userId });

      // 3. Delete usage records
      await Usage.deleteMany({ userId });

      // 4. Delete user
      await User.deleteOne({ _id: userId });

      trackEvent('account_deleted', userId.toString());
      logAudit({
        action: 'account_deleted',
        actorId: userId.toString(),
        targetType: 'user',
        targetId: userId.toString(),
        ip: req.ip,
      });

      res.status(200).json({
        message: 'Your account and all associated data have been permanently deleted.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/delete-account]', message);
      res.status(500).json({ error: 'Failed to delete account.' });
    }
  },
);

// ---------------------------------------------------------------------------
// PATCH /me/password — Change password
// ---------------------------------------------------------------------------

meRouter.patch(
  '/me/password',
  authMiddleware,
  validateBody(changePasswordSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { currentPassword, newPassword } = req.body;

      const user = await User.findById(req.user!.id);
      if (!user || !user.passwordHash) {
        res.status(400).json({ error: 'No password set for this account.' });
        return;
      }

      const valid = await verifyPassword(currentPassword, user.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }

      const { hashPassword } = await import('../services/jwt');
      const newHash = await hashPassword(newPassword);
      await User.updateOne({ _id: user._id }, { passwordHash: newHash });

      trackEvent('password_changed', req.user!.id);

      res.status(200).json({ message: 'Password changed successfully.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/password]', message);
      res.status(500).json({ error: 'Failed to change password.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /me/usage/history — Monthly usage breakdown (last 6 months)
// ---------------------------------------------------------------------------

meRouter.get(
  '/me/usage/history',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(200).json({ history: [] });
        return;
      }

      const months = Math.min(12, Math.max(1, parseInt(req.query.months as string, 10) || 6));

      const usageRecords = await Usage.find({ userId: req.user!.id })
        .sort({ month: -1 })
        .limit(months)
        .select('month reviewCount tokensConsumed estimatedCost')
        .lean();

      res.status(200).json({
        history: usageRecords.map((u) => ({
          month: u.month,
          reviewCount: u.reviewCount,
          tokensConsumed: u.tokensConsumed,
          estimatedCost: Math.round(u.estimatedCost * 100) / 100,
        })),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/usage/history]', message);
      res.status(500).json({ error: 'Failed to fetch usage history.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /me/stats — Personal analytics
// ---------------------------------------------------------------------------

meRouter.get('/me/stats', authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isDBConnected()) {
      res.status(200).json({ stats: null });
      return;
    }

    const userId = req.user!.id;

    // Run aggregations in parallel
    const [totalReviews, scoreAgg, categoryAgg, recentScores] = await Promise.all([
      Review.countDocuments({ userId }),
      Review.aggregate([
        { $match: { userId: new (await import('mongoose')).Types.ObjectId(userId) } },
        {
          $group: {
            _id: null,
            avgScore: { $avg: '$overallScore' },
            maxScore: { $max: '$overallScore' },
            minScore: { $min: '$overallScore' },
            totalIssues: { $sum: '$issuesCount' },
          },
        },
      ]),
      Review.aggregate([
        { $match: { userId: new (await import('mongoose')).Types.ObjectId(userId) } },
        { $unwind: '$categories' },
        { $group: { _id: '$categories', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 8 },
      ]),
      Review.find({ userId })
        .sort({ createdAt: -1 })
        .limit(10)
        .select('overallScore createdAt')
        .lean(),
    ]);

    if (totalReviews === 0) {
      res.status(200).json({
        stats: {
          totalReviews: 0,
          avgScore: null,
          maxScore: null,
          minScore: null,
          totalIssues: 0,
          trend: null,
          topCategories: [],
          recentScores: [],
        },
      });
      return;
    }

    const summary = scoreAgg[0] ?? {};

    // Trend: compare avg of last 5 vs previous 5
    let trend: 'improving' | 'declining' | 'stable' | null = null;
    if (recentScores.length >= 4) {
      const half = Math.floor(recentScores.length / 2);
      const recentHalf = recentScores.slice(0, half);
      const olderHalf = recentScores.slice(half);
      const recentAvg = recentHalf.reduce((s, r) => s + r.overallScore, 0) / recentHalf.length;
      const olderAvg = olderHalf.reduce((s, r) => s + r.overallScore, 0) / olderHalf.length;
      const delta = recentAvg - olderAvg;
      if (delta > 5) trend = 'improving';
      else if (delta < -5) trend = 'declining';
      else trend = 'stable';
    }

    res.status(200).json({
      stats: {
        totalReviews,
        avgScore: summary.avgScore != null ? Math.round(summary.avgScore * 10) / 10 : null,
        maxScore: summary.maxScore ?? null,
        minScore: summary.minScore ?? null,
        totalIssues: summary.totalIssues ?? 0,
        trend,
        topCategories: categoryAgg.map((c) => ({ category: c._id, count: c.count })),
        recentScores: recentScores.map((r) => ({
          score: r.overallScore,
          date: r.createdAt,
        })),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('[me/stats]', message);
    res.status(500).json({ error: 'Failed to fetch personal stats.' });
  }
});

// ---------------------------------------------------------------------------
// PATCH /me/profile — Update profile (displayName, email)
// ---------------------------------------------------------------------------

meRouter.patch(
  '/me/profile',
  authMiddleware,
  validateBody(updateProfileSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { displayName, email } = req.body;
      const updates: Record<string, unknown> = {};
      let emailChanged = false;

      if (displayName !== undefined) {
        updates.displayName = displayName.trim();
      }

      if (email !== undefined) {
        const normalizedEmail = email.toLowerCase().trim();
        const user = await User.findById(req.user!.id).lean();

        // Only process if email actually changed
        if (user && user.email !== normalizedEmail) {
          // Check for duplicate
          const existing = await User.findOne({ email: normalizedEmail }).lean();
          if (existing) {
            res.status(409).json({ error: 'An account with this email already exists.' });
            return;
          }

          updates.email = normalizedEmail;
          updates.emailVerified = false;

          // Generate new verification token
          const verificationToken = randomBytes(24).toString('hex');
          updates.emailVerificationTokenHash = createHash('sha256')
            .update(verificationToken)
            .digest('hex');
          const expiresAt = new Date();
          expiresAt.setHours(expiresAt.getHours() + 24);
          updates.emailVerificationExpiresAt = expiresAt;

          emailChanged = true;

          // Send verification email (fire-and-forget)
          sendVerificationEmail(normalizedEmail, verificationToken).catch((err) => {
            console.error('[me/profile] Verification email failed:', err.message);
          });
        }
      }

      if (Object.keys(updates).length === 0) {
        res.status(400).json({ error: 'No valid fields to update. Allowed: displayName, email.' });
        return;
      }

      await User.updateOne({ _id: req.user!.id }, updates);

      res.status(200).json({
        updated: Object.keys(updates).filter((k) => !k.startsWith('emailVerification')),
        emailChanged,
        message: emailChanged
          ? 'Profile updated. Please verify your new email address.'
          : 'Profile updated.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/profile]', message);
      res.status(500).json({ error: 'Failed to update profile.' });
    }
  },
);

// ---------------------------------------------------------------------------
// PATCH /me/notifications — Update notification preferences
// ---------------------------------------------------------------------------

meRouter.patch(
  '/me/notifications',
  authMiddleware,
  validateBody(updateNotificationsSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { emailOnAnalysisComplete, emailWeeklyDigest, emailSecurityAlerts } = req.body;
      const prefs: Record<string, boolean> = {};

      if (typeof emailOnAnalysisComplete === 'boolean')
        prefs['notificationPreferences.emailOnAnalysisComplete'] = emailOnAnalysisComplete;
      if (typeof emailWeeklyDigest === 'boolean')
        prefs['notificationPreferences.emailWeeklyDigest'] = emailWeeklyDigest;
      if (typeof emailSecurityAlerts === 'boolean')
        prefs['notificationPreferences.emailSecurityAlerts'] = emailSecurityAlerts;

      await User.updateOne({ _id: req.user!.id }, { $set: prefs });

      const user = await User.findById(req.user!.id).select('notificationPreferences').lean();

      res.status(200).json({
        notificationPreferences: user?.notificationPreferences ?? {
          emailOnAnalysisComplete: true,
          emailWeeklyDigest: true,
          emailSecurityAlerts: true,
        },
        message: 'Notification preferences updated.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/notifications]', message);
      res.status(500).json({ error: 'Failed to update notification preferences.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /me/webhooks/:index/test — Test a webhook
// ---------------------------------------------------------------------------

meRouter.post(
  '/me/webhooks/:index/test',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const index = parseInt(req.params.index as string, 10);
      if (isNaN(index) || index < 0) {
        res.status(400).json({ error: 'Invalid webhook index.' });
        return;
      }

      const user = await User.findById(req.user!.id).select('webhooks').lean();
      if (!user?.webhooks || index >= user.webhooks.length) {
        res.status(404).json({ error: 'Webhook not found at this index.' });
        return;
      }

      const webhook = user.webhooks[index];
      const testPayload = {
        event: 'webhook_test',
        timestamp: new Date().toISOString(),
        message: 'This is a test payload from AI Design Reviewer.',
        webhook: { url: webhook.url, events: webhook.events, label: webhook.label },
      };

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10_000);

        const response = await fetch(webhook.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(testPayload),
          signal: controller.signal,
        });

        clearTimeout(timeout);

        res.status(200).json({
          success: response.ok,
          statusCode: response.status,
          message: response.ok
            ? 'Test payload delivered successfully.'
            : `Webhook returned HTTP ${response.status}.`,
        });
      } catch (fetchErr: unknown) {
        const errMsg = fetchErr instanceof Error ? fetchErr.message : 'Unknown error';
        res.status(200).json({
          success: false,
          statusCode: null,
          error: errMsg,
          message: 'Failed to reach webhook URL.',
        });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/webhooks/test]', message);
      res.status(500).json({ error: 'Failed to test webhook.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /me/data-export — GDPR: export all user data as JSON
// ---------------------------------------------------------------------------

meRouter.post(
  '/me/data-export',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const userId = req.user!.id;

      // Fetch small collections in parallel; reviews streamed via cursor below
      const [user, usageRecords, team] = await Promise.all([
        User.findById(userId)
          .select('-passwordHash -apiKeyHash -emailVerificationTokenHash')
          .lean(),
        Usage.find({ userId }).sort({ month: -1 }).lean(),
        Team.findOne({ 'members.userId': userId, isActive: true })
          .select('name slug members')
          .lean(),
      ]);

      if (!user) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      logAudit({
        action: 'data_exported',
        actorId: userId,
        targetType: 'user',
        targetId: userId,
        ip: req.ip,
      });

      // Stream JSON response — reviews can be large, so we cursor through them
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="data-export.json"');
      res.status(200);

      // Write opening structure + profile + reviews array start
      const profileData = {
        id: user._id.toString(),
        email: user.email,
        displayName: user.displayName,
        tier: user.tier,
        emailVerified: user.emailVerified ?? false,
        isActive: user.isActive,
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt,
        lastAnalysisAt: user.lastAnalysisAt,
        preferences: {
          severityThreshold: user.severityThreshold ?? 'ALL',
          preferredIndustry: user.preferredIndustry ?? 'general',
        },
        notificationPreferences: user.notificationPreferences ?? null,
        designTokens: user.designTokens ?? null,
        webhooks: (user.webhooks ?? []).map(
          (w: { url: string; events: string[]; label?: string; active: boolean }) => ({
            url: w.url,
            events: w.events,
            label: w.label,
            active: w.active,
          }),
        ),
      };

      res.write('{"exportedAt":' + JSON.stringify(new Date().toISOString()));
      res.write(',"format":"GDPR_DATA_EXPORT_V1"');
      res.write(',"profile":' + JSON.stringify(profileData));
      res.write(',"reviews":[');

      // Stream reviews via cursor — constant memory
      const cursor = Review.find({ userId }).sort({ createdAt: -1 }).lean().cursor();
      let isFirst = true;

      for await (const r of cursor) {
        const reviewObj = {
          id: r._id.toString(),
          frameName: r.frameName,
          frameSize: r.frameSize,
          overallScore: r.overallScore,
          categoryScores: r.categoryScores,
          issuesCount: r.issuesCount,
          categories: r.categories,
          aiModel: r.aiModel,
          inputTokens: r.inputTokens,
          outputTokens: r.outputTokens,
          estimatedCost: r.estimatedCost,
          latencyMs: r.latencyMs,
          reviewStatus: r.reviewStatus,
          tags: r.tags ?? [],
          pinned: r.pinned ?? false,
          archived: r.archived ?? false,
          notes: r.notes ?? [],
          createdAt: r.createdAt,
        };
        res.write((isFirst ? '' : ',') + JSON.stringify(reviewObj));
        isFirst = false;
      }

      // Close reviews array, write small collections, close object
      const usageData = usageRecords.map((u) => ({
        month: u.month,
        reviewCount: u.reviewCount,
        tokensConsumed: u.tokensConsumed,
        estimatedCost: u.estimatedCost,
      }));

      const teamData = team
        ? {
            name: team.name,
            role: team.members.find((m) => m.userId.toString() === userId)?.role ?? 'member',
          }
        : null;

      res.write('],"usage":' + JSON.stringify(usageData));
      res.write(',"team":' + JSON.stringify(teamData));
      res.write('}');
      res.end();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/data-export]', message);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to export data.' });
      } else {
        res.end();
      }
    }
  },
);

// ---------------------------------------------------------------------------
// POST /me/notifications/test — Send a test notification (dry-run)
// ---------------------------------------------------------------------------

meRouter.post(
  '/me/notifications/test',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { type } = req.body ?? {};
      const validTypes = ['analysis_complete', 'weekly_digest', 'security_alert'];

      if (!type || !validTypes.includes(type)) {
        res.status(400).json({
          error: `"type" must be one of: ${validTypes.join(', ')}`,
        });
        return;
      }

      // Import scheduler functions dynamically to avoid circular deps
      const { sendAnalysisCompleteNotification, sendSecurityAlert } =
        await import('../services/scheduler');

      let sent = false;
      if (type === 'analysis_complete') {
        sent = await sendAnalysisCompleteNotification(req.user!.id, {
          frameName: 'Test Frame',
          overallScore: 85,
          issuesCount: 3,
        });
      } else if (type === 'security_alert') {
        sent = await sendSecurityAlert(req.user!.id, 'test_alert', {
          message: 'This is a test security alert.',
        });
      } else {
        // weekly_digest — just indicate it would be queued
        sent = true;
        console.log(
          JSON.stringify({
            _type: 'notification',
            kind: 'weekly_digest_test',
            userId: req.user!.id,
          }),
        );
      }

      res.status(200).json({
        sent,
        type,
        message: sent
          ? `Test ${type} notification triggered (check server logs).`
          : 'Notification skipped — user has opted out or not found.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/notifications/test]', message);
      res.status(500).json({ error: 'Failed to send test notification.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /me/webhooks/secret — Generate or rotate webhook signing secret
// ---------------------------------------------------------------------------

meRouter.post(
  '/me/webhooks/secret',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const secret = randomBytes(32).toString('hex');
      await User.updateOne({ _id: req.user!.id }, { webhookSecret: secret });

      res.status(200).json({
        webhookSecret: secret,
        message:
          'Webhook signing secret generated. All outgoing webhooks will include X-Signature header.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/webhooks/secret]', message);
      res.status(500).json({ error: 'Failed to generate webhook secret.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /me/webhooks/secret — View current webhook signing secret
// ---------------------------------------------------------------------------

meRouter.get(
  '/me/webhooks/secret',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const user = await User.findById(req.user!.id).select('webhookSecret').lean();
      res.status(200).json({
        webhookSecret: user?.webhookSecret ?? null,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/webhooks/secret-get]', message);
      res.status(500).json({ error: 'Failed to fetch webhook secret.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /me/webhooks/:index/deliveries — Webhook delivery history
// ---------------------------------------------------------------------------

meRouter.get(
  '/me/webhooks/:index/deliveries',
  authMiddleware,
  validateQuery(deliveriesQuerySchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(200).json({ deliveries: [] });
        return;
      }

      const index = parseInt(req.params.index as string, 10);
      if (isNaN(index) || index < 0) {
        res.status(400).json({ error: 'Invalid webhook index.' });
        return;
      }

      const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));
      const skip = (page - 1) * limit;

      const [deliveries, total] = await Promise.all([
        WebhookDelivery.find({ userId: req.user!.id, webhookIndex: index })
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        WebhookDelivery.countDocuments({ userId: req.user!.id, webhookIndex: index }),
      ]);

      res.status(200).json({
        deliveries: deliveries.map((d) => ({
          id: d._id.toString(),
          event: d.event,
          url: d.url,
          success: d.success,
          statusCode: d.statusCode,
          error: d.error ?? null,
          latencyMs: d.latencyMs,
          createdAt: d.createdAt,
        })),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/webhooks/deliveries]', message);
      res.status(500).json({ error: 'Failed to fetch webhook deliveries.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /me/quota — Proactive quota status check
// ---------------------------------------------------------------------------

const MONTHLY_LIMITS: Record<string, number> = {
  free: 10,
  pro: 200,
  team: Infinity,
};

meRouter.get('/me/quota', authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    const tier = req.user!.tier;
    const limit = MONTHLY_LIMITS[tier] ?? 10;
    const month = new Date().toISOString().slice(0, 7);

    let used = 0;
    if (isDBConnected()) {
      const usage = await Usage.findOne({ userId: req.user!.id, month }).lean();
      used = usage?.reviewCount ?? 0;
    }

    const remaining = limit === Infinity ? Infinity : Math.max(0, limit - used);
    const percentUsed = limit === Infinity ? 0 : Math.round((used / limit) * 100);
    const warning = limit !== Infinity && percentUsed >= 80;

    res.status(200).json({
      tier,
      month,
      used,
      limit: limit === Infinity ? 'unlimited' : limit,
      remaining: limit === Infinity ? 'unlimited' : remaining,
      percentUsed,
      warning,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('[me/quota]', message);
    res.status(500).json({ error: 'Failed to fetch quota status.' });
  }
});

// ---------------------------------------------------------------------------
// POST /me/webhooks/:index/replay — Replay a failed webhook delivery
// ---------------------------------------------------------------------------

meRouter.post(
  '/me/webhooks/:index/replay',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const index = parseInt(req.params.index as string, 10);
      if (isNaN(index) || index < 0) {
        res.status(400).json({ error: 'Invalid webhook index.' });
        return;
      }

      const { deliveryId } = req.body ?? {};
      if (!deliveryId || typeof deliveryId !== 'string') {
        res.status(400).json({ error: '"deliveryId" is required.' });
        return;
      }

      const delivery = await WebhookDelivery.findOne({
        _id: deliveryId,
        userId: req.user!.id,
        webhookIndex: index,
      }).lean();

      if (!delivery) {
        res.status(404).json({ error: 'Delivery not found.' });
        return;
      }

      if (!delivery.payload) {
        res
          .status(400)
          .json({
            error:
              'No payload stored for this delivery (successful deliveries do not retain payloads).',
          });
        return;
      }

      // Re-dispatch
      const user = await User.findById(req.user!.id).select('webhooks webhookSecret').lean();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': 'AIDesignReviewer-Webhook/1.0',
      };

      if (user?.webhookSecret) {
        const { createHmac } = await import('crypto');
        headers['X-Signature'] =
          `sha256=${createHmac('sha256', user.webhookSecret).update(delivery.payload).digest('hex')}`;
      }

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10_000);

        const response = await fetch(delivery.url, {
          method: 'POST',
          headers,
          body: delivery.payload,
          signal: controller.signal,
        });

        clearTimeout(timeout);

        // Record as new delivery
        WebhookDelivery.create({
          userId: req.user!.id,
          webhookIndex: index,
          event: delivery.event,
          url: delivery.url,
          success: response.ok,
          statusCode: response.status,
          latencyMs: 0,
          payload: response.ok ? undefined : delivery.payload,
          retryCount: 0,
          retryExhausted: false,
        }).catch((err: unknown) => {
          console.error(
            '[me] Failed to record replay delivery:',
            err instanceof Error ? err.message : err,
          );
        });

        res.status(200).json({
          success: response.ok,
          statusCode: response.status,
          message: response.ok
            ? 'Replay delivered successfully.'
            : `Replay returned HTTP ${response.status}.`,
        });
      } catch (fetchErr: unknown) {
        const errMsg = fetchErr instanceof Error ? fetchErr.message : 'Unknown error';
        res.status(200).json({
          success: false,
          error: errMsg,
          message: 'Failed to replay webhook.',
        });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[me/webhooks/replay]', message);
      res.status(500).json({ error: 'Failed to replay webhook.' });
    }
  },
);
