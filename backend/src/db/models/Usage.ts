import mongoose, { Schema, Document } from 'mongoose';

export interface IUsage extends Document {
  userId: mongoose.Types.ObjectId;
  month: string; // "YYYY-MM"
  reviewCount: number;
  tokensConsumed: number;
  estimatedCost: number;
}

const UsageSchema = new Schema<IUsage>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    month: {
      type: String,
      required: true,
    },
    reviewCount: {
      type: Number,
      default: 0,
    },
    tokensConsumed: {
      type: Number,
      default: 0,
    },
    estimatedCost: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  },
);

// Compound index: one record per user per month
UsageSchema.index({ userId: 1, month: 1 }, { unique: true });

export const Usage = mongoose.model<IUsage>('Usage', UsageSchema);
