import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { authMiddleware } from '../middleware/auth';
import { tierRateLimiter } from '../middleware/rate-limiter';
import { usageTracker, incrementUsage, getUsageForTier } from '../middleware/usage-tracker';
import { createAIProvider } from '../services/ai-provider-factory';
import { aiCircuitBreaker } from '../services/circuit-breaker';
import {
  buildSystemPrompt,
  buildUserMessage,
  SUPPORTED_LANGUAGES,
  SUPPORTED_INDUSTRIES,
} from '../services/prompt-builder';
import type { FeedbackLanguage, IndustryType, DesignTokens } from '../services/prompt-builder';
import { isDBConnected } from '../db/connection';
import { Review } from '../db/models';
import type { IssueCategory, Issue } from '../../../src/shared/types/issues';
import type { SceneGraphData } from '../../../src/shared/types/analysis';
import type { UserTier } from '../middleware/auth';
import { trackEvent, incrementCounter } from '../services/analytics';
import { computeContentHash, getCachedAnalysis, setCachedAnalysis } from '../services/cache';
import { notifySlack } from '../services/slack';
import { dispatchWebhooks } from '../services/webhook';
import { User } from '../db/models';

// ---------------------------------------------------------------------------
// Tier-based category restrictions
// ---------------------------------------------------------------------------

const FREE_TIER_CATEGORIES: Set<string> = new Set(['SPACING', 'ALIGNMENT', 'TYPOGRAPHY']);

/** Filter categories to only those allowed for the user's tier. */
function enforceTierCategories(
  requestedCategories: IssueCategory[],
  tier: UserTier,
): { allowed: IssueCategory[]; restricted: IssueCategory[] } {
  if (tier === 'pro' || tier === 'team') {
    return { allowed: requestedCategories, restricted: [] };
  }
  // Free tier — only 3 categories
  const allowed: IssueCategory[] = [];
  const restricted: IssueCategory[] = [];
  for (const cat of requestedCategories) {
    if (FREE_TIER_CATEGORIES.has(cat)) {
      allowed.push(cat);
    } else {
      restricted.push(cat);
    }
  }
  return {
    allowed:
      allowed.length > 0 ? allowed : (['SPACING', 'ALIGNMENT', 'TYPOGRAPHY'] as IssueCategory[]),
    restricted,
  };
}

const TIER_FEATURES: Record<UserTier, { canvasAnnotations: boolean; exportReport: boolean }> = {
  free: { canvasAnnotations: false, exportReport: false },
  pro: { canvasAnnotations: true, exportReport: true },
  team: { canvasAnnotations: true, exportReport: true },
};

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

const VALID_CATEGORIES: Set<string> = new Set<string>([
  'SPACING',
  'ALIGNMENT',
  'TYPOGRAPHY',
  'COLOR_ACCESSIBILITY',
  'VISUAL_HIERARCHY',
  'LAYOUT_QUALITY',
  'COMPONENT_CONSISTENCY',
  'GENERAL_UX',
]);

interface AnalyzeRequestBody {
  sceneGraph: unknown;
  screenshot: string; // base64
  preCheckIssues?: Issue[];
  categories?: IssueCategory[];
  language?: FeedbackLanguage;
  industry?: IndustryType;
  severityThreshold?: 'ALL' | 'WARNING_UP' | 'CRITICAL_ONLY';
  designTokens?: DesignTokens;
  frameMeta?: {
    id: string;
    name: string;
    width: number;
    height: number;
    childCount: number;
  };
}

// Maximum allowed sizes
const MAX_SCENE_GRAPH_SIZE = 5_000_000; // 5 MB stringified JSON
const MAX_SCREENSHOT_RAW_BYTES = 10 * 1024 * 1024; // 10 MB decoded

/**
 * Validate that a string is legal base64 (standard or URL-safe, with optional
 * padding). We accept an optional data-URI prefix like "data:image/png;base64,".
 */
