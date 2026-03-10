import React from 'react';
import type { FrameSummary, IssueCategory } from '@shared/types';
import { CATEGORY_LABELS, FREE_CATEGORIES } from '@shared/types';

interface HomeScreenProps {
  frames: FrameSummary[];
  categories: IssueCategory[];
  userTier: 'free' | 'pro' | 'team';
  onToggleCategory: (cat: IssueCategory) => void;
  onAnalyze: () => void;
  onOpenSettings: () => void;
  onOpenHistory: () => void;
}

const ALL_CATEGORIES = Object.keys(CATEGORY_LABELS) as IssueCategory[];

export function HomeScreen({
  frames,
  categories,
  userTier,
  onToggleCategory,
  onAnalyze,
  onOpenSettings,
  onOpenHistory,
}: HomeScreenProps) {
  const isPro = userTier === 'pro' || userTier === 'team';
  const hasSelection = frames.length > 0;
  const frame = frames[0];

  return (
    <div className="screen">
      <div className="screen__header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h1 style={{ fontSize: 'var(--font-size-lg)', fontWeight: 700 }}>AI Design Reviewer</h1>
          <div style={{ display: 'flex', gap: 'var(--space-xs)' }}>
            <button
              className="btn btn--sm btn--secondary"
              onClick={onOpenHistory}
              title="Review History"
            >
              History
            </button>
            <button
              className="btn btn--sm btn--secondary"
              onClick={onOpenSettings}
              title="Settings"
            >
              Settings
            </button>
          </div>
        </div>
      </div>

      <div className="screen__body">
        {/* Selection info */}
        <div style={{ marginBottom: 'var(--space-lg)' }}>
          <label
            style={{
              fontSize: 'var(--font-size-xs)',
              color: 'var(--color-text-secondary)',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.5px',
            }}
          >
            Selected Frame
          </label>
          {hasSelection ? (
            <div
              style={{
                marginTop: 'var(--space-xs)',
                padding: 'var(--space-sm) var(--space-md)',
                background: 'var(--color-bg-secondary)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 'var(--font-size-sm)' }}>{frame.name}</div>
              <div
                style={{
                  fontSize: 'var(--font-size-xs)',
                  color: 'var(--color-text-secondary)',
                  marginTop: '2px',
                }}
              >
                {frame.width} x {frame.height}px &middot; {frame.childCount} layers
              </div>
            </div>
          ) : (
            <div
              style={{
                marginTop: 'var(--space-xs)',
                padding: 'var(--space-lg)',
                textAlign: 'center',
                color: 'var(--color-text-disabled)',
                fontSize: 'var(--font-size-sm)',
                background: 'var(--color-bg-secondary)',
                borderRadius: 'var(--radius-md)',
                border: '1px dashed var(--color-border)',
              }}
            >
              Select a frame on the canvas to analyze
            </div>
          )}
        </div>

        {/* Category selection */}
        <div>
          <label
            style={{
              fontSize: 'var(--font-size-xs)',
              color: 'var(--color-text-secondary)',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.5px',
            }}
          >
            Review Categories
          </label>
          <div
            style={{
              marginTop: 'var(--space-sm)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-xs)',
            }}
          >
            {ALL_CATEGORIES.map((cat) => {
              const isFree = FREE_CATEGORIES.includes(cat);
              const isActive = categories.includes(cat);
              const isLocked = !isFree && !isPro;
              return (
                <label
                  key={cat}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-sm)',
                    padding: 'var(--space-xs) var(--space-sm)',
                    borderRadius: 'var(--radius-sm)',
                    cursor: isLocked ? 'default' : 'pointer',
                    background: isActive && !isLocked ? 'var(--color-bg-selected)' : 'transparent',
                    fontSize: 'var(--font-size-sm)',
                    opacity: isLocked ? 0.5 : 1,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={isActive && !isLocked}
                    disabled={isLocked}
                    onChange={() => !isLocked && onToggleCategory(cat)}
                    style={{ accentColor: 'var(--color-brand)' }}
                  />
                  <span style={{ flex: 1 }}>{CATEGORY_LABELS[cat]}</span>
                  {!isFree && (
                    <span
                      style={{
                        fontSize: '9px',
                        padding: '1px 5px',
                        borderRadius: 'var(--radius-full)',
                        background: isPro ? 'var(--color-brand)' : 'var(--color-warning-bg)',
                        color: isPro ? '#ffffff' : 'var(--color-warning)',
                        fontWeight: 600,
                      }}
                    >
                      PRO
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </div>
      </div>

      <div className="screen__footer">
        <button
          className="btn btn--primary btn--full"
          onClick={onAnalyze}
          disabled={!hasSelection || categories.length === 0}
        >
          Analyze Design
        </button>
      </div>
    </div>
  );
}
