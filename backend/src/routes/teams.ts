import { Router, Request, Response } from 'express';
import { randomBytes } from 'crypto';
import { Types } from 'mongoose';
import { authMiddleware } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { createTeamSchema, teamInviteSchema, teamAcceptSchema } from '../middleware/schemas';
import { isDBConnected } from '../db/connection';
import { Team, User, Review } from '../db/models';
import type { IReview } from '../db/models';
import { trackEvent } from '../services/analytics';
import { sendTeamInviteEmail } from '../services/email';

export const teamsRouter = Router();

// ---------------------------------------------------------------------------
// POST /teams — Create a new team
// ---------------------------------------------------------------------------

teamsRouter.post(
  '/teams',
  authMiddleware,
  validateBody(createTeamSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { name } = req.body;

      // Check user isn't already in a team
      const existing = await Team.findOne({
        'members.userId': req.user!.id,
        isActive: true,
      }).lean();

      if (existing) {
        res.status(409).json({ error: 'You are already a member of a team.' });
        return;
      }

      const team = await Team.create({
        name: name.trim(),
        members: [
          {
            userId: req.user!.id,
            role: 'owner',
            joinedAt: new Date(),
          },
        ],
      });

      // Upgrade user to team tier
      await User.updateOne({ _id: req.user!.id }, { tier: 'team' });

      trackEvent('team_created', req.user!.id, { teamId: team._id.toString(), name: team.name });

      res.status(201).json({
        id: team._id.toString(),
        name: team.name,
        members: team.members.length,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[teams/create]', message);
      res.status(500).json({ error: 'Failed to create team.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /teams/me — Get current user's team
// ---------------------------------------------------------------------------

teamsRouter.get('/teams/me', authMiddleware, async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isDBConnected()) {
      res.status(200).json({ team: null });
      return;
    }

    const team = await Team.findOne({
      'members.userId': req.user!.id,
      isActive: true,
    }).populate('members.userId', 'email displayName tier');

    if (!team) {
      res.status(200).json({ team: null });
      return;
    }

    const myRole = team.members.find((m) => m.userId.toString() === req.user!.id)?.role;

    res.status(200).json({
      team: {
        id: team._id.toString(),
        name: team.name,
        myRole,
        memberCount: team.members.length,
        maxMembers: team.maxMembers,
        members: team.members.map((m) => ({
          userId: m.userId.toString(),
          role: m.role,
          joinedAt: m.joinedAt,
        })),
        pendingInvites:
          myRole === 'owner' || myRole === 'admin'
            ? team.invites
                .filter((i) => i.expiresAt > new Date())
                .map((i) => ({ email: i.email, role: i.role, expiresAt: i.expiresAt }))
            : [],
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('[teams/me]', message);
    res.status(500).json({ error: 'Failed to fetch team.' });
  }
});

// ---------------------------------------------------------------------------
// POST /teams/invite — Invite a member
// ---------------------------------------------------------------------------

teamsRouter.post(
  '/teams/invite',
  authMiddleware,
  validateBody(teamInviteSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { email, role } = req.body;
      const inviteRole = role === 'admin' ? 'admin' : 'member';

      const team = await Team.findOne({
        'members.userId': req.user!.id,
        isActive: true,
      });

      if (!team) {
        res.status(404).json({ error: 'You are not in a team.' });
        return;
      }

      const myRole = team.members.find((m) => m.userId.toString() === req.user!.id)?.role;

      if (myRole !== 'owner' && myRole !== 'admin') {
        res.status(403).json({ error: 'Only owners and admins can invite members.' });
        return;
      }

      if (team.members.length >= team.maxMembers) {
        res
          .status(400)
          .json({ error: `Team has reached the maximum of ${team.maxMembers} members.` });
        return;
      }

      // Generate invite token (48 hex chars)
      const token = randomBytes(24).toString('hex');
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 7); // 7 days

      team.invites.push({
        token,
        email: email.toLowerCase().trim(),
        role: inviteRole,
        createdAt: new Date(),
        expiresAt,
      });

      await team.save();

      // Send invite email (fire-and-forget)
      const inviterUser = await User.findById(req.user!.id).select('email').lean();
      sendTeamInviteEmail(
        email.toLowerCase().trim(),
        team.name,
        inviterUser?.email ?? 'A teammate',
        token,
      ).catch((err) => {
        console.error('[teams/invite] Email failed:', err.message);
      });

      res.status(200).json({
        inviteToken: token,
        email: email.toLowerCase().trim(),
        expiresAt,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[teams/invite]', message);
      res.status(500).json({ error: 'Failed to create invite.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /teams/accept — Accept an invite
// ---------------------------------------------------------------------------

teamsRouter.post(
  '/teams/accept',
  authMiddleware,
  validateBody(teamAcceptSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { token } = req.body;

      // Check user isn't already in a team
      const existingTeam = await Team.findOne({
        'members.userId': req.user!.id,
        isActive: true,
      }).lean();

      if (existingTeam) {
        res
          .status(409)
          .json({ error: 'You are already a member of a team. Leave your current team first.' });
        return;
      }

      // Find team with this invite token
      const team = await Team.findOne({
        'invites.token': token,
        isActive: true,
      });

      if (!team) {
        res.status(404).json({ error: 'Invalid or expired invite.' });
        return;
      }

      const invite = team.invites.find((i) => i.token === token);
      if (!invite || invite.expiresAt < new Date()) {
        res.status(404).json({ error: 'Invite has expired.' });
        return;
      }

      // Add user to team
      team.members.push({
        userId: new Types.ObjectId(req.user!.id),
        role: invite.role,
        joinedAt: new Date(),
      });

      // Remove used invite
      team.invites = team.invites.filter((i) => i.token !== token);

      await team.save();

      // Upgrade user to team tier
      await User.updateOne({ _id: req.user!.id }, { tier: 'team' });

      trackEvent('team_member_joined', req.user!.id, {
        teamId: team._id.toString(),
        role: invite.role,
      });

      res.status(200).json({
        teamId: team._id.toString(),
        teamName: team.name,
        role: invite.role,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[teams/accept]', message);
      res.status(500).json({ error: 'Failed to accept invite.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /teams/leave — Leave a team
// ---------------------------------------------------------------------------

teamsRouter.post(
  '/teams/leave',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const team = await Team.findOne({
        'members.userId': req.user!.id,
        isActive: true,
      });

      if (!team) {
        res.status(404).json({ error: 'You are not in a team.' });
        return;
      }

      const member = team.members.find((m) => m.userId.toString() === req.user!.id);

      if (member?.role === 'owner') {
        res
          .status(400)
          .json({ error: 'Team owner cannot leave. Transfer ownership or delete the team.' });
        return;
      }

      team.members = team.members.filter((m) => m.userId.toString() !== req.user!.id);

      await team.save();

      // Downgrade user to free tier
      await User.updateOne({ _id: req.user!.id }, { tier: 'free' });

      trackEvent('team_member_left', req.user!.id, { teamId: team._id.toString() });

      res.status(200).json({ message: 'You have left the team.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[teams/leave]', message);
      res.status(500).json({ error: 'Failed to leave team.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /teams/me/reviews — Shared review history across team members
// ---------------------------------------------------------------------------

teamsRouter.get(
  '/teams/me/reviews',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(200).json({ reviews: [], total: 0, page: 1, pageSize: 20 });
        return;
      }

      const team = await Team.findOne({
        'members.userId': req.user!.id,
        isActive: true,
      }).lean();

      if (!team) {
        res.status(404).json({ error: 'You are not in a team.' });
        return;
      }

      const memberIds = team.members.map((m) => m.userId);

      const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
      const pageSize = Math.min(50, Math.max(1, parseInt(req.query.pageSize as string, 10) || 20));
      const skip = (page - 1) * pageSize;

      // Fetch member display names for enriching reviews
      const members = await User.find({ _id: { $in: memberIds } })
        .select('_id displayName email')
        .lean();
      const memberMap = new Map(
        members.map((m) => [m._id.toString(), m.displayName || m.email || 'Unknown']),
      );

      const [reviews, total] = await Promise.all([
        Review.find({ userId: { $in: memberIds } })
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(pageSize)
          .select(
            'userId frameName frameSize overallScore categoryScores issuesCount categories aiModel latencyMs createdAt',
          )
          .lean(),
        Review.countDocuments({ userId: { $in: memberIds } }),
      ]);

      res.status(200).json({
        teamName: team.name,
        reviews: reviews.map((r) => ({
          id: r._id.toString(),
          userId: r.userId.toString(),
          memberName: memberMap.get(r.userId.toString()) ?? 'Unknown',
          frameName: r.frameName,
          frameSize: r.frameSize,
          overallScore: r.overallScore,
          categoryScores: r.categoryScores,
          issuesCount: r.issuesCount,
          categories: r.categories,
          aiModel: r.aiModel,
          latencyMs: r.latencyMs,
          createdAt: r.createdAt,
        })),
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[teams/reviews]', message);
      res.status(500).json({ error: 'Failed to fetch team reviews.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /teams/me/analytics — Team analytics: trends, category scores, improvement
// ---------------------------------------------------------------------------

teamsRouter.get(
  '/teams/me/analytics',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const team = await Team.findOne({
        'members.userId': req.user!.id,
        isActive: true,
      }).lean();

      if (!team) {
        res.status(404).json({ error: 'You are not in a team.' });
        return;
      }

      const memberIds = team.members.map((m) => m.userId);

      // How many days to look back (default 30)
      const days = Math.min(90, Math.max(7, parseInt(req.query.days as string, 10) || 30));
      const since = new Date();
      since.setDate(since.getDate() - days);

      const reviews = (await Review.find({
        userId: { $in: memberIds },
        createdAt: { $gte: since },
      })
        .sort({ createdAt: 1 })
        .select('overallScore categoryScores issuesCount createdAt userId')
        .lean()) as IReview[];

      if (reviews.length === 0) {
        res.status(200).json({
          teamName: team.name,
          period: { days, since: since.toISOString() },
          totalReviews: 0,
          averageScore: 0,
          scoreTimeline: [],
          categoryAverages: {},
          memberActivity: {},
          trend: 'stable' as const,
        });
        return;
      }

      // Score timeline: group by date
      const dateMap = new Map<string, number[]>();
      for (const r of reviews) {
        const dateKey = r.createdAt.toISOString().split('T')[0];
        const arr = dateMap.get(dateKey) ?? [];
        arr.push(r.overallScore);
        dateMap.set(dateKey, arr);
      }
      const scoreTimeline = [...dateMap.entries()].map(([date, scores]) => ({
        date,
        avgScore: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length),
        reviewCount: scores.length,
      }));

      // Category averages
      const catSums = new Map<string, { total: number; count: number }>();
      for (const r of reviews) {
        const scores = r.categoryScores as Record<string, number>;
        for (const [cat, score] of Object.entries(scores)) {
          const entry = catSums.get(cat) ?? { total: 0, count: 0 };
          entry.total += score;
          entry.count += 1;
          catSums.set(cat, entry);
        }
      }
      const categoryAverages: Record<string, number> = {};
      for (const [cat, { total, count }] of catSums) {
        categoryAverages[cat] = Math.round(total / count);
      }

      // Member activity
      const memberActivity: Record<string, number> = {};
      for (const r of reviews) {
        const uid = r.userId.toString();
        memberActivity[uid] = (memberActivity[uid] ?? 0) + 1;
      }

      // Overall average and trend
      const allScores = reviews.map((r) => r.overallScore);
      const averageScore = Math.round(allScores.reduce((a, b) => a + b, 0) / allScores.length);

      // Trend: compare first half vs second half
      const mid = Math.floor(allScores.length / 2);
      const firstHalf = allScores.slice(0, mid);
      const secondHalf = allScores.slice(mid);
      const avgFirst =
        firstHalf.length > 0 ? firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length : 0;
      const avgSecond =
        secondHalf.length > 0 ? secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length : 0;

      let trend: 'improving' | 'declining' | 'stable';
      if (avgSecond - avgFirst > 5) trend = 'improving';
      else if (avgFirst - avgSecond > 5) trend = 'declining';
      else trend = 'stable';

      res.status(200).json({
        teamName: team.name,
        period: { days, since: since.toISOString() },
        totalReviews: reviews.length,
        averageScore,
        totalIssues: reviews.reduce((sum, r) => sum + r.issuesCount, 0),
        scoreTimeline,
        categoryAverages,
        memberActivity,
        trend,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[teams/analytics]', message);
      res.status(500).json({ error: 'Failed to fetch team analytics.' });
    }
  },
);
