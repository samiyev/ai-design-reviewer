import React from 'react';
import type { IssueSeverity } from '@shared/types';

const SEVERITY_CONFIG: Record<IssueSeverity, { color: string; icon: string; label: string }> = {
  CRITICAL: { color: 'var(--color-critical)', icon: '●', label: 'Critical' },
  WARNING: { color: 'var(--color-warning)', icon: '▲', label: 'Warning' },
  INFO: { color: 'var(--color-info)', icon: '◆', label: 'Info' },
};

interface SeverityIndicatorProps {
  severity: IssueSeverity;
  showLabel?: boolean;
}

export function SeverityIndicator({ severity, showLabel = false }: SeverityIndicatorProps) {
  const config = SEVERITY_CONFIG[severity];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        color: config.color,
        fontSize: 'var(--font-size-sm)',
        fontWeight: 600,
      }}
    >
      <span style={{ fontSize: '8px' }}>{config.icon}</span>
      {showLabel && <span>{config.label}</span>}
    </span>
  );
}
