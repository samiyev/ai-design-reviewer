import { AuditLog } from '../db/models/AuditLog';
import type { AuditAction } from '../db/models/AuditLog';
import { isDBConnected } from '../db/connection';

/**
 * Log an audit event. Fire-and-forget — never blocks the caller.
 */
export function logAudit(params: {
  action: AuditAction;
  actorId: string;
  targetType: 'user' | 'review' | 'system';
  targetId?: string;
  metadata?: Record<string, unknown>;
  ip?: string;
}): void {
  if (!isDBConnected()) return;

  AuditLog.create({
    action: params.action,
    actorId: params.actorId,
    targetType: params.targetType,
    targetId: params.targetId,
    metadata: params.metadata ?? {},
    ip: params.ip,
  }).catch((err) => {
    console.error('[audit] Failed to write audit log:', err.message);
  });
}
