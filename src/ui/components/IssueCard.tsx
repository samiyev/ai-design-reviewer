import React from 'react';
import type { Issue } from '@shared/types';
import { SeverityIndicator } from './SeverityIndicator';
import { CategoryBadge } from './CategoryBadge';

interface IssueCardProps {
  issue: Issue;
  index: number;
  expanded: boolean;
  onToggle: () => void;
  onFocusNode: (nodeId: string) => void;
}

export function IssueCard({ issue, index, expanded, onToggle, onFocusNode }: IssueCardProps) {
  const severityBg = {
    CRITICAL: 'var(--color-critical-bg)',
    WARNING: 'var(--color-warning-bg)',
    INFO: 'var(--color-info-bg)',
  }[issue.severity];

  return (
    <div
      role="listitem"
      style={{
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--color-border)',
        overflow: 'hidden',
        marginBottom: 'var(--space-sm)',
        transition: 'box-shadow 0.15s',
      }}
    >
      {/* Header */}
      <button
        onClick={onToggle}
        aria-expanded={expanded}
        aria-label={`Issue #${index + 1}: ${issue.title} (${issue.severity.toLowerCase()})`}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-sm)',
          padding: 'var(--space-sm) var(--space-md)',
          background: expanded ? severityBg : 'var(--color-bg)',
          textAlign: 'left',
        }}
      >
        <span
          style={{
            fontSize: 'var(--font-size-xs)',
            color: 'var(--color-text-secondary)',
            fontWeight: 600,
            minWidth: '20px',
          }}
        >
          #{index + 1}
        </span>
        <SeverityIndicator severity={issue.severity} />
        <span
          style={{
            flex: 1,
            fontSize: 'var(--font-size-sm)',
            fontWeight: 500,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {issue.title}
        </span>
        <span
          style={{
            fontSize: '10px',
            color: 'var(--color-text-secondary)',
            transform: expanded ? 'rotate(180deg)' : 'none',
            transition: 'transform 0.15s',
          }}
        >
          ▼
        </span>
      </button>

      {/* Expanded body */}
      {expanded && (
        <div
          style={{
            padding: 'var(--space-md)',
            borderTop: '1px solid var(--color-border)',
            background: severityBg,
          }}
        >
          <p
            style={{
              fontSize: 'var(--font-size-sm)',
              color: 'var(--color-text)',
              marginBottom: 'var(--space-sm)',
              lineHeight: 1.5,
            }}
          >
            {issue.description}
          </p>

          {issue.suggestion && (
            <div
              style={{
                fontSize: 'var(--font-size-sm)',
                color: 'var(--color-text)',
                marginBottom: 'var(--space-sm)',
                padding: 'var(--space-sm)',
                background: 'var(--color-bg)',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--color-border)',
              }}
            >
              <strong
                style={{
                  fontSize: 'var(--font-size-xs)',
                  color: 'var(--color-text-secondary)',
                  display: 'block',
                  marginBottom: '2px',
                }}
              >
                Suggestion
              </strong>
              {issue.suggestion}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              gap: 'var(--space-xs)',
              marginTop: 'var(--space-sm)',
              flexWrap: 'wrap',
            }}
          >
            <CategoryBadge category={issue.category} />
            {issue.affectedNodeIds.map((nodeId) => (
              <button
                key={nodeId}
                className="btn btn--sm btn--secondary"
                onClick={(e) => {
                  e.stopPropagation();
                  onFocusNode(nodeId);
                }}
              >
                Focus in Canvas
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
