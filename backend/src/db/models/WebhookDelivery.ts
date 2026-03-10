import mongoose, { Schema, Document } from 'mongoose';

export interface IWebhookDelivery extends Document {
  userId: mongoose.Types.ObjectId;
  webhookIndex: number;
  event: string;
  url: string;
  success: boolean;
  statusCode: number | null;
  error?: string;
  latencyMs: number;
  /** Original payload for retry */
  payload?: string;
  /** Number of retry attempts made */
  retryCount: number;
  /** Max retries reached — stop trying */
  retryExhausted: boolean;
  /** When the next retry should be attempted */
  nextRetryAt?: Date;
  createdAt: Date;
}

const WebhookDeliverySchema = new Schema<IWebhookDelivery>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    webhookIndex: {
      type: Number,
      required: true,
    },
    event: {
      type: String,
      required: true,
    },
    url: {
      type: String,
      required: true,
    },
    success: {
      type: Boolean,
      required: true,
    },
    statusCode: {
      type: Number,
      default: null,
    },
    error: {
      type: String,
    },
    latencyMs: {
      type: Number,
      default: 0,
    },
    payload: {
      type: String,
    },
    retryCount: {
      type: Number,
      default: 0,
    },
    retryExhausted: {
      type: Boolean,
      default: false,
    },
    nextRetryAt: {
      type: Date,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

// Query delivery history per user+webhook, newest first
WebhookDeliverySchema.index({ userId: 1, webhookIndex: 1, createdAt: -1 });

// TTL: auto-delete deliveries older than 30 days
WebhookDeliverySchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

// Retry scheduler: find failed, non-exhausted deliveries ready for retry
WebhookDeliverySchema.index({ success: 1, retryExhausted: 1, nextRetryAt: 1 });

export const WebhookDelivery = mongoose.model<IWebhookDelivery>(
  'WebhookDelivery',
  WebhookDeliverySchema,
);
