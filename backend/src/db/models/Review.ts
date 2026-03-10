import mongoose, { Schema, Document } from 'mongoose';

export type IssueStatusValue = 'open' | 'accepted' | 'dismissed';
export type ReviewStatus = 'draft' | 'pending_review' | 'approved' | 'changes_requested';

export interface IReview extends Document {
  userId: mongoose.Types.ObjectId;
  frameName: string;
  frameSize: { width: number; height: number };
  overallScore: number;
  categoryScores: Record<string, number>;
  issuesCount: number;
  categories: string[];
  aiModel: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCost: number;
  latencyMs: number;
  /** Per-issue statuses: key = issue index (string), value = status */
  issueStatuses: Map<string, IssueStatusValue>;
  /** Workflow status for design review process */
  reviewStatus: ReviewStatus;
  /** Free-text notes attached to this review */
  notes: string[];
  /** User-defined tags for organizing reviews */
  tags: string[];
  /** Whether the review is pinned/favorited */
  pinned: boolean;
  /** Whether the review is archived */
  archived: boolean;
  /** Public share token — when set, review is accessible without auth via GET /reviews/shared/:token */
  shareToken?: string;
  /** Assigned reviewers (user IDs) */
  assignedTo: mongoose.Types.ObjectId[];
  /** Optional due date for the review */
  dueDate?: Date;
  createdAt: Date;
}

const ReviewSchema = new Schema<IReview>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    frameName: {
      type: String,
      default: 'Untitled',
    },
    frameSize: {
      width: { type: Number, default: 0 },
      height: { type: Number, default: 0 },
    },
    overallScore: {
      type: Number,
      min: 0,
      max: 100,
    },
    categoryScores: {
      type: Schema.Types.Mixed,
      default: {},
    },
    issuesCount: {
      type: Number,
      default: 0,
    },
    categories: {
      type: [String],
      default: [],
    },
    aiModel: {
      type: String,
    },
    inputTokens: {
      type: Number,
      default: 0,
    },
    outputTokens: {
      type: Number,
      default: 0,
    },
    estimatedCost: {
      type: Number,
      default: 0,
    },
    latencyMs: {
      type: Number,
      default: 0,
    },
    issueStatuses: {
      type: Map,
      of: {
        type: String,
        enum: ['open', 'accepted', 'dismissed'],
      },
      default: new Map(),
    },
    reviewStatus: {
      type: String,
      enum: ['draft', 'pending_review', 'approved', 'changes_requested'],
      default: 'draft',
    },
    notes: {
      type: [String],
      default: [],
    },
    tags: {
      type: [String],
      default: [],
    },
    pinned: {
      type: Boolean,
      default: false,
    },
    archived: {
      type: Boolean,
      default: false,
    },
    shareToken: {
      type: String,
      sparse: true,
      unique: true,
    },
    assignedTo: {
      type: [Schema.Types.ObjectId],
      ref: 'User',
      default: [],
    },
    dueDate: {
      type: Date,
    },
  },
  {
    timestamps: true,
  },
);

// Index for querying user's review history
ReviewSchema.index({ userId: 1, createdAt: -1 });

// Compound: default listing (non-archived reviews by user, sorted by date)
ReviewSchema.index({ userId: 1, archived: 1, createdAt: -1 });

// Compound: sort-by-score queries
ReviewSchema.index({ userId: 1, archived: 1, overallScore: -1 });

// Tag-filtered queries (multikey index on array field)
ReviewSchema.index({ userId: 1, tags: 1 });

// Assigned-to queries (multikey index on array field)
ReviewSchema.index({ assignedTo: 1, createdAt: -1 });

export const Review = mongoose.model<IReview>('Review', ReviewSchema);
