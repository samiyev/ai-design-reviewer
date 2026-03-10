import { Router, Request, Response } from 'express';
import { randomBytes } from 'crypto';
import { authMiddleware } from '../middleware/auth';
import { validateBody, validateQuery } from '../middleware/validate';
import {
  reviewsQuerySchema,
  createCommentSchema,
  editCommentSchema,
  createSavedFilterSchema,
  bulkDeleteSchema,
  bulkArchiveSchema,
  bulkTagsSchema,
  assignReviewSchema,
  setDueDateSchema,
  addTagsSchema,
} from '../middleware/schemas';
import { isDBConnected } from '../db/connection';
import { Review, Comment, SavedFilter } from '../db/models';
import type { IssueStatusValue, ReviewStatus } from '../db/models';
import { logAudit } from '../services/audit';
import { dispatchWebhooks } from '../services/webhook-dispatch';

const CATEGORY_LABELS: Record<string, string> = {
  SPACING: 'Spacing',
  ALIGNMENT: 'Alignment',
  TYPOGRAPHY: 'Typography',
  COLOR_ACCESSIBILITY: 'Color & A11y',
  VISUAL_HIERARCHY: 'Hierarchy',
  LAYOUT_QUALITY: 'Layout',
  COMPONENT_CONSISTENCY: 'Components',
  GENERAL_UX: 'UX',
};

export const reviewsRouter = Router();

// ---------------------------------------------------------------------------
// GET /reviews — Paginated review history for current user
// ---------------------------------------------------------------------------

/** Escape special regex metacharacters in user input for safe $regex use. */
function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

reviewsRouter.get(
  '/reviews',
  authMiddleware,
  validateQuery(reviewsQuerySchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(200).json({ reviews: [], total: 0, page: 1, pageSize: 20 });
        return;
      }

      const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
      const pageSize = Math.min(50, Math.max(1, parseInt(req.query.pageSize as string, 10) || 20));
      const skip = (page - 1) * pageSize;

      // Build filter query
      const filter: Record<string, unknown> = { userId: req.user!.id };

      // Score range filter
      const minScore = parseInt(req.query.minScore as string, 10);
      const maxScore = parseInt(req.query.maxScore as string, 10);
      if (!isNaN(minScore) || !isNaN(maxScore)) {
        const scoreFilter: Record<string, number> = {};
        if (!isNaN(minScore)) scoreFilter.$gte = minScore;
        if (!isNaN(maxScore)) scoreFilter.$lte = maxScore;
        filter.overallScore = scoreFilter;
      }

      // Frame name search (case-insensitive substring, regex-escaped for safety)
      if (req.query.frameName && typeof req.query.frameName === 'string') {
        filter.frameName = { $regex: escapeRegex(req.query.frameName), $options: 'i' };
      }

      // Category filter
      if (req.query.category && typeof req.query.category === 'string') {
        filter.categories = req.query.category.toUpperCase();
      }

      // Date range filter
      if (req.query.dateFrom || req.query.dateTo) {
        const dateFilter: Record<string, Date> = {};
        if (req.query.dateFrom) dateFilter.$gte = new Date(req.query.dateFrom as string);
        if (req.query.dateTo) dateFilter.$lte = new Date(req.query.dateTo as string);
        filter.createdAt = dateFilter;
      }

      // Review status filter
      if (req.query.reviewStatus && typeof req.query.reviewStatus === 'string') {
        filter.reviewStatus = req.query.reviewStatus;
      }

      // Tag filter
      if (req.query.tag && typeof req.query.tag === 'string') {
        filter.tags = req.query.tag.toLowerCase();
      }

      // Pinned filter
      if (req.query.pinned === 'true') {
        filter.pinned = true;
      }

      // Archived filter — exclude archived by default
      if (req.query.archived === 'true') {
        filter.archived = true;
      } else if (req.query.archived !== 'all') {
        filter.archived = { $ne: true };
      }

      // Sort direction
      const sortOrder = req.query.sort === 'asc' ? 1 : -1;
      const sortField = req.query.sortBy === 'score' ? 'overallScore' : 'createdAt';

      const [reviews, total] = await Promise.all([
        Review.find(filter)
          .sort({ [sortField]: sortOrder })
          .skip(skip)
          .limit(pageSize)
          .select(
            'frameName frameSize overallScore categoryScores issuesCount categories aiModel latencyMs reviewStatus createdAt',
          )
          .lean(),
        Review.countDocuments(filter),
      ]);

      res.status(200).json({
        reviews: reviews.map((r) => ({
          id: r._id.toString(),
          frameName: r.frameName,
          frameSize: r.frameSize,
          overallScore: r.overallScore,
          categoryScores: r.categoryScores,
          issuesCount: r.issuesCount,
          categories: r.categories,
          aiModel: r.aiModel,
          latencyMs: r.latencyMs,
          reviewStatus: r.reviewStatus ?? 'draft',
          createdAt: r.createdAt,
        })),
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/list]', message);
      res.status(500).json({ error: 'Failed to fetch reviews.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /reviews/:id — Single review detail
// ---------------------------------------------------------------------------

reviewsRouter.get(
  '/reviews/:id',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      const review = await Review.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      }).lean();

      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      res.status(200).json({
        id: review._id.toString(),
        frameName: review.frameName,
        frameSize: review.frameSize,
        overallScore: review.overallScore,
        categoryScores: review.categoryScores,
        issuesCount: review.issuesCount,
        categories: review.categories,
        aiModel: review.aiModel,
        inputTokens: review.inputTokens,
        outputTokens: review.outputTokens,
        estimatedCost: review.estimatedCost,
        latencyMs: review.latencyMs,
        createdAt: review.createdAt,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/detail]', message);
      res.status(500).json({ error: 'Failed to fetch review.' });
    }
  },
);

// ---------------------------------------------------------------------------
// DELETE /reviews/:id — Delete a review
// ---------------------------------------------------------------------------

reviewsRouter.delete(
  '/reviews/:id',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const result = await Review.deleteOne({
        _id: req.params.id,
        userId: req.user!.id,
      });

      if (result.deletedCount === 0) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      res.status(200).json({ message: 'Review deleted.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/delete]', message);
      res.status(500).json({ error: 'Failed to delete review.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /reviews/export/csv — Bulk export all reviews as CSV
// ---------------------------------------------------------------------------

function escapeCsvField(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

reviewsRouter.get(
  '/reviews/export/csv',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="reviews.csv"');
      res.status(200);

      // Write header
      res.write(
        'id,frameName,width,height,overallScore,issuesCount,categories,model,status,date\n',
      );

      // Stream rows via cursor — constant memory regardless of review count
      const cursor = Review.find({ userId: req.user!.id })
        .sort({ createdAt: -1 })
        .select(
          'frameName frameSize overallScore issuesCount categories aiModel reviewStatus createdAt',
        )
        .lean()
        .cursor();

      for await (const r of cursor) {
        const row = [
          r._id.toString(),
          escapeCsvField(r.frameName ?? 'Untitled'),
          r.frameSize?.width ?? 0,
          r.frameSize?.height ?? 0,
          r.overallScore ?? 0,
          r.issuesCount ?? 0,
          escapeCsvField((r.categories ?? []).join(';')),
          r.aiModel ?? '',
          r.reviewStatus ?? 'draft',
          r.createdAt ? new Date(r.createdAt).toISOString() : '',
        ].join(',');
        res.write(row + '\n');
      }

      res.end();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/export/csv]', message);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to export reviews.' });
      } else {
        res.end();
      }
    }
  },
);

