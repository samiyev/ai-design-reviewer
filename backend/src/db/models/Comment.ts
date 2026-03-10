import mongoose, { Schema, Document } from 'mongoose';

export interface IComment extends Document {
  reviewId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  /** If set, this comment is a reply to another comment */
  parentCommentId?: mongoose.Types.ObjectId;
  /** Optional: ties the comment to a specific issue index */
  issueIndex?: number;
  text: string;
  /** Extracted @mentions (user IDs) from text */
  mentions: string[];
  editedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const CommentSchema = new Schema<IComment>(
  {
    reviewId: {
      type: Schema.Types.ObjectId,
      ref: 'Review',
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    parentCommentId: {
      type: Schema.Types.ObjectId,
      ref: 'Comment',
    },
    issueIndex: {
      type: Number,
    },
    text: {
      type: String,
      required: true,
      maxlength: 2000,
    },
    mentions: {
      type: [String],
      default: [],
    },
    editedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  },
);

// Fast lookup for all comments on a review, sorted by time
CommentSchema.index({ reviewId: 1, createdAt: 1 });

// Comments filtered by issue index within a review
CommentSchema.index({ reviewId: 1, issueIndex: 1 });

export const Comment = mongoose.model<IComment>('Comment', CommentSchema);
