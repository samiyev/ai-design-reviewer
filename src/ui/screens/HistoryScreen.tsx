import React, { useEffect, useState } from 'react';
import type { ReviewSummary, ReviewListResponse } from '../api/client';
import { fetchReviews, deleteReview } from '../api/client';

interface HistoryScreenProps {
  apiKey: string;
  onBack: () => void;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  const month = d.toLocaleString('en', { month: 'short' });
  const day = d.getDate();
  const time = d.toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' });
  return `${month} ${day}, ${time}`;
}

function scoreColor(score: number): string {
  if (score >= 80) return 'var(--color-success)';
  if (score >= 60) return 'var(--color-warning)';
  return 'var(--color-error)';
}

export function HistoryScreen({ apiKey, onBack }: HistoryScreenProps) {
  const [data, setData] = useState<ReviewListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!apiKey) {
      setError('API key required');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    fetchReviews(apiKey, page, 10)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [apiKey, page]);

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this review?')) return;
    setDeletingId(id);
    try {
      await deleteReview(apiKey, id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              reviews: prev.reviews.filter((r) => r.id !== id),
              total: prev.total - 1,
            }
          : prev,
      );
    } catch {
      // silently fail
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="screen">
      <div className="screen__header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button className="btn btn--sm btn--secondary" onClick={onBack}>
            Back
          </button>
          <h1 style={{ fontSize: 'var(--font-size-lg)', fontWeight: 700 }}>Review History</h1>
          <div style={{ width: 60 }} />
        </div>
      </div>

      <div className="screen__body">
        {loading && (
          <div
            style={{
              textAlign: 'center',
              padding: 'var(--space-xl)',
              color: 'var(--color-text-secondary)',
            }}
          >
            Loading reviews...
          </div>
        )}

        {error && (
          <div
            style={{ textAlign: 'center', padding: 'var(--space-xl)', color: 'var(--color-error)' }}
          >
            {error}
          </div>
        )}

        {!loading && !error && data && data.reviews.length === 0 && (
          <div
            style={{
              textAlign: 'center',
              padding: 'var(--space-xl)',
              color: 'var(--color-text-secondary)',
            }}
          >
            <div style={{ fontSize: 'var(--font-size-xl)', marginBottom: 'var(--space-sm)' }}>
              No reviews yet
            </div>
            <div style={{ fontSize: 'var(--font-size-sm)' }}>
              Analyze your first design to see it here.
            </div>
          </div>
        )}

        {!loading && data && data.reviews.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)' }}>
            {data.reviews.map((review) => (
              <ReviewCard
                key={review.id}
                review={review}
                deleting={deletingId === review.id}
                onDelete={() => handleDelete(review.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Pagination */}
      {data && data.totalPages > 1 && (
        <div
          className="screen__footer"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <button
            className="btn btn--sm btn--secondary"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
          >
            Previous
          </button>
          <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
            Page {page} of {data.totalPages}
          </span>
          <button
            className="btn btn--sm btn--secondary"
            onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
            disabled={page >= data.totalPages}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Review card
// ---------------------------------------------------------------------------

function ReviewCard({
  review,
  deleting,
  onDelete,
}: {
  review: ReviewSummary;
  deleting: boolean;
  onDelete: () => void;
}) {
  return (
    <div
      style={{
        padding: 'var(--space-sm) var(--space-md)',
        background: 'var(--color-bg-secondary)',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--color-border)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontWeight: 600,
              fontSize: 'var(--font-size-sm)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {review.frameName}
          </div>
          <div
            style={{
              fontSize: 'var(--font-size-xs)',
              color: 'var(--color-text-secondary)',
              marginTop: '2px',
            }}
          >
            {formatDate(review.createdAt)} &middot; {review.issuesCount} issues &middot;{' '}
            {review.categories.length} categories
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-sm)',
            marginLeft: 'var(--space-sm)',
          }}
        >
          <div
            style={{
              fontWeight: 700,
              fontSize: 'var(--font-size-lg)',
              color: scoreColor(review.overallScore),
            }}
          >
            {review.overallScore}
          </div>
          <button
            className="btn btn--sm btn--secondary"
            onClick={onDelete}
            disabled={deleting}
            title="Delete review"
            style={{ padding: '2px 6px', fontSize: '11px', color: 'var(--color-error)' }}
          >
            {deleting ? '...' : 'Del'}
          </button>
        </div>
      </div>

      {/* Category score pills */}
      {review.categoryScores && Object.keys(review.categoryScores).length > 0 && (
        <div
          style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: 'var(--space-xs)' }}
        >
          {Object.entries(review.categoryScores).map(([cat, score]) => (
            <span
              key={cat}
              style={{
                fontSize: '10px',
                padding: '1px 6px',
                borderRadius: 'var(--radius-full)',
                background: 'var(--color-bg-tertiary)',
                color: scoreColor(score as number),
                fontWeight: 600,
              }}
            >
              {cat.slice(0, 3)} {score as number}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