// ---------------------------------------------------------------------------
// GET /reviews/:id/export — Export review as Markdown report
// ---------------------------------------------------------------------------

reviewsRouter.get(
  '/reviews/:id/export',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const review = await Review.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      }).lean();

      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      const lines: string[] = [];

      lines.push('# AI Design Review Report');
      lines.push('');
      lines.push(`**Frame:** ${review.frameName}`);
      if (review.frameSize) {
        lines.push(`**Size:** ${review.frameSize.width}x${review.frameSize.height}px`);
      }
      lines.push(`**Date:** ${new Date(review.createdAt).toISOString().split('T')[0]}`);
      lines.push(`**Overall Score:** ${review.overallScore}/100`);
      lines.push('');

      // Category scores
      if (review.categoryScores && Object.keys(review.categoryScores).length > 0) {
        lines.push('## Category Scores');
        lines.push('');
        lines.push('| Category | Score |');
        lines.push('|----------|-------|');
        for (const [cat, score] of Object.entries(
          review.categoryScores as Record<string, number>,
        )) {
          const label = CATEGORY_LABELS[cat] ?? cat;
          lines.push(`| ${label} | ${score}/100 |`);
        }
        lines.push('');
      }

      // Review metadata
      lines.push('## Details');
      lines.push('');
      lines.push(`- **Issues Found:** ${review.issuesCount}`);
      lines.push(
        `- **Categories Reviewed:** ${(review.categories ?? []).map((c: string) => CATEGORY_LABELS[c] ?? c).join(', ')}`,
      );
      lines.push(`- **AI Model:** ${review.aiModel}`);
      lines.push(`- **Analysis Time:** ${((review.latencyMs ?? 0) / 1000).toFixed(1)}s`);
      if (review.estimatedCost > 0) {
        lines.push(`- **Estimated Cost:** $${review.estimatedCost.toFixed(4)}`);
      }
      lines.push('');

      lines.push('---');
      lines.push('');
      lines.push('*Generated by AI Design Reviewer*');

      const markdown = lines.join('\n');

      const format = req.query.format;
      if (format === 'json') {
        res.status(200).json({ markdown });
      } else if (format === 'html') {
        const html = buildExportHTML(review as unknown as Record<string, unknown>);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="review-${review._id.toString().slice(-6)}.html"`,
        );
        res.status(200).send(html);
      } else {
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="review-${review._id.toString().slice(-6)}.md"`,
        );
        res.status(200).send(markdown);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/export]', message);
      res.status(500).json({ error: 'Failed to export review.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /reviews/:id/compare — Compare with the most recent previous review
// ---------------------------------------------------------------------------

reviewsRouter.get(
  '/reviews/:id/compare',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      // Fetch the current review
      const current = await Review.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      }).lean();

      if (!current) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      // Find the most recent previous review for the same frame name
      const previous = await Review.findOne({
        userId: req.user!.id,
        frameName: current.frameName,
        createdAt: { $lt: current.createdAt },
      })
        .sort({ createdAt: -1 })
        .lean();

      if (!previous) {
        res.status(200).json({
          current: {
            id: current._id.toString(),
            frameName: current.frameName,
            overallScore: current.overallScore,
            categoryScores: current.categoryScores,
            issuesCount: current.issuesCount,
            createdAt: current.createdAt,
          },
          previous: null,
          comparison: null,
          message: 'No previous review found for this frame.',
        });
        return;
      }

      // Compute comparison
      const scoreDelta = current.overallScore - previous.overallScore;
      const issuesDelta = current.issuesCount - previous.issuesCount;

      const currentScores = current.categoryScores as Record<string, number>;
      const previousScores = previous.categoryScores as Record<string, number>;

      const allCategories = new Set([
        ...Object.keys(currentScores),
        ...Object.keys(previousScores),
      ]);

      const categoryDeltas: Record<string, { current: number; previous: number; delta: number }> =
        {};
      for (const cat of allCategories) {
        const cur = currentScores[cat] ?? 0;
        const prev = previousScores[cat] ?? 0;
        categoryDeltas[cat] = { current: cur, previous: prev, delta: cur - prev };
      }

      let trend: 'improved' | 'declined' | 'stable';
      if (scoreDelta > 5) trend = 'improved';
      else if (scoreDelta < -5) trend = 'declined';
      else trend = 'stable';

      res.status(200).json({
        current: {
          id: current._id.toString(),
          frameName: current.frameName,
          overallScore: current.overallScore,
          categoryScores: current.categoryScores,
          issuesCount: current.issuesCount,
          createdAt: current.createdAt,
        },
        previous: {
          id: previous._id.toString(),
          frameName: previous.frameName,
          overallScore: previous.overallScore,
          categoryScores: previous.categoryScores,
          issuesCount: previous.issuesCount,
          createdAt: previous.createdAt,
        },
        comparison: {
          scoreDelta,
          issuesDelta,
          trend,
          categoryDeltas,
          timeBetween: current.createdAt.getTime() - previous.createdAt.getTime(),
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/compare]', message);
      res.status(500).json({ error: 'Failed to compare reviews.' });
    }
  },
);

