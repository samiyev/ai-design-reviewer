import mongoose, { Schema, Document } from 'mongoose';

export type AuditAction =
  | 'user_deactivated'
  | 'user_reactivated'
  | 'user_tier_changed'
  | 'review_deleted'
  | 'review_bulk_deleted'
  | 'review_bulk_archived'
  | 'review_bulk_tags'
  | 'account_deleted'
  | 'api_key_rotated'
  | 'admin_user_updated'
  | 'data_exported';

export interface IAuditLog extends Document {
  action: AuditAction;
  actorId: mongoose.Types.ObjectId;
  targetType: 'user' | 'review' | 'system';
  targetId?: string;
  metadata: Record<string, unknown>;
  ip?: string;
  createdAt: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    action: {
      type: String,
      required: true,
      index: true,
    },
    actorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    targetType: {
      type: String,
      enum: ['user', 'review', 'system'],
      required: true,
    },
    targetId: {
      type: String,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
    ip: {
      type: String,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

// Query audit trail by time range
AuditLogSchema.index({ createdAt: -1 });
// Combined: actor + time
AuditLogSchema.index({ actorId: 1, createdAt: -1 });
// Action-filtered queries sorted by time
AuditLogSchema.index({ action: 1, createdAt: -1 });
// Target-type filtered queries sorted by time
AuditLogSchema.index({ targetType: 1, createdAt: -1 });

// TTL: auto-delete audit logs after 90 days (configurable via AUDIT_LOG_TTL_DAYS)
const auditTtlDays = parseInt(process.env.AUDIT_LOG_TTL_DAYS ?? '90', 10) || 90;
AuditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: auditTtlDays * 24 * 60 * 60 });

export const AuditLog = mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);