export function isValidBase64(str: string): boolean {
  // Strip optional data-URI prefix
  const raw = str.includes(',') ? str.split(',')[1] : str;
  // base64 alphabet + padding
  return /^[A-Za-z0-9+/\-_]*={0,2}$/.test(raw);
}

/**
 * Return the approximate decoded byte length of a base64 string.
 */
export function base64DecodedLength(str: string): number {
  const raw = str.includes(',') ? str.split(',')[1] : str;
  const padding = (raw.match(/=+$/) || [''])[0].length;
  return Math.floor((raw.length * 3) / 4) - padding;
}

export function validateBody(
  body: unknown,
): { valid: true; data: AnalyzeRequestBody } | { valid: false; error: string; status?: number } {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'Request body must be a JSON object.' };
  }

  const b = body as Record<string, unknown>;

  if (!b.sceneGraph || typeof b.sceneGraph !== 'object') {
    return { valid: false, error: 'Missing or invalid "sceneGraph" field.' };
  }

  // --- Scene graph size check ---
  const sceneGraphSize = JSON.stringify(b.sceneGraph).length;
  if (sceneGraphSize > MAX_SCENE_GRAPH_SIZE) {
    return {
      valid: false,
      error: `Scene graph is too large (${sceneGraphSize} bytes). Maximum allowed is ${MAX_SCENE_GRAPH_SIZE} bytes.`,
      status: 413,
    };
  }

  if (!b.screenshot || typeof b.screenshot !== 'string') {
    return {
      valid: false,
      error: 'Missing or invalid "screenshot" field (expected base64 string).',
    };
  }

  // --- Screenshot base64 validity ---
  if (!isValidBase64(b.screenshot)) {
    return { valid: false, error: '"screenshot" is not valid base64.' };
  }

  // --- Screenshot decoded size check ---
  const rawBytes = base64DecodedLength(b.screenshot);
  if (rawBytes > MAX_SCREENSHOT_RAW_BYTES) {
    return {
      valid: false,
      error: `Screenshot is too large (~${(rawBytes / (1024 * 1024)).toFixed(1)} MB decoded). Maximum allowed is 10 MB.`,
      status: 413,
    };
  }

  // Validate language if provided
  if (b.language !== undefined) {
    if (
      typeof b.language !== 'string' ||
      !(SUPPORTED_LANGUAGES as readonly string[]).includes(b.language)
    ) {
      return {
        valid: false,
        error: `Invalid language "${b.language}". Supported: ${SUPPORTED_LANGUAGES.join(', ')}`,
      };
    }
  }

  // Validate industry if provided
  if (b.industry !== undefined) {
    if (
      typeof b.industry !== 'string' ||
      !(SUPPORTED_INDUSTRIES as readonly string[]).includes(b.industry)
    ) {
      return {
        valid: false,
        error: `Invalid industry "${b.industry}". Supported: ${SUPPORTED_INDUSTRIES.join(', ')}`,
      };
    }
  }

  // Validate categories if provided
  if (b.categories !== undefined) {
    if (!Array.isArray(b.categories)) {
      return { valid: false, error: '"categories" must be an array of category strings.' };
    }
    for (const cat of b.categories) {
      if (!VALID_CATEGORIES.has(cat)) {
        return {
          valid: false,
          error: `Invalid category "${cat}". Valid: ${[...VALID_CATEGORIES].join(', ')}`,
        };
      }
    }
  }

  // Validate severityThreshold if provided
  if (b.severityThreshold !== undefined) {
    const validThresholds = ['ALL', 'WARNING_UP', 'CRITICAL_ONLY'];
    if (!validThresholds.includes(b.severityThreshold as string)) {
      return {
        valid: false,
        error: `Invalid severityThreshold "${b.severityThreshold}". Supported: ${validThresholds.join(', ')}`,
      };
    }
  }

  return { valid: true, data: b as unknown as AnalyzeRequestBody };
}