// ---------------------------------------------------------------------------
// PATCH /reviews/:id/issues/:issueIndex — Update issue status
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// HTML export builder — print-optimized HTML for File → Save as PDF
// ---------------------------------------------------------------------------

function scoreColor(score: number): string {
  if (score >= 90) return '#22c55e';
  if (score >= 75) return '#3b82f6';
  if (score >= 60) return '#f59e0b';
  if (score >= 40) return '#ef4444';
  return '#dc2626';
}

function buildExportHTML(review: Record<string, unknown>): string {
  const score = review.overallScore as number;
  const catScores = (review.categoryScores ?? {}) as Record<string, number>;
  const categories = (review.categories ?? []) as string[];
  const date = new Date(review.createdAt as Date).toISOString().split('T')[0];
  const frameSize = review.frameSize as { width: number; height: number } | undefined;

  const categoryRows = Object.entries(catScores)
    .map(([cat, s]) => {
      const label = CATEGORY_LABELS[cat] ?? cat;
      return `<tr><td>${label}</td><td style="color:${scoreColor(s)};font-weight:600">${s}/100</td></tr>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Design Review: ${review.frameName}</title>
<style>
  @media print { body { margin: 0; } .no-print { display: none; } }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 20px; color: #1e293b; line-height: 1.6; }
  h1 { font-size: 24px; margin-bottom: 4px; }
  .meta { color: #64748b; font-size: 14px; margin-bottom: 24px; }
  .score-badge { display: inline-block; font-size: 32px; font-weight: 700; color: ${scoreColor(score)}; border: 3px solid ${scoreColor(score)}; border-radius: 12px; padding: 8px 20px; margin-bottom: 24px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
  th, td { text-align: left; padding: 8px 12px; border-bottom: 1px solid #e2e8f0; }
  th { background: #f8fafc; font-weight: 600; color: #475569; }
  .detail-item { margin-bottom: 4px; }
  .footer { margin-top: 32px; padding-top: 16px; border-top: 1px solid #e2e8f0; color: #94a3b8; font-size: 12px; }
</style>
</head>
<body>
<h1>AI Design Review Report</h1>
<div class="meta">
  <strong>${review.frameName}</strong>${frameSize ? ` &middot; ${frameSize.width}&times;${frameSize.height}px` : ''} &middot; ${date}
</div>
<div class="score-badge">${score}/100</div>
${
  categoryRows
    ? `<table>
<thead><tr><th>Category</th><th>Score</th></tr></thead>
<tbody>${categoryRows}</tbody>
</table>`
    : ''
}
<h2>Details</h2>
<div class="detail-item"><strong>Issues Found:</strong> ${review.issuesCount}</div>
<div class="detail-item"><strong>Categories:</strong> ${categories.map((c: string) => CATEGORY_LABELS[c] ?? c).join(', ')}</div>
<div class="detail-item"><strong>AI Model:</strong> ${review.aiModel}</div>
<div class="detail-item"><strong>Analysis Time:</strong> ${(((review.latencyMs as number) ?? 0) / 1000).toFixed(1)}s</div>
${(review.estimatedCost as number) > 0 ? `<div class="detail-item"><strong>Estimated Cost:</strong> $${(review.estimatedCost as number).toFixed(4)}</div>` : ''}
<div class="footer">Generated by AI Design Reviewer &middot; ${date}</div>
</body>
</html>`;
}

const VALID_ISSUE_STATUSES = new Set<IssueStatusValue>(['open', 'accepted', 'dismissed']);

reviewsRouter.patch(
  '/reviews/:id/issues/:issueIndex',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { status } = req.body;
      if (!status || !VALID_ISSUE_STATUSES.has(status)) {
        res.status(400).json({
          error: `Invalid status. Must be one of: ${[...VALID_ISSUE_STATUSES].join(', ')}`,
        });
        return;
      }

      const issueIndex = parseInt(req.params.issueIndex as string, 10);
      if (isNaN(issueIndex) || issueIndex < 0) {
        res.status(400).json({ error: 'Invalid issue index.' });
        return;
      }

      const review = await Review.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      });

      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      if (issueIndex >= review.issuesCount) {
        res.status(400).json({
          error: `Issue index ${issueIndex} out of range (review has ${review.issuesCount} issues).`,
        });
        return;
      }

      // Update the status in the Map
      review.issueStatuses.set(String(issueIndex), status);
      await review.save();

      res.status(200).json({
        issueIndex,
        status,
        message: `Issue ${issueIndex} marked as ${status}.`,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/issue-status]', message);
      res.status(500).json({ error: 'Failed to update issue status.' });
    }
  },
);

