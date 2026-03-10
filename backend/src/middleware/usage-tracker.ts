import { Request, Response, NextFunction } from 'express';
import { isDBConnected } from '../db/connection';
import { Usage } from '../db/models';
import type { UserTier } from './auth';

// ---------------------------------------------------------------------------
// Monthly limits per tier
// ---------------------------------------------------------------------------

const MONTHLY_LIMITS: Record<UserTier, number> = {
  free: parseInt(process.env.MONTHLY_LIMIT_FREE ?? '10', 10) || 10,
  pro: parseInt(process.env.MONTHLY_LIMIT_PRO ?? '200', 10) || 200,
  team: Infinity, // unlimited
};

// ---------------------------------------------------------------------------
// In-memory fallback (for dev/testing without MongoDB)
// ---------------------------------------------------------------------------

interface UsageRecord {
  count: number;
  month: string;
}

const memStore = new Map<string, UsageRecord>();

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getMemRecord(userId: string): UsageRecord {
  const month = currentMonth();
  let rec = memStore.get(userId);
  if (!rec || rec.month !== month) {
    rec = { count: 0, month };
    memStore.set(userId, rec);
  }
  return rec;
}

// ---------------------------------------------------------------------------
// Public helpers
// ---------------------------------------------------------------------------

export async function getUsageForTier(
  userId: string,
  tier: UserTier,
): Promise<{ used: number; limit: number; remaining: number }> {
  const limit = MONTHLY_LIMITS[tier];
  let used: number;

  if (isDBConnected()) {
    const month = currentMonth();
    const rec = await Usage.findOne({ userId, month }).lean();
    used = rec?.reviewCount ?? 0;
  } else {
    used = getMemRecord(userId).count;
  }

  return {
    used,
    limit: limit === Infinity ? -1 : limit,
    remaining: limit === Infinity ? -1 : Math.max(0, limit - used),
  };
}

export async function incrementUsage(
  userId: string,
  tokenData?: { inputTokens: number; outputTokens: number; estimatedCost: number },
): Promise<void> {
  if (isDBConnected()) {
    const month = currentMonth();
    await Usage.findOneAndUpdate(
      { userId, month },
      {
        $inc: {
          reviewCount: 1,
          tokensConsumed: (tokenData?.inputTokens ?? 0) + (tokenData?.outputTokens ?? 0),
          estimatedCost: tokenData?.estimatedCost ?? 0,
        },
      },
      { upsert: true },
    );
  } else {
    const rec = getMemRecord(userId);
    rec.count += 1;
  }
}

// ---------------------------------------------------------------------------
// Middleware — check monthly limits before proceeding
// ---------------------------------------------------------------------------

export function usageTracker(req: Request, res: Response, next: NextFunction): void {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: 'Unauthenticated' });
    return;
  }

  const tier = user.tier;
  const limit = MONTHLY_LIMITS[tier];

  // Unlimited tier — skip check
  if (limit === Infinity) {
    next();
    return;
  }

  if (isDBConnected()) {
    const month = currentMonth();
    Usage.findOne({ userId: user.id, month })
      .lean()
      .then((rec) => {
        const used = rec?.reviewCount ?? 0;
        if (used >= limit) {
          res.status(429).json({
            error: 'Monthly usage limit exceeded',
            message: `Your "${tier}" plan allows ${limit} analyses per month. You have used ${used}. Remaining: 0. Please upgrade or wait until next month.`,
          });
          return;
        }
        next();
      })
      .catch((err) => {
        console.error('[usage] DB check failed, allowing request:', err.message);
        next(); // fail open
      });
  } else {
    const rec = getMemRecord(user.id);
    if (rec.count >= limit) {
      const { used, remaining } = {
        used: rec.count,
        remaining: Math.max(0, limit - rec.count),
      };
      res.status(429).json({
        error: 'Monthly usage limit exceeded',
        message: `Your "${tier}" plan allows ${limit} analyses per month. You have used ${used}. Remaining: ${remaining}. Please upgrade or wait until next month.`,
      });
      return;
    }
    next();
  }
}
