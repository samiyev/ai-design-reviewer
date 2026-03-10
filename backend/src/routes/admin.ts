import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import { validateBody, validateQuery } from '../middleware/validate';
import { adminUserUpdateSchema, auditLogsQuerySchema } from '../middleware/schemas';
import { isDBConnected } from '../db/connection';
import { User, Usage, Review, AuditLog } from '../db/models';
import { getMetrics } from '../middleware/metrics';
import { getCounters } from '../services/analytics';
import { logAudit } from '../services/audit';
import { sendWeeklyDigests } from '../services/scheduler';
import { retryFailedWebhooks } from '../services/webhook-dispatch';

export const adminRouter = Router();

// ---------------------------------------------------------------------------
// Admin guard — only allows specific admin user IDs
// ---------------------------------------------------------------------------

const ADMIN_IDS = new Set(
  (process.env.ADMIN_USER_IDS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

function isAdmin(userId: string): boolean {
  return ADMIN_IDS.has(userId);
}

// ---------------------------------------------------------------------------
// GET /admin/stats — Dashboard metrics for admin
// ---------------------------------------------------------------------------

adminRouter.get(
  '/admin/stats',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isAdmin(req.user!.id)) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }

      if (!isDBConnected()) {
        // Return in-memory metrics only
        res.status(200).json({
          db: false,
          apiMetrics: getMetrics(),
          analyticsCounters: getCounters(),
        });
        return;
      }

      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const weekStart = new Date(todayStart);
      weekStart.setDate(weekStart.getDate() - 7);
      const monthKey = now.toISOString().slice(0, 7);

      // Run all DB queries in parallel
      const [
        totalUsers,
        usersByTier,
        reviewsToday,
        reviewsThisWeek,
        reviewsThisMonth,
        recentReviews,
        monthlyUsage,
      ] = await Promise.all([
        User.countDocuments({ isActive: true }),
        User.aggregate([
          { $match: { isActive: true } },
          { $group: { _id: '$tier', count: { $sum: 1 } } },
        ]),
        Review.countDocuments({ createdAt: { $gte: todayStart } }),
        Review.countDocuments({ createdAt: { $gte: weekStart } }),
        Review.countDocuments({ createdAt: { $gte: new Date(`${monthKey}-01`) } }),
        Review.find()
          .sort({ createdAt: -1 })
          .limit(10)
          .select('frameName overallScore issuesCount aiModel latencyMs estimatedCost createdAt')
          .lean(),
        Usage.aggregate([
          { $match: { month: monthKey } },
          {
            $group: {
              _id: null,
              totalReviews: { $sum: '$reviewCount' },
              totalTokens: { $sum: '$tokensConsumed' },
              totalCost: { $sum: '$estimatedCost' },
            },
          },
        ]),
      ]);

      // Category distribution from recent reviews
      const categoryDistribution = await Review.aggregate([
        { $match: { createdAt: { $gte: weekStart } } },
        { $unwind: '$categories' },
        { $group: { _id: '$categories', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]);

      // Average score this month
      const avgScore = await Review.aggregate([
        { $match: { createdAt: { $gte: new Date(`${monthKey}-01`) } } },
        { $group: { _id: null, avgScore: { $avg: '$overallScore' } } },
      ]);

      const tierMap: Record<string, number> = {};
      for (const t of usersByTier) {
        tierMap[t._id] = t.count;
      }

      const usageSummary = monthlyUsage[0] ?? { totalReviews: 0, totalTokens: 0, totalCost: 0 };

      res.status(200).json({
        db: true,
        users: {
          total: totalUsers,
          byTier: tierMap,
        },
        reviews: {
          today: reviewsToday,
          thisWeek: reviewsThisWeek,
          thisMonth: reviewsThisMonth,
          avgScore: avgScore[0]?.avgScore ? Math.round(avgScore[0].avgScore * 10) / 10 : null,
          categoryDistribution: categoryDistribution.map((c) => ({
            category: c._id,
            count: c.count,
          })),
        },
        usage: {
          month: monthKey,
          totalReviews: usageSummary.totalReviews,
          totalTokens: usageSummary.totalTokens,
          totalCost: Math.round(usageSummary.totalCost * 100) / 100,
        },
        recentReviews,
        apiMetrics: getMetrics(),
        analyticsCounters: getCounters(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[admin/stats]', message);
      res.status(500).json({ error: 'Failed to fetch admin stats.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /admin/funnel — Conversion funnel analytics
// ---------------------------------------------------------------------------

adminRouter.get(
  '/admin/funnel',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isAdmin(req.user!.id)) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }

      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      // Total users by tier
      const tierCounts = await User.aggregate([
        { $match: { isActive: true } },
        { $group: { _id: '$tier', count: { $sum: 1 } } },
      ]);
      const tiers: Record<string, number> = {};
      for (const t of tierCounts) tiers[t._id] = t.count;

      const totalUsers = Object.values(tiers).reduce((a, b) => a + b, 0);
      const freeUsers = tiers.free ?? 0;
      const proUsers = tiers.pro ?? 0;
      const teamUsers = tiers.team ?? 0;
      const paidUsers = proUsers + teamUsers;

      // Users with trial active
      const trialActive = await User.countDocuments({
        trialEndsAt: { $gt: new Date() },
        tier: 'pro',
        lemonSqueezySubscriptionId: { $exists: false },
      });

      // Users with at least 1 review (activated)
      const activatedUsers = await Review.distinct('userId');
      const activatedCount = activatedUsers.length;

      // Conversion rates
      const freeToTrialRate = totalUsers > 0 ? trialActive / totalUsers : 0;
      const trialToPaidRate =
        trialActive + paidUsers > 0 ? paidUsers / (trialActive + paidUsers) : 0;
      const overallConversion = totalUsers > 0 ? paidUsers / totalUsers : 0;
      const activationRate = totalUsers > 0 ? activatedCount / totalUsers : 0;

      res.status(200).json({
        funnel: {
          totalUsers,
          freeUsers,
          trialActive,
          proUsers,
          teamUsers,
          paidUsers,
          activatedUsers: activatedCount,
        },
        rates: {
          activation: Math.round(activationRate * 1000) / 10,
          freeToTrial: Math.round(freeToTrialRate * 1000) / 10,
          trialToPaid: Math.round(trialToPaidRate * 1000) / 10,
          overallConversion: Math.round(overallConversion * 1000) / 10,
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[admin/funnel]', message);
      res.status(500).json({ error: 'Failed to fetch funnel data.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /admin/retention — Weekly active users + cohort data
// ---------------------------------------------------------------------------

adminRouter.get(
  '/admin/retention',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isAdmin(req.user!.id)) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }

      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const weeks = Math.min(12, Math.max(4, parseInt(req.query.weeks as string, 10) || 8));

      // WAU for each of the last N weeks
      const wauTimeline: Array<{ weekStart: string; activeUsers: number; reviews: number }> = [];

      for (let i = weeks - 1; i >= 0; i--) {
        const weekEnd = new Date();
        weekEnd.setDate(weekEnd.getDate() - i * 7);
        weekEnd.setHours(23, 59, 59, 999);

        const weekStart = new Date(weekEnd);
        weekStart.setDate(weekStart.getDate() - 6);
        weekStart.setHours(0, 0, 0, 0);

        const [distinctUsers, reviewCount] = await Promise.all([
          Review.distinct('userId', {
            createdAt: { $gte: weekStart, $lte: weekEnd },
          }),
          Review.countDocuments({
            createdAt: { $gte: weekStart, $lte: weekEnd },
          }),
        ]);

        wauTimeline.push({
          weekStart: weekStart.toISOString().split('T')[0],
          activeUsers: distinctUsers.length,
          reviews: reviewCount,
        });
      }

      // Current week active users
      const currentWeekStart = new Date();
      currentWeekStart.setDate(currentWeekStart.getDate() - currentWeekStart.getDay());
      currentWeekStart.setHours(0, 0, 0, 0);

      const currentWAU = await Review.distinct('userId', {
        createdAt: { $gte: currentWeekStart },
      });

      // Total registered users
      const totalUsers = await User.countDocuments({ isActive: true });

      res.status(200).json({
        currentWAU: currentWAU.length,
        totalUsers,
        wauRate: totalUsers > 0 ? Math.round((currentWAU.length / totalUsers) * 1000) / 10 : 0,
        timeline: wauTimeline,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[admin/retention]', message);
      res.status(500).json({ error: 'Failed to fetch retention data.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /admin/users — Paginated user list with filters
// ---------------------------------------------------------------------------

adminRouter.get(
  '/admin/users',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isAdmin(req.user!.id)) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }

      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));
      const skip = (page - 1) * limit;

      // Build filter
      const filter: Record<string, unknown> = {};
      if (req.query.tier && ['free', 'pro', 'team'].includes(req.query.tier as string)) {
        filter.tier = req.query.tier;
      }
      if (req.query.active === 'true') filter.isActive = true;
      if (req.query.active === 'false') filter.isActive = false;
      if (req.query.verified === 'true') filter.emailVerified = true;
      if (req.query.verified === 'false') filter.emailVerified = false;
      if (req.query.search && typeof req.query.search === 'string') {
        const searchRegex = new RegExp(
          req.query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
          'i',
        );
        filter.$or = [{ email: searchRegex }, { displayName: searchRegex }];
      }

      const [users, total] = await Promise.all([
        User.find(filter)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .select(
            'email displayName tier isActive emailVerified lastLoginAt lastAnalysisAt createdAt',
          )
          .lean(),
        User.countDocuments(filter),
      ]);

      res.status(200).json({
        users: users.map((u) => ({
          id: u._id.toString(),
          email: u.email,
          displayName: u.displayName,
          tier: u.tier,
          isActive: u.isActive,
          emailVerified: u.emailVerified ?? false,
          lastLoginAt: u.lastLoginAt,
          lastAnalysisAt: u.lastAnalysisAt,
          createdAt: u.createdAt,
        })),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[admin/users]', message);
      res.status(500).json({ error: 'Failed to fetch users.' });
    }
  },
);

// ---------------------------------------------------------------------------
// PATCH /admin/users/:id — Update user (deactivate, change tier)
// ---------------------------------------------------------------------------

adminRouter.patch(
  '/admin/users/:id',
  authMiddleware,
  validateBody(adminUserUpdateSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isAdmin(req.user!.id)) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }

      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { id } = req.params;
      const { isActive, tier } = req.body;

      const update: Record<string, unknown> = {};
      if (typeof isActive === 'boolean') update.isActive = isActive;
      if (tier) update.tier = tier;

      const result = await User.updateOne({ _id: id }, update);
      if (result.matchedCount === 0) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      logAudit({
        action: 'admin_user_updated',
        actorId: req.user!.id,
        targetType: 'user',
        targetId: id as string,
        metadata: update,
        ip: req.ip,
      });

      res.status(200).json({ message: 'User updated.', updated: update });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[admin/users/:id]', message);
      res.status(500).json({ error: 'Failed to update user.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /admin/audit-logs — Paginated audit trail with filters
// ---------------------------------------------------------------------------

adminRouter.get(
  '/admin/audit-logs',
  authMiddleware,
  validateQuery(auditLogsQuerySchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isAdmin(req.user!.id)) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }

      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 50));
      const skip = (page - 1) * limit;

      const filter: Record<string, unknown> = {};

      if (req.query.action && typeof req.query.action === 'string') {
        filter.action = req.query.action;
      }
      if (req.query.actorId && typeof req.query.actorId === 'string') {
        filter.actorId = req.query.actorId;
      }
      if (req.query.targetType && typeof req.query.targetType === 'string') {
        filter.targetType = req.query.targetType;
      }

      // Date range
      const dateFilter: Record<string, Date> = {};
      if (req.query.from && typeof req.query.from === 'string') {
        const from = new Date(req.query.from);
        if (!isNaN(from.getTime())) dateFilter.$gte = from;
      }
      if (req.query.to && typeof req.query.to === 'string') {
        const to = new Date(req.query.to);
        if (!isNaN(to.getTime())) dateFilter.$lte = to;
      }
      if (Object.keys(dateFilter).length > 0) {
        filter.createdAt = dateFilter;
      }

      const [logs, total] = await Promise.all([
        AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        AuditLog.countDocuments(filter),
      ]);

      res.status(200).json({
        logs: logs.map((l) => ({
          id: l._id.toString(),
          action: l.action,
          actorId: l.actorId.toString(),
          targetType: l.targetType,
          targetId: l.targetId ?? null,
          metadata: l.metadata,
          ip: l.ip ?? null,
          createdAt: l.createdAt,
        })),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[admin/audit-logs]', message);
      res.status(500).json({ error: 'Failed to fetch audit logs.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /admin/scheduler/trigger — Manually trigger a scheduled job
// ---------------------------------------------------------------------------

adminRouter.post(
  '/admin/scheduler/trigger',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isAdmin(req.user!.id)) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }

      const { job } = req.body;
      if (!job || typeof job !== 'string') {
        res
          .status(400)
          .json({ error: '"job" is required. Valid: weekly_digest, webhook_retries.' });
        return;
      }

      if (job === 'weekly_digest') {
        const result = await sendWeeklyDigests();
        res.status(200).json({ job, result });
      } else if (job === 'webhook_retries') {
        const result = await retryFailedWebhooks();
        res.status(200).json({ job, result });
      } else {
        res
          .status(400)
          .json({ error: `Unknown job "${job}". Valid: weekly_digest, webhook_retries.` });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[admin/scheduler-trigger]', message);
      res.status(500).json({ error: 'Failed to trigger scheduled job.' });
    }
  },
);