// ---------------------------------------------------------------------------
// PATCH /reviews/:id/status — Update review workflow status
// ---------------------------------------------------------------------------

const VALID_REVIEW_STATUSES = new Set<ReviewStatus>([
  'draft',
  'pending_review',
  'approved',
  'changes_requested',
]);

const ALLOWED_TRANSITIONS: Record<ReviewStatus, Set<ReviewStatus>> = {
  draft: new Set(['pending_review']),
  pending_review: new Set(['approved', 'changes_requested']),
  approved: new Set(['draft']), // re-open
  changes_requested: new Set(['draft']), // back to draft for rework
};

reviewsRouter.patch(
  '/reviews/:id/status',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { status } = req.body;
      if (!status || !VALID_REVIEW_STATUSES.has(status as ReviewStatus)) {
        res.status(400).json({
          error: `Invalid review status. Must be one of: ${[...VALID_REVIEW_STATUSES].join(', ')}`,
        });
        return;
      }

      const review = await Review.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      });

      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      const current = review.reviewStatus ?? 'draft';
      const transitions = ALLOWED_TRANSITIONS[current];
      if (!transitions?.has(status as ReviewStatus)) {
        res.status(400).json({
          error: `Cannot transition from "${current}" to "${status}". Allowed: ${[...(transitions ?? [])].join(', ') || 'none'}`,
        });
        return;
      }

      review.reviewStatus = status as ReviewStatus;
      await review.save();

      res.status(200).json({
        reviewStatus: status,
        previousStatus: current,
        message: `Review status changed to "${status}".`,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/status]', message);
      res.status(500).json({ error: 'Failed to update review status.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /reviews/:id/notes — Add a note to a review
// ---------------------------------------------------------------------------

reviewsRouter.post(
  '/reviews/:id/notes',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { text } = req.body;
      if (!text || typeof text !== 'string' || text.trim().length === 0) {
        res.status(400).json({ error: 'Note text is required.' });
        return;
      }

      if (text.length > 2000) {
        res.status(400).json({ error: 'Note must be 2000 characters or fewer.' });
        return;
      }

      const review = await Review.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      });

      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      if (review.notes.length >= 50) {
        res.status(400).json({ error: 'Maximum 50 notes per review.' });
        return;
      }

      review.notes.push(text.trim());
      await review.save();

      res.status(201).json({
        noteIndex: review.notes.length - 1,
        text: text.trim(),
        totalNotes: review.notes.length,
        message: 'Note added.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/notes]', message);
      res.status(500).json({ error: 'Failed to add note.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /reviews/:id/notes — Get all notes for a review
// ---------------------------------------------------------------------------

reviewsRouter.get(
  '/reviews/:id/notes',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(200).json({ notes: [] });
        return;
      }

      const review = await Review.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      })
        .select('notes')
        .lean();

      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      res.status(200).json({ notes: review.notes ?? [] });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/notes-get]', message);
      res.status(500).json({ error: 'Failed to fetch notes.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /reviews/:id/figma-comments — Generate Figma comment data
// ---------------------------------------------------------------------------
// Returns structured comment objects that the Figma plugin can post as
// native Figma comments via figma.currentPage.comments API.

reviewsRouter.post(
  '/reviews/:id/figma-comments',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const review = await Review.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      }).lean();

      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      // The client should provide the AI issues from the original analysis
      // so we can generate comment data for each issue.
      const { issues } = req.body;

      if (!issues || !Array.isArray(issues)) {
        res.status(400).json({
          error: 'Request body must contain an "issues" array from the original analysis.',
        });
        return;
      }

      const SEVERITY_EMOJI: Record<string, string> = {
        CRITICAL: '\u{1F6D1}', // 🛑
        WARNING: '\u{26A0}\u{FE0F}', // ⚠️
        INFO: '\u{2139}\u{FE0F}', // ℹ️
      };

      const comments = issues.map((issue: Record<string, unknown>, idx: number) => {
        const severity = (issue.severity as string) ?? 'INFO';
        const emoji = SEVERITY_EMOJI[severity] ?? '';
        const title = (issue.title as string) ?? `Issue #${idx + 1}`;
        const description = (issue.description as string) ?? '';
        const suggestion = (issue.suggestion as string) ?? '';
        const nodeIds = (issue.affectedNodeIds as string[]) ?? [];

        let commentText = `${emoji} [${severity}] ${title}`;
        if (description) commentText += `\n${description}`;
        if (suggestion) commentText += `\n\nSuggestion: ${suggestion}`;
        commentText += `\n\n— AI Design Reviewer`;

        return {
          index: idx,
          text: commentText,
          severity,
          nodeIds,
          nodeId: nodeIds[0] ?? null,
        };
      });

      res.status(200).json({
        reviewId: review._id.toString(),
        frameName: review.frameName,
        commentsCount: comments.length,
        comments,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/figma-comments]', message);
      res.status(500).json({ error: 'Failed to generate Figma comments.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /reviews/:id/export-issues — Generate issue tracker payloads
// ---------------------------------------------------------------------------
// Generates structured payloads for Jira or Linear from review issues.
// The client uses these payloads to POST to the respective APIs.

const SEVERITY_TO_PRIORITY: Record<string, { jira: string; linear: number }> = {
  CRITICAL: { jira: 'High', linear: 1 }, // Urgent
  WARNING: { jira: 'Medium', linear: 2 }, // High
  INFO: { jira: 'Low', linear: 3 }, // Medium
};

reviewsRouter.post(
  '/reviews/:id/export-issues',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const review = await Review.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      }).lean();

      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      const { issues, platform, projectKey } = req.body;

      if (!issues || !Array.isArray(issues)) {
        res.status(400).json({
          error: 'Request body must contain an "issues" array.',
        });
        return;
      }

      const validPlatforms = ['jira', 'linear'];
      if (!platform || !validPlatforms.includes(platform)) {
        res.status(400).json({
          error: `"platform" must be one of: ${validPlatforms.join(', ')}`,
        });
        return;
      }

      const frameName = review.frameName;
      const reviewDate = new Date(review.createdAt).toISOString().split('T')[0];

      if (platform === 'jira') {
        const jiraIssues = issues.map((issue: Record<string, unknown>, idx: number) => {
          const severity = (issue.severity as string) ?? 'INFO';
          const priority = SEVERITY_TO_PRIORITY[severity] ?? SEVERITY_TO_PRIORITY.INFO;
          const title = (issue.title as string) ?? `Design Issue #${idx + 1}`;
          const description = (issue.description as string) ?? '';
          const suggestion = (issue.suggestion as string) ?? '';
          const category = (issue.category as string) ?? 'GENERAL';

          return {
            fields: {
              ...(projectKey ? { project: { key: projectKey } } : {}),
              summary: `[Design Review] ${title}`,
              description: {
                type: 'doc',
                version: 1,
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: description }],
                  },
                  ...(suggestion
                    ? [
                        {
                          type: 'paragraph',
                          content: [
                            { type: 'text', text: 'Suggestion: ', marks: [{ type: 'strong' }] },
                            { type: 'text', text: suggestion },
                          ],
                        },
                      ]
                    : []),
                  {
                    type: 'paragraph',
                    content: [
                      {
                        type: 'text',
                        text: `Frame: ${frameName} | Category: ${category} | Date: ${reviewDate}`,
                        marks: [{ type: 'em' }],
                      },
                    ],
                  },
                ],
              },
              issuetype: { name: 'Task' },
              priority: { name: priority.jira },
              labels: [
                'design-review',
                `severity-${severity.toLowerCase()}`,
                `category-${category.toLowerCase()}`,
              ],
            },
          };
        });

        res.status(200).json({
          platform: 'jira',
          reviewId: review._id.toString(),
          frameName,
          issueCount: jiraIssues.length,
          issues: jiraIssues,
        });
      } else {
        // Linear
        const linearIssues = issues.map((issue: Record<string, unknown>, idx: number) => {
          const severity = (issue.severity as string) ?? 'INFO';
          const priority = SEVERITY_TO_PRIORITY[severity] ?? SEVERITY_TO_PRIORITY.INFO;
          const title = (issue.title as string) ?? `Design Issue #${idx + 1}`;
          const description = (issue.description as string) ?? '';
          const suggestion = (issue.suggestion as string) ?? '';
          const category = (issue.category as string) ?? 'GENERAL';

          let markdown = description;
          if (suggestion) markdown += `\n\n**Suggestion:** ${suggestion}`;
          markdown += `\n\n_Frame: ${frameName} | Category: ${category} | Date: ${reviewDate}_`;

          return {
            title: `[Design Review] ${title}`,
            description: markdown,
            priority: priority.linear,
            labels: ['design-review', `severity-${severity.toLowerCase()}`],
          };
        });

        res.status(200).json({
          platform: 'linear',
          reviewId: review._id.toString(),
          frameName,
          issueCount: linearIssues.length,
          issues: linearIssues,
        });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/export-issues]', message);
      res.status(500).json({ error: 'Failed to generate issue payloads.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /reviews/:id/share — Generate a public share token
// ---------------------------------------------------------------------------

reviewsRouter.post(
  '/reviews/:id/share',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const review = await Review.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      });

      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      // Reuse existing token or generate a new one
      if (!review.shareToken) {
        review.shareToken = randomBytes(16).toString('hex'); // 32-char hex token
        await review.save();
      }

      res.status(200).json({
        shareToken: review.shareToken,
        shareUrl: `/api/v1/reviews/shared/${review.shareToken}`,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/share]', message);
      res.status(500).json({ error: 'Failed to create share link.' });
    }
  },
);

