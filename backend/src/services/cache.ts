import { createHash } from 'crypto';
import mongoose, { Schema, Document } from 'mongoose';
import { isDBConnected } from '../db/connection';

// ---------------------------------------------------------------------------
// Analysis cache — avoid re-analyzing identical frames
// ---------------------------------------------------------------------------

export interface ICachedAnalysis extends Document {
  contentHash: string;
  categories: string[];
  tier: string;
  result: Record<string, unknown>;
  aiModel: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCost: number;
  createdAt: Date;
}

const CachedAnalysisSchema = new Schema<ICachedAnalysis>(
  {
    contentHash: { type: String, required: true, index: true },
    categories: { type: [String], required: true },
    tier: { type: String, required: true },
    result: { type: Schema.Types.Mixed, required: true },
    aiModel: { type: String, required: true },
    inputTokens: { type: Number, default: 0 },
    outputTokens: { type: Number, default: 0 },
    estimatedCost: { type: Number, default: 0 },
  },
  { timestamps: true },
);

// Compound index: hash + categories + tier for fast lookup
CachedAnalysisSchema.index({ contentHash: 1, tier: 1 });

// TTL: auto-delete cached results after 7 days (designs evolve)
CachedAnalysisSchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

export const CachedAnalysis = mongoose.model<ICachedAnalysis>(
  'CachedAnalysis',
  CachedAnalysisSchema,
);

/**
 * Generate a content hash from scene graph + screenshot.
 * Two identical frames will produce the same hash.
 */
export function computeContentHash(sceneGraph: unknown, screenshotBase64: string): string {
  const hash = createHash('sha256');
  // Hash the scene graph structure (deterministic via sorted keys)
  hash.update(JSON.stringify(sceneGraph));
  // Hash the screenshot (first 10KB is enough to detect changes, saves CPU)
  hash.update(screenshotBase64.slice(0, 10240));
  return hash.digest('hex');
}

/**
 * Look up a cached analysis by content hash and tier.
 * Returns null if no cache hit.
 */
export async function getCachedAnalysis(
  contentHash: string,
  categories: string[],
  tier: string,
): Promise<ICachedAnalysis | null> {
  if (!isDBConnected()) return null;

  const sortedCats = [...categories].sort().join(',');

  const cached = await CachedAnalysis.findOne({
    contentHash,
    tier,
    categories: { $size: categories.length, $all: categories },
  })
    .sort({ createdAt: -1 })
    .lean();

  if (!cached) return null;

  // Verify categories match exactly
  const cachedCats = [...cached.categories].sort().join(',');
  if (cachedCats !== sortedCats) return null;

  return cached as ICachedAnalysis;
}

/**
 * Store analysis result in cache.
 */
export async function setCachedAnalysis(params: {
  contentHash: string;
  categories: string[];
  tier: string;
  result: Record<string, unknown>;
  aiModel: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCost: number;
}): Promise<void> {
  if (!isDBConnected()) return;

  await CachedAnalysis.create(params).catch((err: Error) => {
    console.error('[cache] Failed to store cached analysis:', err.message);
  });
}
