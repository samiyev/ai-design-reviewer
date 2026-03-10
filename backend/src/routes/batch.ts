import express, { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { authMiddleware } from '../middleware/auth';
import { tierRateLimiter } from '../middleware/rate-limiter';
import { usageTracker, incrementUsage, getUsageForTier } from '../middleware/usage-tracker';
import { createAIProvider } from '../services/ai-provider-factory';
import { aiCircuitBreaker } from '../services/circuit-breaker';
import { buildSystemPrompt, buildUserMessage } from '../services/prompt-builder';
import type { FeedbackLanguage, IndustryType, DesignTokens } from '../services/prompt-builder';
import { isDBConnected } from '../db/connection';
import { Review } from '../db/models';
import { validateBody, extractJSON, estimateCost } from './analyze';
import type { IssueCategory, Issue } from '../../../src/shared/types/issues';
import type { SceneGraphData } from '../../../src/shared/types/analysis';
import type { UserTier } from '../middleware/auth';
import { trackEvent, incrementCounter } from '../services/analytics';
import { computeContentHash, getCachedAnalysis, setCachedAnalysis } from '../services/cache';

// ---------------------------------------------------------------------------
// Multi-frame batch analysis
// ---------------------------------------------------------------------------

const MAX_BATCH_SIZE = 5;

interface BatchFrame {
  sceneGraph: unknown;
  screenshot: string;
  preCheckIssues?: Issue[];
  categories?: IssueCategory[];
  language?: FeedbackLanguage;
  industry?: IndustryType;
  designTokens?: DesignTokens;
  frameMeta?: {
    id: string;
    name: string;
    width: number;
    height: number;
    childCount: number;
  };
}

export const batchRouter = Router();

/**
 * POST /analyze/batch
 *
 * Accepts an array of frames to analyze in sequence.
 * Pro/team tier only (free users should use single analyze).
 */
// Middleware: reject free tier before rate limiting
function requireProTier(req: Request, res: Response, next: express.NextFunction): void {
  if (req.user && req.user.tier === 'free') {
    res.status(403).json({
      error: 'Batch analysis requires a Pro or Team plan.',
    });
    return;
  }
  next();
}

batchRouter.post(
  '/analyze/batch',
  authMiddleware,
  requireProTier,
  tierRateLimiter,
  usageTracker,
  async (req: Request, res: Response): Promise<void> => {
    const batchId = uuidv4();
    const startMs = Date.now();

    try {
      const tier = req.user!.tier as UserTier;

      const { frames } = req.body as { frames?: BatchFrame[] };
      if (!Array.isArray(frames) || frames.length === 0) {
        res.status(400).json({
          error: 'Request body must contain a "frames" array with at least 1 frame.',
          batchId,
        });
        return;
      }

      if (frames.length > MAX_BATCH_SIZE) {
        res.status(400).json({
          error: `Maximum ${MAX_BATCH_SIZE} frames per batch. Received ${frames.length}.`,
          batchId,
        });
        return;
      }

      trackEvent('batch_analysis_started', req.user!.id, {
        tier,
        frameCount: frames.length,
      });

      // Validate all frames first
      for (let i = 0; i < frames.length; i++) {
        const v = validateBody(frames[i]);
        if (!v.valid) {
          res.status(400).json({
            error: `Frame ${i}: ${v.error}`,
            batchId,
          });
          return;
        }
      }

      // Analyze each frame sequentially (prevents API rate limits)
      const results: Array<{
        frameIndex: number;
        frameName: string;
        result: Record<string, unknown> | null;
        error?: string;
        cached: boolean;
        latencyMs: number;
      }> = [];

      let totalInputTokens = 0;
      let totalOutputTokens = 0;
      let totalCost = 0;

      for (let i = 0; i < frames.length; i++) {
        const frame = frames[i];
        const frameStartMs = Date.now();
        const frameName = frame.frameMeta?.name ?? `Frame ${i + 1}`;

        try {
          const requestedCategories: IssueCategory[] =
            frame.categories && frame.categories.length > 0
              ? frame.categories
              : ([
                  'SPACING',
                  'ALIGNMENT',
                  'TYPOGRAPHY',
                  'COLOR_ACCESSIBILITY',
                  'VISUAL_HIERARCHY',
                  'LAYOUT_QUALITY',
                  'COMPONENT_CONSISTENCY',
                  'GENERAL_UX',
                ] as IssueCategory[]);

          const preCheckIssues: Issue[] = frame.preCheckIssues ?? [];

          // Check cache
          const contentHash = computeContentHash(frame.sceneGraph, frame.screenshot);
          const cached = await getCachedAnalysis(contentHash, requestedCategories, tier);

          if (cached) {
            results.push({
              frameIndex: i,
              frameName,
              result: cached.result as Record<string, unknown>,
              cached: true,
              latencyMs: Date.now() - frameStartMs,
            });
            continue;
          }

          // Build prompt & call AI provider
          const systemPrompt = buildSystemPrompt(
            requestedCategories,
            frame.language,
            frame.industry,
            frame.designTokens,
          );
          const userContent = buildUserMessage({
            sceneGraph: frame.sceneGraph as SceneGraphData,
            screenshotBase64: frame.screenshot,
            preCheckIssues,
            categories: requestedCategories,
          });

          // Circuit breaker check — fail fast if AI provider is down
          if (!aiCircuitBreaker.allowRequest()) {
            results.push({
              frameIndex: i,
              frameName,
              result: null,
              error: 'AI service temporarily unavailable (circuit breaker open)',
              cached: false,
              latencyMs: Date.now() - frameStartMs,
            });
            continue;
          }

          const provider = createAIProvider(tier);
          let response;
          try {
            response = await provider.analyze(systemPrompt, [
              { role: 'user' as const, content: userContent },
            ]);
            aiCircuitBreaker.recordSuccess();
          } catch (aiErr: unknown) {
            const errMsg = aiErr instanceof Error ? aiErr.message : String(aiErr);
            const isTransient = /overloaded|rate limit|5\d\d/i.test(errMsg);

            if (isTransient) {
              try {
                await new Promise((r) => setTimeout(r, 1000));
                response = await provider.analyze(systemPrompt, [
                  { role: 'user' as const, content: userContent },
                ]);
                aiCircuitBreaker.recordSuccess();
              } catch (retryErr: unknown) {
                aiCircuitBreaker.recordFailure();
                throw retryErr;
              }
            } else {
              aiCircuitBreaker.recordFailure();
              throw aiErr;
            }
          }

          const parsed = extractJSON(response.text);
          if (!parsed) {
            results.push({
              frameIndex: i,
              frameName,
              result: null,
              error: 'Failed to parse AI response',
              cached: false,
              latencyMs: Date.now() - frameStartMs,
            });
            continue;
          }

          const frameResult = parsed as Record<string, unknown>;
          const frameCost = estimateCost(
            response.model,
            response.usage.inputTokens,
            response.usage.outputTokens,
          );

          totalInputTokens += response.usage.inputTokens;
          totalOutputTokens += response.usage.outputTokens;
          totalCost += frameCost;

          // Cache result
          setCachedAnalysis({
            contentHash,
            categories: requestedCategories,
            tier,
            result: frameResult,
            aiModel: response.model,
            inputTokens: response.usage.inputTokens,
            outputTokens: response.usage.outputTokens,
            estimatedCost: frameCost,
          });

          // Save review
          if (isDBConnected()) {
            Review.create({
              userId: req.user!.id,
              frameName,
              frameSize: {
                width: frame.frameMeta?.width ?? 0,
                height: frame.frameMeta?.height ?? 0,
              },
              overallScore: (frameResult.overallScore as number) ?? 0,
              categoryScores: frameResult.categoryScores ?? {},
              issuesCount: Array.isArray(frameResult.issues)
                ? (frameResult.issues as unknown[]).length
                : 0,
              categories: requestedCategories,
              aiModel: response.model,
              inputTokens: response.usage.inputTokens,
              outputTokens: response.usage.outputTokens,
              estimatedCost: frameCost,
              latencyMs: Date.now() - frameStartMs,
            }).catch((err: Error) => {
              console.error(`[batch] Failed to save review for frame ${i}:`, err.message);
            });
          }

          results.push({
            frameIndex: i,
            frameName,
            result: frameResult,
            cached: false,
            latencyMs: Date.now() - frameStartMs,
          });
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : 'Unknown error';
          results.push({
            frameIndex: i,
            frameName,
            result: null,
            error: message,
            cached: false,
            latencyMs: Date.now() - frameStartMs,
          });
        }
      }

      // Increment usage for total tokens consumed
      if (totalInputTokens > 0 || totalOutputTokens > 0) {
        await incrementUsage(req.user!.id, {
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          estimatedCost: totalCost,
        });
      }
      const usageInfo = await getUsageForTier(req.user!.id, tier);

      const successCount = results.filter((r) => r.result !== null).length;
      const monthKey = new Date().toISOString().slice(0, 7);
      trackEvent('batch_analysis_completed', req.user!.id, {
        tier,
        frameCount: frames.length,
        successCount,
        totalCost,
        latencyMs: Date.now() - startMs,
      });
      incrementCounter(`analysis_completed:${monthKey}`, successCount);

      res.status(200).json({
        batchId,
        results,
        summary: {
          totalFrames: frames.length,
          successCount,
          failedCount: frames.length - successCount,
          cachedCount: results.filter((r) => r.cached).length,
          totalLatencyMs: Date.now() - startMs,
        },
        usage: {
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          estimatedCost: totalCost,
        },
        quota: {
          used: usageInfo.used,
          limit: usageInfo.limit,
          remaining: usageInfo.remaining,
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error(`[batch] batchId=${batchId} error:`, message);
      trackEvent('batch_analysis_failed', req.user?.id, { error: message });

      res.status(500).json({
        error: 'Batch analysis failed',
        message,
        batchId,
      });
    }
  },
);
