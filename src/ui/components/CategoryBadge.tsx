import React from 'react';
import type { IssueCategory } from '@shared/types';
import { CATEGORY_LABELS } from '@shared/types';

interface CategoryBadgeProps {
  category: IssueCategory;
  score?: number;
  count?: number;
  active?: boolean;
  onClick?: () => void;
}

export function CategoryBadge({ category, score, count, active, onClick }: CategoryBadgeProps) {
  return (
    <button
      onClick={onClick}
      role={onClick ? 'switch' : undefined}
      aria-pressed={onClick ? !!active : undefined}
      aria-label={`${CATEGORY_LABELS[category]}${count !== undefined ? ` (${count} issues)` : ''}${score !== undefined ? ` — score ${score}` : ''}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: '3px 8px',
        borderRadius: 'var(--radius-full)',
        fontSize: 'var(--font-size-xs)',
        fontWeight: 500,
        background: active ? 'var(--color-brand)' : 'var(--color-bg-secondary)',
        color: active ? '#ffffff' : 'var(--color-text-secondary)',
        border: active ? 'none' : '1px solid var(--color-border)',
        cursor: onClick ? 'pointer' : 'default',
        whiteSpace: 'nowrap',
        transition: 'all 0.15s',
      }}
    >
      <span>{CATEGORY_LABELS[category]}</span>
      {count !== undefined && (
        <span
          style={{
            background: active ? 'rgba(255,255,255,0.3)' : 'var(--color-bg)',
            borderRadius: 'var(--radius-full)',
            padding: '0 5px',
            fontSize: '9px',
            lineHeight: '16px',
          }}
        >
          {count}
        </span>
      )}
    </button>
  );
}
