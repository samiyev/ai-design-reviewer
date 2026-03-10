import mongoose, { Schema, Document } from 'mongoose';

export interface ISavedFilter extends Document {
  userId: mongoose.Types.ObjectId;
  name: string;
  /** Stored filter parameters (minScore, maxScore, tags, archived, etc.) */
  filters: Record<string, unknown>;
  createdAt: Date;
}

const SavedFilterSchema = new Schema<ISavedFilter>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      maxlength: 100,
    },
    filters: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

// One user's saved filters
SavedFilterSchema.index({ userId: 1, createdAt: -1 });

export const SavedFilter = mongoose.model<ISavedFilter>('SavedFilter', SavedFilterSchema);