// ---------------------------------------------------------------------------
// Severity threshold filter
// ---------------------------------------------------------------------------

const SEVERITY_RANK: Record<string, number> = { CRITICAL: 3, WARNING: 2, INFO: 1 };

/** Filter issues by minimum severity threshold. */
export function filterBySeverity(
  issues: Array<{ severity?: string; [k: string]: unknown }>,
  threshold?: string,
): typeof issues {
  if (!threshold || threshold === 'ALL') return issues;
  const minRank = threshold === 'CRITICAL_ONLY' ? 3 : threshold === 'WARNING_UP' ? 2 : 0;
  return issues.filter((i) => (SEVERITY_RANK[i.severity ?? ''] ?? 0) >= minRank);
}

// ---------------------------------------------------------------------------
// JSON extraction from potentially messy LLM output
// ---------------------------------------------------------------------------

export function extractJSON(raw: string): unknown {
  // Try direct parse first
  try {
    return JSON.parse(raw);
  } catch {
    // ignore
  }

  // Strip markdown fences
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // ignore
    }
  }

  // Find the first { ... last }
  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(raw.slice(firstBrace, lastBrace + 1));
    } catch {
      // ignore
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Cost estimation (rough, based on public Anthropic pricing as of early 2025)
// ---------------------------------------------------------------------------

export function estimateCost(model: string, input: number, output: number): number {
  // Prices per million tokens
  const pricing: Record<string, { input: number; output: number }> = {
    'claude-haiku-4-5-20250514': { input: 0.8, output: 4.0 },
    'claude-sonnet-4-5-20250514': { input: 3.0, output: 15.0 },
    'gemini-2.0-flash': { input: 0.1, output: 0.4 },
    'gemini-2.5-pro': { input: 1.25, output: 10.0 },
  };
  const p = pricing[model] ?? { input: 3.0, output: 15.0 };
  return (input / 1_000_000) * p.input + (output / 1_000_000) * p.output;
}

// ---------------------------------------------------------------------------
// Quota helper — adds warning when near limit
// ---------------------------------------------------------------------------

interface QuotaInfo {
  used: number;
  limit: number;
  remaining: number;
}

function buildQuotaResponse(info: QuotaInfo): QuotaInfo & { warning?: string } {
  const result: QuotaInfo & { warning?: string } = {
    used: info.used,
    limit: info.limit,
    remaining: info.remaining,
  };

  if (info.limit > 0) {
    const pct = info.used / info.limit;
    if (pct >= 0.95) {
      result.warning = `You have used ${info.used}/${info.limit} reviews this month (${Math.round(pct * 100)}%). Upgrade your plan to avoid interruptions.`;
    } else if (pct >= 0.8) {
      result.warning = `You have used ${info.used}/${info.limit} reviews this month (${Math.round(pct * 100)}%). Consider upgrading your plan.`;
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export const analyzeRouter = Router();

analyzeRouter.post(
  '/analyze',
  authMiddleware,
  tierRateLimiter,
  usageTracker,
  async (req: Request, res: Response): Promise<void> => {
    const requestId = uuidv4();
    const startMs = Date.now();

    try {
      // ---- Validate ----
      const validation = validateBody(req.body);
      if (!validation.valid) {
        res.status(validation.status ?? 400).json({ error: validation.error, requestId });
        return;
      }
      const { data } = validation;

      const tier = req.user!.tier as UserTier;

      const requestedCategories: IssueCategory[] =
        data.categories && data.categories.length > 0
          ? data.categories
          : ([...VALID_CATEGORIES] as IssueCategory[]);

      // Enforce tier-based category restrictions
      const { allowed: categories, restricted: restrictedCategories } = enforceTierCategories(
        requestedCategories,
        tier,
      );

      const features = TIER_FEATURES[tier];

      trackEvent('analysis_started', req.user!.id, {
        tier,
        categories,
        frameName: data.frameMeta?.name,
      });

      const preCheckIssues: Issue[] = data.preCheckIssues ?? [];

      // ---- Cache check ----
      const contentHash = computeContentHash(data.sceneGraph, data.screenshot);
      const cached = await getCachedAnalysis(contentHash, categories, tier);
      if (cached) {
        const usageInfo = await getUsageForTier(req.user!.id, tier);
        trackEvent('analysis_completed', req.user!.id, {
          tier,
          cached: true,
          score: (cached.result as Record<string, unknown>).overallScore,
        });

        res.status(200).json({
          ...cached.result,
          meta: {
            model: cached.aiModel,
            latencyMs: Date.now() - startMs,
            requestId,
            cached: true,
          },
          quota: {
            used: usageInfo.used,
            limit: usageInfo.limit,
            remaining: usageInfo.remaining,
          },
          tier: {
            current: tier,
            analyzedCategories: categories,
            restrictedCategories,
            features,
          },
        });
        return;
      }

      // ---- Build prompt ----
      const systemPrompt = buildSystemPrompt(
        categories,
        data.language,
        data.industry,
        data.designTokens,
      );
      const userContent = buildUserMessage({
        sceneGraph: data.sceneGraph as SceneGraphData,
        screenshotBase64: data.screenshot,
        preCheckIssues,
        categories,
      });

      const messages = [{ role: 'user' as const, content: userContent }];

      // ---- Call AI provider (with circuit breaker + transient retry) ----
      if (!aiCircuitBreaker.allowRequest()) {
        res.status(503).json({
          error: 'AI service temporarily unavailable. Please retry shortly.',
          requestId,
          circuitBreaker: 'open',
        });
        return;
      }

      const provider = createAIProvider(tier);

      let response;
      try {
        response = await provider.analyze(systemPrompt, messages);
        aiCircuitBreaker.recordSuccess();
      } catch (aiErr: unknown) {
        const errMsg = aiErr instanceof Error ? aiErr.message : String(aiErr);
        const isTransient = /overloaded|rate limit|5\d\d/i.test(errMsg);

        if (isTransient) {
          // Retry once after 1s for transient errors
          try {
            await new Promise((r) => setTimeout(r, 1000));
            response = await provider.analyze(systemPrompt, messages);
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

      // ---- Parse JSON (with one retry) ----
      let parsed = extractJSON(response.text);

      if (!parsed) {
        // Retry: ask the model to fix the JSON
        const retryMessages = [
          ...messages,
          { role: 'assistant' as const, content: response.text },
          {
            role: 'user' as const,
            content:
              'Your previous response was not valid JSON. Please respond with ONLY the JSON object as specified, with no other text or markdown formatting.',
          },
        ];

        response = await provider.analyze(systemPrompt, retryMessages);
        parsed = extractJSON(response.text);

        if (!parsed) {
          res.status(502).json({
            error: 'Failed to parse AI response as JSON after retry.',
            requestId,
          });
          return;
        }
      }

      // ---- Validate parsed structure minimally ----
      const result = parsed as Record<string, unknown>;
      if (typeof result.overallScore !== 'number' || !result.issues || !result.summary) {
        res.status(502).json({
          error: 'AI response JSON is missing required fields (overallScore, issues, summary).',
          requestId,
        });
        return;
      }

      const latencyMs = Date.now() - startMs;
      const cost = estimateCost(
        response.model,
        response.usage.inputTokens,
        response.usage.outputTokens,
      );

      // ---- Increment usage on success ----
      await incrementUsage(req.user!.id, {
        inputTokens: response.usage.inputTokens,
        outputTokens: response.usage.outputTokens,
        estimatedCost: cost,
      });
      const usageInfo = await getUsageForTier(req.user!.id, tier);

      // ---- Save review to DB (fire-and-forget) ----
      if (isDBConnected()) {
        Review.create({
          userId: req.user!.id,
          frameName: data.frameMeta?.name ?? 'Untitled',
          frameSize: {
            width: data.frameMeta?.width ?? 0,
            height: data.frameMeta?.height ?? 0,
          },
          overallScore: result.overallScore as number,
          categoryScores: result.categoryScores ?? {},
          issuesCount: Array.isArray(result.issues) ? (result.issues as unknown[]).length : 0,
          categories,
          aiModel: response.model,
          inputTokens: response.usage.inputTokens,
          outputTokens: response.usage.outputTokens,
          estimatedCost: cost,
          latencyMs,
        }).catch((err: Error) => {
          console.error('[analyze] Failed to save review:', err.message);
        });
      }

      // ---- Cache result (fire-and-forget) ----
      setCachedAnalysis({
        contentHash,
        categories,
        tier,
        result: result as Record<string, unknown>,
        aiModel: response.model,
        inputTokens: response.usage.inputTokens,
        outputTokens: response.usage.outputTokens,
        estimatedCost: cost,
      });

      // ---- Track success ----
      const monthKey = new Date().toISOString().slice(0, 7); // "2026-02"
      trackEvent('analysis_completed', req.user!.id, {
        tier,
        score: result.overallScore,
        issueCount: Array.isArray(result.issues) ? (result.issues as unknown[]).length : 0,
        latencyMs,
        model: response.model,
      });
      incrementCounter(`analysis_completed:${monthKey}`);

      // ---- Slack + generic webhook notifications (fire-and-forget) ----
      if (isDBConnected()) {
        // Update last analysis timestamp
        User.updateOne({ _id: req.user!.id }, { lastAnalysisAt: new Date() }).catch(
          (err: unknown) => {
            console.error(
              '[analyze] Failed to update lastAnalysisAt:',
              err instanceof Error ? err.message : err,
            );
          },
        );

        User.findById(req.user!.id)
          .select('slackWebhookUrl webhooks')
          .lean()
          .then((u) => {
            if (u?.slackWebhookUrl) {
              notifySlack(u.slackWebhookUrl, {
                frameName: data.frameMeta?.name ?? 'Untitled',
                overallScore: result.overallScore as number,
                issueCount: Array.isArray(result.issues) ? (result.issues as unknown[]).length : 0,
                categories,
                summary: result.summary as string,
              }).catch((err: unknown) => {
                console.error(
                  '[analyze] Slack notification failed:',
                  err instanceof Error ? err.message : err,
                );
              });
            }
            if (u?.webhooks && u.webhooks.length > 0) {
              dispatchWebhooks(
                u.webhooks as Array<{ url: string; events: string[]; active: boolean }>,
                'analysis_completed',
                {
                  frameName: data.frameMeta?.name ?? 'Untitled',
                  overallScore: result.overallScore as number,
                  issueCount: Array.isArray(result.issues)
                    ? (result.issues as unknown[]).length
                    : 0,
                  categories,
                  summary: result.summary as string,
                },
              )
                .then((deliveryResults) => {
                  // Update lastDelivery on each matching webhook (fire-and-forget)
                  if (deliveryResults.length > 0) {
                    const updates: Record<string, unknown> = {};
                    for (const dr of deliveryResults) {
                      const idx = (u.webhooks ?? []).findIndex(
                        (w: { url: string }) => w.url === dr.url,
                      );
                      if (idx >= 0) {
                        updates[`webhooks.${idx}.lastDelivery`] = {
                          success: dr.success,
                          statusCode: dr.statusCode,
                          timestamp: dr.timestamp,
                          ...(dr.error ? { error: dr.error } : {}),
                        };
                      }
                    }
                    if (Object.keys(updates).length > 0) {
                      User.updateOne({ _id: req.user!.id }, { $set: updates }).catch(
                        (err: unknown) => {
                          console.error(
                            '[analyze] Failed to update webhook lastDelivery:',
                            err instanceof Error ? err.message : err,
                          );
                        },
                      );
                    }
                  }
                })
                .catch((err: unknown) => {
                  console.error(
                    '[analyze] Webhook dispatch failed:',
                    err instanceof Error ? err.message : err,
                  );
                });
            }
          })
          .catch((err: unknown) => {
            console.error(
              '[analyze] Failed to load user for notifications:',
              err instanceof Error ? err.message : err,
            );
          });
      }

      // ---- Apply severity threshold ----
      const filteredIssues = filterBySeverity(
        result.issues as Array<{ severity?: string }>,
        data.severityThreshold,
      );

      // ---- Respond ----
      res.status(200).json({
        ...result,
        issues: filteredIssues,
        usage: {
          inputTokens: response.usage.inputTokens,
          outputTokens: response.usage.outputTokens,
          estimatedCost: cost,
        },
        meta: {
          model: response.model,
          latencyMs,
          requestId,
          severityThreshold: data.severityThreshold ?? 'ALL',
          totalIssuesBeforeFilter: Array.isArray(result.issues)
            ? (result.issues as unknown[]).length
            : 0,
        },
        quota: buildQuotaResponse(usageInfo),
        tier: {
          current: tier,
          analyzedCategories: categories,
          restrictedCategories,
          features,
        },
      });
    } catch (err: unknown) {
      const latencyMs = Date.now() - startMs;
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error(`[analyze] requestId=${requestId} error after ${latencyMs}ms:`, message);

      trackEvent('analysis_failed', req.user?.id, { error: message, latencyMs });

      res.status(500).json({
        error: 'Analysis failed',
        message,
        requestId,
      });
    }
  },
);

// ---------------------------------------------------------------------------
// POST /analyze/stream — SSE streaming endpoint
// ---------------------------------------------------------------------------

analyzeRouter.post(
  '/analyze/stream',
  authMiddleware,
  tierRateLimiter,
  usageTracker,
  async (req: Request, res: Response): Promise<void> => {
    const requestId = uuidv4();
    const startMs = Date.now();

    // SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Request-Id': requestId,
    });

    const sendSSE = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const validation = validateBody(req.body);
      if (!validation.valid) {
        sendSSE('error', { error: validation.error, requestId });
        res.end();
        return;
      }
      const { data } = validation;

      const tier = req.user!.tier as UserTier;
      const requestedCategories: IssueCategory[] =
        data.categories && data.categories.length > 0
          ? data.categories
          : ([...VALID_CATEGORIES] as IssueCategory[]);

      const { allowed: categories, restricted: restrictedCategories } = enforceTierCategories(
        requestedCategories,
        tier,
      );
      const features = TIER_FEATURES[tier];
      const preCheckIssues: Issue[] = data.preCheckIssues ?? [];

      trackEvent('analysis_started', req.user!.id, {
        tier,
        categories,
        streaming: true,
        frameName: data.frameMeta?.name,
      });

      // ---- Cache check ----
      const contentHash = computeContentHash(data.sceneGraph, data.screenshot);
      const cached = await getCachedAnalysis(contentHash, categories, tier);
      if (cached) {
        sendSSE('cached', { cached: true });
        sendSSE('result', cached.result);
        sendSSE('done', { requestId, cached: true, latencyMs: Date.now() - startMs });
        res.end();
        return;
      }

      sendSSE('progress', { step: 'Building prompt...', percent: 10 });

      const systemPrompt = buildSystemPrompt(
        categories,
        data.language,
        data.industry,
        data.designTokens,
      );
      const userContent = buildUserMessage({
        sceneGraph: data.sceneGraph as SceneGraphData,
        screenshotBase64: data.screenshot,
        preCheckIssues,
        categories,
      });

      const messages = [{ role: 'user' as const, content: userContent }];

      sendSSE('progress', { step: 'AI is reviewing...', percent: 30 });

      // ---- Stream from AI provider (with circuit breaker) ----
      if (!aiCircuitBreaker.allowRequest()) {
        sendSSE('error', {
          error: 'AI service temporarily unavailable. Please retry shortly.',
          requestId,
          circuitBreaker: 'open',
        });
        res.end();
        return;
      }

      const provider = createAIProvider(tier);
      let charCount = 0;

      let response;
      try {
        response = await provider.analyzeStream(systemPrompt, messages, (delta: string) => {
          charCount += delta.length;
          sendSSE('delta', { text: delta, totalChars: charCount });
        });
        aiCircuitBreaker.recordSuccess();
      } catch (aiErr: unknown) {
        const errMsg = aiErr instanceof Error ? aiErr.message : String(aiErr);
        const isTransient = /overloaded|rate limit|5\d\d/i.test(errMsg);

        if (isTransient) {
          try {
            await new Promise((r) => setTimeout(r, 1000));
            response = await provider.analyzeStream(systemPrompt, messages, (delta: string) => {
              charCount += delta.length;
              sendSSE('delta', { text: delta, totalChars: charCount });
            });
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

      sendSSE('progress', { step: 'Processing results...', percent: 90 });

      // ---- Parse ----
      const parsed = extractJSON(response.text);
      if (!parsed) {
        sendSSE('error', { error: 'Failed to parse AI response as JSON.', requestId });
        res.end();
        return;
      }

      const result = parsed as Record<string, unknown>;
      if (typeof result.overallScore !== 'number' || !result.issues || !result.summary) {
        sendSSE('error', { error: 'AI response missing required fields.', requestId });
        res.end();
        return;
      }

      const latencyMs = Date.now() - startMs;
      const cost = estimateCost(
        response.model,
        response.usage.inputTokens,
        response.usage.outputTokens,
      );

      await incrementUsage(req.user!.id, {
        inputTokens: response.usage.inputTokens,
        outputTokens: response.usage.outputTokens,
        estimatedCost: cost,
      });
      const usageInfo = await getUsageForTier(req.user!.id, tier);

      // Cache result
      setCachedAnalysis({
        contentHash,
        categories,
        tier,
        result,
        aiModel: response.model,
        inputTokens: response.usage.inputTokens,
        outputTokens: response.usage.outputTokens,
        estimatedCost: cost,
      });

      // Save review
      if (isDBConnected()) {
        Review.create({
          userId: req.user!.id,
          frameName: data.frameMeta?.name ?? 'Untitled',
          frameSize: {
            width: data.frameMeta?.width ?? 0,
            height: data.frameMeta?.height ?? 0,
          },
          overallScore: result.overallScore as number,
          categoryScores: result.categoryScores ?? {},
          issuesCount: Array.isArray(result.issues) ? (result.issues as unknown[]).length : 0,
          categories,
          aiModel: response.model,
          inputTokens: response.usage.inputTokens,
          outputTokens: response.usage.outputTokens,
          estimatedCost: cost,
          latencyMs,
        }).catch((err: Error) => {
          console.error('[analyze/stream] Failed to save review:', err.message);
        });
      }

      const monthKey = new Date().toISOString().slice(0, 7);
      trackEvent('analysis_completed', req.user!.id, {
        tier,
        streaming: true,
        score: result.overallScore,
        latencyMs,
        model: response.model,
      });
      incrementCounter(`analysis_completed:${monthKey}`);

      // ---- Final result ----
      sendSSE('result', {
        ...result,
        usage: {
          inputTokens: response.usage.inputTokens,
          outputTokens: response.usage.outputTokens,
          estimatedCost: cost,
        },
        meta: { model: response.model, latencyMs, requestId },
        quota: buildQuotaResponse(usageInfo),
        tier: {
          current: tier,
          analyzedCategories: categories,
          restrictedCategories,
          features,
        },
      });

      sendSSE('done', { requestId, latencyMs });
      res.end();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      trackEvent('analysis_failed', req.user?.id, { error: message, streaming: true });
      sendSSE('error', { error: message, requestId });
      res.end();
    }
  },
);
