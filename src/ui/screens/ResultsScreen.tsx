import React, { useState } from 'react';
import type { AnalysisResult, IssueCategory } from '@shared/types';
import { SEVERITY_WEIGHT, CATEGORY_LABELS } from '@shared/types';
import { ScoreRing } from '../components/ScoreRing';
import { CategoryBadge } from '../components/CategoryBadge';
import { IssueCard } from '../components/IssueCard';

interface ResultsScreenProps {
  result: AnalysisResult;
  onFocusNode: (nodeId: string) => void;
  onShowOnCanvas: () => void;
  onClearAnnotations: () => void;
  onReanalyze: () => void;
  onExport: () => void;
  onBack: () => void;
}

type FilterCategory = IssueCategory | 'ALL';

export function ResultsScreen({
  result,
  onFocusNode,
  onShowOnCanvas,
  onClearAnnotations,
  onReanalyze,
  onExport,
  onBack,
}: ResultsScreenProps) {
  const canAnnotate = result.tier?.features.canvasAnnotations !== false;
  const canExport = result.tier?.features.exportReport !== false;
  const [activeFilter, setActiveFilter] = useState<FilterCategory>('ALL');
  const [expandedIssueId, setExpandedIssueId] = useState<string | null>(null);

  const filteredIssues =
    activeFilter === 'ALL'
      ? result.issues
      : result.issues.filter((i) => i.category === activeFilter);

  const sortedIssues = [...filteredIssues].sort(
    (a, b) => SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity],
  );

  const categoryCounts = result.issues.reduce<Record<string, number>>((acc, i) => {
    acc[i.category] = (acc[i.category] || 0) + 1;
    return acc;
  }, {});

  const activeCategories = Object.keys(categoryCounts) as IssueCategory[];

  return (
    <div className="screen">
      <div className="screen__header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button className="btn btn--sm btn--secondary" onClick={onBack}>
            Back
          </button>
          <span style={{ fontSize: 'var(--font-size-sm)', fontWeight: 600 }}>Review Results</span>
          <button className="btn btn--sm btn--secondary" onClick={onReanalyze}>
            Re-analyze
          </button>
        </div>
      </div>

      <div className="screen__body">
        {/* Score section */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-lg)',
            marginBottom: 'var(--space-lg)',
            paddingBottom: 'var(--space-lg)',
            borderBottom: '1px solid var(--color-border)',
          }}
        >
          <ScoreRing score={result.overallScore} />
          <div style={{ flex: 1 }}>
            <p
              style={{
                fontSize: 'var(--font-size-sm)',
                color: 'var(--color-text-secondary)',
                lineHeight: 1.5,
              }}
            >
              {result.summary}
            </p>
            <div
              style={{
                fontSize: 'var(--font-size-xs)',
                color: 'var(--color-text-disabled)',
                marginTop: 'var(--space-xs)',
              }}
            >
              {result.issues.length} issue{result.issues.length !== 1 ? 's' : ''} found
              {result.meta && ` · ${(result.meta.latencyMs / 1000).toFixed(1)}s`}
            </div>
          </div>
        </div>

        {/* Category filters */}
        <div
          style={{
            display: 'flex',
            gap: 'var(--space-xs)',
            flexWrap: 'wrap',
            marginBottom: 'var(--space-md)',
          }}
        >
          <button
            className={`btn btn--sm ${activeFilter === 'ALL' ? 'btn--primary' : 'btn--secondary'}`}
            onClick={() => setActiveFilter('ALL')}
          >
            All ({result.issues.length})
          </button>
          {activeCategories.map((cat) => (
            <CategoryBadge
              key={cat}
              category={cat}
              count={categoryCounts[cat]}
              active={activeFilter === cat}
              onClick={() => setActiveFilter(cat)}
            />
          ))}
        </div>

        {/* Issue list */}
        <div role="list">
          {sortedIssues.map((issue, i) => (
            <IssueCard
              key={issue.id}
              issue={issue}
              index={i}
              expanded={expandedIssueId === issue.id}
              onToggle={() => setExpandedIssueId(expandedIssueId === issue.id ? null : issue.id)}
              onFocusNode={onFocusNode}
            />
          ))}

          {/* Empty state: filtered category has no issues */}
          {sortedIssues.length === 0 && activeFilter !== 'ALL' && (
            <div
              style={{
                textAlign: 'center',
                padding: 'var(--space-xl) var(--space-md)',
                color: 'var(--color-text-disabled)',
                fontSize: 'var(--font-size-sm)',
              }}
            >
              <div style={{ fontSize: '28px', marginBottom: 'var(--space-sm)' }}>&#x1F50D;</div>
              No {CATEGORY_LABELS[activeFilter]} issues found
            </div>
          )}

          {/* Empty state: zero issues overall — perfect score */}
          {result.issues.length === 0 && (
            <div style={{ textAlign: 'center', padding: 'var(--space-xl) var(--space-md)' }}>
              <div style={{ fontSize: '48px', marginBottom: 'var(--space-md)' }}>&#x2728;</div>
              <p
                style={{
                  fontSize: 'var(--font-size-md)',
                  fontWeight: 600,
                  color: 'var(--color-text)',
                  marginBottom: 'var(--space-xs)',
                }}
              >
                Looking great!
              </p>
              <p
                style={{
                  fontSize: 'var(--font-size-sm)',
                  color: 'var(--color-text-secondary)',
                  lineHeight: 1.5,
                }}
              >
                No design issues were found. Your design follows best practices for spacing,
                alignment, typography, and accessibility.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Restricted categories notice */}
      {result.tier && result.tier.restrictedCategories.length > 0 && (
        <div
          style={{
            padding: 'var(--space-sm) var(--space-md)',
            background: 'var(--color-warning-bg)',
            borderTop: '1px solid var(--color-border)',
            fontSize: 'var(--font-size-xs)',
            color: 'var(--color-warning)',
          }}
        >
          Upgrade to Pro for{' '}
          {result.tier.restrictedCategories.map((c) => CATEGORY_LABELS[c]).join(', ')} analysis
        </div>
      )}

      <div className="screen__footer">
        {canAnnotate ? (
          <>
            <button className="btn btn--primary btn--full" onClick={onShowOnCanvas}>
              Show on Canvas
            </button>
            <button
              className="btn btn--secondary"
              onClick={onClearAnnotations}
              title="Clear canvas annotations"
            >
              Clear
            </button>
          </>
        ) : (
          <button
            className="btn btn--secondary btn--full"
            disabled
            title="Upgrade to Pro for canvas annotations"
          >
            Show on Canvas (Pro)
          </button>
        )}
        {canExport ? (
          <button className="btn btn--secondary" onClick={onExport} title="Export report">
            Export
          </button>
        ) : (
          <button className="btn btn--secondary" disabled title="Upgrade to Pro for report export">
            Export (Pro)
          </button>
        )}
      </div>
    </div>
  );
}