// ---------------------------------------------------------------------------
// DELETE /reviews/:id/share — Revoke a share token
// ---------------------------------------------------------------------------

reviewsRouter.delete(
  '/reviews/:id/share',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const result = await Review.updateOne(
        { _id: req.params.id, userId: req.user!.id },
        { $unset: { shareToken: 1 } },
      );

      if (result.matchedCount === 0) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      res.status(200).json({ message: 'Share link revoked.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/unshare]', message);
      res.status(500).json({ error: 'Failed to revoke share link.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /reviews/shared/:token — Access a shared review (no auth required)
// ---------------------------------------------------------------------------

reviewsRouter.get('/reviews/shared/:token', async (req: Request, res: Response): Promise<void> => {
  try {
    // Validate token format before DB check — allows meaningful error without DB
    const token = req.params.token;
    if (!token || typeof token !== 'string' || token.length !== 32) {
      res.status(400).json({ error: 'Invalid share token.' });
      return;
    }

    if (!isDBConnected()) {
      res.status(503).json({ error: 'Database not available.' });
      return;
    }

    const review = await Review.findOne({ shareToken: token })
      .select(
        'frameName frameSize overallScore categoryScores issuesCount categories reviewStatus createdAt',
      )
      .lean();

    if (!review) {
      res.status(404).json({ error: 'Shared review not found or link has been revoked.' });
      return;
    }

    res.status(200).json({
      shared: true,
      review: {
        id: review._id.toString(),
        frameName: review.frameName,
        frameSize: review.frameSize,
        overallScore: review.overallScore,
        categoryScores: review.categoryScores,
        issuesCount: review.issuesCount,
        categories: review.categories,
        reviewStatus: review.reviewStatus,
        createdAt: review.createdAt,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('[reviews/shared]', message);
    res.status(500).json({ error: 'Failed to fetch shared review.' });
  }
});

// ---------------------------------------------------------------------------
// POST /reviews/:id/tags — Add tags to a review
// ---------------------------------------------------------------------------

reviewsRouter.post(
  '/reviews/:id/tags',
  authMiddleware,
  validateBody(addTagsSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { tags } = req.body;

      const review = await Review.findOne({
        _id: req.params.id,
        userId: req.user!.id,
      });

      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      // Merge tags (deduplicate, max 20)
      const existing = new Set(review.tags ?? []);
      for (const tag of tags) {
        existing.add(tag.trim().toLowerCase());
      }
      if (existing.size > 20) {
        res.status(400).json({ error: 'Maximum 20 tags per review.' });
        return;
      }

      review.tags = [...existing];
      await review.save();

      res.status(200).json({
        tags: review.tags,
        message: 'Tags updated.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/tags-add]', message);
      res.status(500).json({ error: 'Failed to update tags.' });
    }
  },
);

// ---------------------------------------------------------------------------
// DELETE /reviews/:id/tags/:tag — Remove a tag from a review
// ---------------------------------------------------------------------------

reviewsRouter.delete(
  '/reviews/:id/tags/:tag',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const tag = decodeURIComponent(req.params.tag as string).toLowerCase();

      const result = await Review.updateOne(
        { _id: req.params.id, userId: req.user!.id },
        { $pull: { tags: tag } },
      );

      if (result.matchedCount === 0) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      res.status(200).json({ message: `Tag "${tag}" removed.` });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/tags-remove]', message);
      res.status(500).json({ error: 'Failed to remove tag.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /reviews/:id/pin — Pin a review
// ---------------------------------------------------------------------------

reviewsRouter.post(
  '/reviews/:id/pin',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const result = await Review.updateOne(
        { _id: req.params.id, userId: req.user!.id },
        { pinned: true },
      );

      if (result.matchedCount === 0) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      res.status(200).json({ pinned: true, message: 'Review pinned.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/pin]', message);
      res.status(500).json({ error: 'Failed to pin review.' });
    }
  },
);

// ---------------------------------------------------------------------------
// DELETE /reviews/:id/pin — Unpin a review
// ---------------------------------------------------------------------------

reviewsRouter.delete(
  '/reviews/:id/pin',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const result = await Review.updateOne(
        { _id: req.params.id, userId: req.user!.id },
        { pinned: false },
      );

      if (result.matchedCount === 0) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      res.status(200).json({ pinned: false, message: 'Review unpinned.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/unpin]', message);
      res.status(500).json({ error: 'Failed to unpin review.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /reviews/:id/archive — Archive a review
// ---------------------------------------------------------------------------

reviewsRouter.post(
  '/reviews/:id/archive',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const result = await Review.updateOne(
        { _id: req.params.id, userId: req.user!.id },
        { archived: true },
      );

      if (result.matchedCount === 0) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      res.status(200).json({ archived: true, message: 'Review archived.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/archive]', message);
      res.status(500).json({ error: 'Failed to archive review.' });
    }
  },
);

// ---------------------------------------------------------------------------
// DELETE /reviews/:id/archive — Unarchive a review
// ---------------------------------------------------------------------------

reviewsRouter.delete(
  '/reviews/:id/archive',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const result = await Review.updateOne(
        { _id: req.params.id, userId: req.user!.id },
        { archived: false },
      );

      if (result.matchedCount === 0) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      res.status(200).json({ archived: false, message: 'Review unarchived.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/unarchive]', message);
      res.status(500).json({ error: 'Failed to unarchive review.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /reviews/bulk/delete — Delete multiple reviews
// ---------------------------------------------------------------------------

reviewsRouter.post(
  '/reviews/bulk/delete',
  authMiddleware,
  validateBody(bulkDeleteSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { ids } = req.body;

      const result = await Review.deleteMany({ _id: { $in: ids }, userId: req.user!.id });

      logAudit({
        action: 'review_bulk_deleted',
        actorId: req.user!.id,
        targetType: 'review',
        metadata: { count: result.deletedCount, ids },
        ip: req.ip,
      });

      res.status(200).json({
        deleted: result.deletedCount,
        message: `${result.deletedCount} review(s) deleted.`,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/bulk/delete]', message);
      res.status(500).json({ error: 'Failed to bulk delete reviews.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /reviews/bulk/archive — Archive or unarchive multiple reviews
// ---------------------------------------------------------------------------

reviewsRouter.post(
  '/reviews/bulk/archive',
  authMiddleware,
  validateBody(bulkArchiveSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { ids, archived } = req.body;

      const result = await Review.updateMany(
        { _id: { $in: ids }, userId: req.user!.id },
        { archived },
      );

      logAudit({
        action: 'review_bulk_archived',
        actorId: req.user!.id,
        targetType: 'review',
        metadata: { count: result.modifiedCount, archived, ids },
        ip: req.ip,
      });

      res.status(200).json({
        modified: result.modifiedCount,
        archived,
        message: `${result.modifiedCount} review(s) ${archived ? 'archived' : 'unarchived'}.`,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/bulk/archive]', message);
      res.status(500).json({ error: 'Failed to bulk archive reviews.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /reviews/bulk/tags — Add or remove tags from multiple reviews
// ---------------------------------------------------------------------------

reviewsRouter.post(
  '/reviews/bulk/tags',
  authMiddleware,
  validateBody(bulkTagsSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { ids, add, remove } = req.body;

      const hasAdd = Array.isArray(add) && add.length > 0;
      const hasRemove = Array.isArray(remove) && remove.length > 0;

      const filter = { _id: { $in: ids }, userId: req.user!.id };
      let modified = 0;

      if (hasAdd) {
        const normalizedAdd = (add as string[]).map((t) => t.toLowerCase().trim()).filter(Boolean);
        const addResult = await Review.updateMany(filter, {
          $addToSet: { tags: { $each: normalizedAdd } },
        });
        modified += addResult.modifiedCount;
      }

      if (hasRemove) {
        const normalizedRemove = (remove as string[])
          .map((t) => t.toLowerCase().trim())
          .filter(Boolean);
        const removeResult = await Review.updateMany(filter, {
          $pull: { tags: { $in: normalizedRemove } },
        });
        modified += removeResult.modifiedCount;
      }

      logAudit({
        action: 'review_bulk_tags',
        actorId: req.user!.id,
        targetType: 'review',
        metadata: { ids, add: hasAdd ? add : undefined, remove: hasRemove ? remove : undefined },
        ip: req.ip,
      });

      res.status(200).json({
        modified,
        message: 'Bulk tag operation completed.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/bulk/tags]', message);
      res.status(500).json({ error: 'Failed to bulk update tags.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /reviews/:id/comments — List comments for a review
// ---------------------------------------------------------------------------

reviewsRouter.get(
  '/reviews/:id/comments',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(200).json({ comments: [] });
        return;
      }

      const reviewId = req.params.id as string;

      // Verify ownership (or team membership via review lookup)
      const review = await Review.findOne({ _id: reviewId, userId: req.user!.id }).lean();
      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      const comments = await Comment.find({ reviewId }).sort({ createdAt: 1 }).lean();

      res.status(200).json({
        comments: comments.map((c) => ({
          id: c._id.toString(),
          userId: c.userId.toString(),
          parentCommentId: c.parentCommentId?.toString() ?? null,
          issueIndex: c.issueIndex ?? null,
          text: c.text,
          editedAt: c.editedAt ?? null,
          createdAt: c.createdAt,
        })),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/comments-list]', message);
      res.status(500).json({ error: 'Failed to fetch comments.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /reviews/:id/comments — Add a comment to a review
// ---------------------------------------------------------------------------

reviewsRouter.post(
  '/reviews/:id/comments',
  authMiddleware,
  validateBody(createCommentSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const reviewId = req.params.id as string;
      const { text, parentCommentId, issueIndex } = req.body;

      // Verify review exists and user owns it
      const review = await Review.findOne({ _id: reviewId, userId: req.user!.id }).lean();
      if (!review) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      // Extract @mentions from text (pattern: @userId where userId is a 24-char hex ObjectId)
      const mentions: string[] = [];
      const mentionPattern = /@([a-f0-9]{24})\b/g;
      for (const m of text.matchAll(mentionPattern)) {
        if (!mentions.includes(m[1])) mentions.push(m[1]);
      }

      const comment = await Comment.create({
        reviewId,
        userId: req.user!.id,
        parentCommentId: parentCommentId ?? undefined,
        issueIndex: typeof issueIndex === 'number' ? issueIndex : undefined,
        text: text.trim(),
        mentions,
      });

      // Dispatch webhook (fire-and-forget)
      dispatchWebhooks(req.user!.id, 'comment_added', {
        reviewId,
        commentId: comment._id.toString(),
        mentions,
        issueIndex: comment.issueIndex ?? null,
      }).catch((err: unknown) => {
        console.error(
          '[reviews] Failed to dispatch comment_added webhook:',
          err instanceof Error ? err.message : err,
        );
      });

      res.status(201).json({
        comment: {
          id: comment._id.toString(),
          userId: comment.userId.toString(),
          parentCommentId: comment.parentCommentId?.toString() ?? null,
          issueIndex: comment.issueIndex ?? null,
          text: comment.text,
          mentions,
          createdAt: comment.createdAt,
        },
        message: 'Comment added.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/comments-add]', message);
      res.status(500).json({ error: 'Failed to add comment.' });
    }
  },
);

// ---------------------------------------------------------------------------
// PATCH /reviews/:id/comments/:commentId — Edit own comment
// ---------------------------------------------------------------------------

reviewsRouter.patch(
  '/reviews/:id/comments/:commentId',
  authMiddleware,
  validateBody(editCommentSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { text } = req.body;

      const result = await Comment.findOneAndUpdate(
        {
          _id: req.params.commentId,
          reviewId: req.params.id,
          userId: req.user!.id,
        },
        { text: text.trim(), editedAt: new Date() },
        { new: true },
      ).lean();

      if (!result) {
        res.status(404).json({ error: 'Comment not found or not yours.' });
        return;
      }

      res.status(200).json({
        comment: {
          id: result._id.toString(),
          text: result.text,
          editedAt: result.editedAt,
        },
        message: 'Comment updated.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/comments-edit]', message);
      res.status(500).json({ error: 'Failed to edit comment.' });
    }
  },
);

// ---------------------------------------------------------------------------
// DELETE /reviews/:id/comments/:commentId — Delete own comment
// ---------------------------------------------------------------------------

reviewsRouter.delete(
  '/reviews/:id/comments/:commentId',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const result = await Comment.deleteOne({
        _id: req.params.commentId,
        reviewId: req.params.id,
        userId: req.user!.id,
      });

      if (result.deletedCount === 0) {
        res.status(404).json({ error: 'Comment not found or not yours.' });
        return;
      }

      res.status(200).json({ message: 'Comment deleted.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/comments-delete]', message);
      res.status(500).json({ error: 'Failed to delete comment.' });
    }
  },
);

// ---------------------------------------------------------------------------
// GET /reviews/filters/saved — List saved filters
// ---------------------------------------------------------------------------

reviewsRouter.get(
  '/reviews/filters/saved',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(200).json({ filters: [] });
        return;
      }

      const filters = await SavedFilter.find({ userId: req.user!.id })
        .sort({ createdAt: -1 })
        .lean();

      res.status(200).json({
        filters: filters.map((f) => ({
          id: f._id.toString(),
          name: f.name,
          filters: f.filters,
          createdAt: f.createdAt,
        })),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/filters-list]', message);
      res.status(500).json({ error: 'Failed to fetch saved filters.' });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /reviews/filters/saved — Create a saved filter
// ---------------------------------------------------------------------------

reviewsRouter.post(
  '/reviews/filters/saved',
  authMiddleware,
  validateBody(createSavedFilterSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { name, filters } = req.body;

      // Limit saved filters per user
      const count = await SavedFilter.countDocuments({ userId: req.user!.id });
      if (count >= 20) {
        res.status(400).json({ error: 'Maximum 20 saved filters per user.' });
        return;
      }

      const saved = await SavedFilter.create({
        userId: req.user!.id,
        name: name.trim(),
        filters,
      });

      res.status(201).json({
        filter: {
          id: saved._id.toString(),
          name: saved.name,
          filters: saved.filters,
          createdAt: saved.createdAt,
        },
        message: 'Filter saved.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/filters-save]', message);
      res.status(500).json({ error: 'Failed to save filter.' });
    }
  },
);

// ---------------------------------------------------------------------------
// DELETE /reviews/filters/saved/:filterId — Delete a saved filter
// ---------------------------------------------------------------------------

reviewsRouter.delete(
  '/reviews/filters/saved/:filterId',
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const result = await SavedFilter.deleteOne({
        _id: req.params.filterId,
        userId: req.user!.id,
      });

      if (result.deletedCount === 0) {
        res.status(404).json({ error: 'Saved filter not found.' });
        return;
      }

      res.status(200).json({ message: 'Filter deleted.' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/filters-delete]', message);
      res.status(500).json({ error: 'Failed to delete filter.' });
    }
  },
);

// ---------------------------------------------------------------------------
// PATCH /reviews/:id/assign — Set assignees for a review
// ---------------------------------------------------------------------------

reviewsRouter.patch(
  '/reviews/:id/assign',
  authMiddleware,
  validateBody(assignReviewSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { assignedTo } = req.body;

      const result = await Review.updateOne(
        { _id: req.params.id, userId: req.user!.id },
        { assignedTo },
      );

      if (result.matchedCount === 0) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      // Dispatch webhook (fire-and-forget)
      if (assignedTo.length > 0) {
        dispatchWebhooks(req.user!.id, 'review_assigned', {
          reviewId: req.params.id,
          assignedTo,
        }).catch((err: unknown) => {
          console.error(
            '[reviews] Failed to dispatch review_assigned webhook:',
            err instanceof Error ? err.message : err,
          );
        });
      }

      res.status(200).json({
        assignedTo,
        message: `${assignedTo.length} assignee(s) set.`,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/assign]', message);
      res.status(500).json({ error: 'Failed to assign review.' });
    }
  },
);

// ---------------------------------------------------------------------------
// PATCH /reviews/:id/due-date — Set or clear due date
// ---------------------------------------------------------------------------

reviewsRouter.patch(
  '/reviews/:id/due-date',
  authMiddleware,
  validateBody(setDueDateSchema),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!isDBConnected()) {
        res.status(503).json({ error: 'Database not available.' });
        return;
      }

      const { dueDate } = req.body;

      // Allow clearing
      if (dueDate === null) {
        const result = await Review.updateOne(
          { _id: req.params.id, userId: req.user!.id },
          { $unset: { dueDate: 1 } },
        );

        if (result.matchedCount === 0) {
          res.status(404).json({ error: 'Review not found.' });
          return;
        }

        res.status(200).json({ dueDate: null, message: 'Due date cleared.' });
        return;
      }

      const parsed = new Date(dueDate);

      const result = await Review.updateOne(
        { _id: req.params.id, userId: req.user!.id },
        { dueDate: parsed },
      );

      if (result.matchedCount === 0) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      res.status(200).json({
        dueDate: parsed.toISOString(),
        message: 'Due date set.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[reviews/due-date]', message);
      res.status(500).json({ error: 'Failed to set due date.' });
    }
  },
);
