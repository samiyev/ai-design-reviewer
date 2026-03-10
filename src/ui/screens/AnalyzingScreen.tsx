import React from 'react';

interface AnalyzingScreenProps {
  step: string;
  percent: number;
  onCancel: () => void;
}

/** Pulsing skeleton bar */
function SkeletonBar({ width, height = 12 }: { width: string | number; height?: number }) {
  return (
    <div
      style={{
        width,
        height,
        borderRadius: height / 2,
        background: 'var(--color-border)',
        animation: 'skeleton-pulse 1.5s ease-in-out infinite',
      }}
    />
  );
}

/** Skeleton circle (e.g. score ring placeholder) */
function SkeletonCircle({ size }: { size: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        border: '6px solid var(--color-border)',
        animation: 'skeleton-pulse 1.5s ease-in-out infinite',
      }}
    />
  );
}

/** Skeleton issue card */
function SkeletonCard() {
  return (
    <div
      style={{
        padding: '12px',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--color-border)',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <SkeletonBar width={8} height={8} />
        <SkeletonBar width="60%" height={14} />
      </div>
      <SkeletonBar width="90%" />
      <SkeletonBar width="70%" />
    </div>
  );
}

export function AnalyzingScreen({ step, percent, onCancel }: AnalyzingScreenProps) {
  const showSkeleton = percent >= 40;

  return (
    <div className="screen">
      <div
        className="screen__body"
        style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}
      >
        {/* Progress section */}
        <div style={{ textAlign: 'center', paddingTop: 'var(--space-lg)' }}>
          {!showSkeleton && (
            <div
              style={{
                width: 40,
                height: 40,
                margin: '0 auto var(--space-md)',
                border: '3px solid var(--color-border)',
                borderTopColor: 'var(--color-brand)',
                borderRadius: '50%',
                animation: 'spin 0.8s linear infinite',
              }}
            />
          )}
          <div
            style={{
              fontSize: 'var(--font-size-md)',
              fontWeight: 600,
              marginBottom: 'var(--space-xs)',
            }}
          >
            {showSkeleton ? 'Almost there...' : 'Analyzing...'}
          </div>
          <div
            style={{
              fontSize: 'var(--font-size-sm)',
              color: 'var(--color-text-secondary)',
              marginBottom: 'var(--space-md)',
            }}
          >
            {step}
          </div>

          {/* Progress bar */}
          <div style={{ maxWidth: 240, margin: '0 auto' }}>
            <div
              style={{
                height: 4,
                background: 'var(--color-border)',
                borderRadius: 2,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  height: '100%',
                  background: 'var(--color-brand)',
                  borderRadius: 2,
                  width: `${percent}%`,
                  transition: 'width 0.3s ease',
                }}
              />
            </div>
            <div
              style={{
                fontSize: 'var(--font-size-xs)',
                color: 'var(--color-text-secondary)',
                marginTop: 4,
                textAlign: 'right',
              }}
            >
              {percent}%
            </div>
          </div>
        </div>

        {/* Skeleton preview — appears when AI is working (>40%) */}
        {showSkeleton && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-md)',
              opacity: 0.6,
            }}
          >
            {/* Score ring skeleton */}
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <SkeletonCircle size={80} />
            </div>

            {/* Category badges skeleton */}
            <div
              style={{ display: 'flex', gap: '6px', justifyContent: 'center', flexWrap: 'wrap' }}
            >
              <SkeletonBar width={64} height={24} />
              <SkeletonBar width={72} height={24} />
              <SkeletonBar width={56} height={24} />
            </div>

            {/* Issue cards skeleton */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </div>
          </div>
        )}
      </div>

      <div className="screen__footer" style={{ justifyContent: 'center' }}>
        <button className="btn btn--sm btn--secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>

      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        @keyframes skeleton-pulse {
          0%, 100% { opacity: 0.4; }
          50% { opacity: 1; }
        }
      `}</style>
    </div>
  );
}
