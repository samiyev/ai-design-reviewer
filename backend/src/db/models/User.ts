import mongoose, { Schema, Document } from 'mongoose';
import type { UserTier } from '../../middleware/auth';

export type SeverityThreshold = 'ALL' | 'WARNING_UP' | 'CRITICAL_ONLY';

export interface IUser extends Document {
  apiKeyHash: string;
  tier: UserTier;
  email?: string;
  passwordHash?: string;
  displayName?: string;
  isActive: boolean;
  lemonSqueezyCustomerId?: string;
  lemonSqueezySubscriptionId?: string;
  trialEndsAt?: Date;
  lastLoginAt?: Date;
  lastAnalysisAt?: Date;
  emailVerified: boolean;
  emailVerificationTokenHash?: string;
  emailVerificationExpiresAt?: Date;
  loginAttempts: number;
  lockUntil?: Date;
  tokenVersion: number;
  resetTokenHash?: string;
  resetTokenExpiresAt?: Date;
  /** Minimum severity to include in results: ALL, WARNING_UP, CRITICAL_ONLY */
  severityThreshold?: SeverityThreshold;
  /** Preferred industry for AI prompts */
  preferredIndustry?: string;
  /** Custom design tokens for AI compliance checks */
  designTokens?: {
    spacingScale?: number[];
    allowedFonts?: string[];
    maxColors?: number;
    primaryColors?: string[];
    minBodyFontSize?: number;
    customRules?: string[];
  };
  /** Notification preferences */
  notificationPreferences?: {
    emailOnAnalysisComplete: boolean;
    emailWeeklyDigest: boolean;
    emailSecurityAlerts: boolean;
  };
  /** Slack webhook URL for review notifications */
  slackWebhookUrl?: string;
  /** Generic webhooks for external integrations */
  webhooks?: Array<{
    url: string;
    events: string[]; // e.g. ['analysis_completed', 'review_status_changed']
    label?: string;
    active: boolean;
    lastDelivery?: {
      success: boolean;
      statusCode: number | null;
      timestamp: string;
      error?: string;
    };
  }>;
  /** Secret for HMAC-SHA256 signing outgoing webhook payloads */
  webhookSecret?: string;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    apiKeyHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    tier: {
      type: String,
      enum: ['free', 'pro', 'team'],
      default: 'free',
    },
    email: {
      type: String,
      sparse: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    passwordHash: {
      type: String,
    },
    displayName: {
      type: String,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    lemonSqueezyCustomerId: {
      type: String,
      sparse: true,
    },
    lemonSqueezySubscriptionId: {
      type: String,
      sparse: true,
    },
    trialEndsAt: {
      type: Date,
    },
    lastLoginAt: {
      type: Date,
    },
    lastAnalysisAt: {
      type: Date,
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerificationTokenHash: {
      type: String,
    },
    emailVerificationExpiresAt: {
      type: Date,
    },
    loginAttempts: {
      type: Number,
      default: 0,
    },
    lockUntil: {
      type: Date,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    resetTokenHash: {
      type: String,
    },
    resetTokenExpiresAt: {
      type: Date,
    },
    severityThreshold: {
      type: String,
      enum: ['ALL', 'WARNING_UP', 'CRITICAL_ONLY'],
      default: 'ALL',
    },
    preferredIndustry: {
      type: String,
      enum: ['general', 'saas', 'ecommerce', 'mobile', 'fintech', 'healthcare'],
      default: 'general',
    },
    designTokens: {
      type: Schema.Types.Mixed,
      default: null,
    },
    notificationPreferences: {
      emailOnAnalysisComplete: { type: Boolean, default: true },
      emailWeeklyDigest: { type: Boolean, default: true },
      emailSecurityAlerts: { type: Boolean, default: true },
    },
    slackWebhookUrl: {
      type: String,
      trim: true,
    },
    webhooks: {
      type: [
        {
          url: { type: String, required: true },
          events: { type: [String], default: ['analysis_completed'] },
          label: { type: String, trim: true },
          active: { type: Boolean, default: true },
          lastDelivery: {
            type: Schema.Types.Mixed,
            default: null,
          },
        },
      ],
      default: [],
    },
    webhookSecret: {
      type: String,
    },
  },
  {
    timestamps: true,
  },
);

export const User = mongoose.model<IUser>('User', UserSchema);
