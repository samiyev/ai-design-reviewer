import React, { useState, useEffect } from 'react';
import { fetchProfile } from '../api/client';
import type { UserProfile } from '../api/client';

interface SettingsScreenProps {
  apiKey: string;
  onSaveApiKey: (key: string) => void;
  onBack: () => void;
}

const TIER_LABELS: Record<string, string> = {
  free: 'Free',
  pro: 'Pro',
  team: 'Team',
};

const TIER_LIMITS: Record<string, number> = {
  free: 10,
  pro: 200,
  team: 9999,
};

export function SettingsScreen({ apiKey, onSaveApiKey, onBack }: SettingsScreenProps) {
  const [key, setKey] = useState(apiKey);
  const [saved, setSaved] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setKey(apiKey);
  }, [apiKey]);

  // Fetch profile when screen opens (if we have an API key)
  useEffect(() => {
    if (!apiKey) return;
    setLoading(true);
    fetchProfile(apiKey)
      .then(setProfile)
      .catch(() => setProfile(null))
      .finally(() => setLoading(false));
  }, [apiKey]);

  const handleSave = () => {
    onSaveApiKey(key.trim());
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const tier = profile?.tier ?? 'free';
  const usage = profile?.usage;
  const limit = TIER_LIMITS[tier] ?? 10;
  const used = usage?.reviewCount ?? 0;

  const isTrialing = tier === 'pro' && profile?.trialEndsAt && !profile?.hasSubscription;
  const trialDaysLeft = isTrialing
    ? Math.max(
        0,
        Math.ceil((new Date(profile!.trialEndsAt!).getTime() - Date.now()) / (1000 * 60 * 60 * 24)),
      )
    : 0;

  return (
    <div className="screen">
      <div className="screen__header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button className="btn btn--sm btn--secondary" onClick={onBack}>
            Back
          </button>
          <span style={{ fontSize: 'var(--font-size-sm)', fontWeight: 600 }}>Settings</span>
          <div style={{ width: 48 }} />
        </div>
      </div>

      <div className="screen__body">
        {/* API Key */}
        <div style={{ marginBottom: 'var(--space-xl)' }}>
          <label
            style={{
              display: 'block',
              fontSize: 'var(--font-size-xs)',
              color: 'var(--color-text-secondary)',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.5px',
              marginBottom: 'var(--space-xs)',
            }}
          >
            API Key
          </label>
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="sk-..."
            className="input"
            style={{ fontFamily: 'monospace' }}
          />
          <p
            style={{
              fontSize: 'var(--font-size-xs)',
              color: 'var(--color-text-secondary)',
              marginTop: 'var(--space-xs)',
            }}
          >
            Stored locally in Figma. Never sent to third parties.
          </p>
          <button
            className="btn btn--primary btn--full"
            onClick={handleSave}
            style={{ marginTop: 'var(--space-sm)' }}
          >
            {saved ? 'Saved!' : 'Save API Key'}
          </button>
        </div>

        {/* Plan & Usage */}
        <div
          style={{
            marginBottom: 'var(--space-xl)',
            padding: 'var(--space-md)',
            background: 'var(--color-bg-secondary)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 'var(--space-sm)',
            }}
          >
            <span style={{ fontSize: 'var(--font-size-sm)', fontWeight: 600 }}>Plan</span>
            <span
              style={{
                display: 'inline-block',
                padding: '2px 8px',
                borderRadius: 'var(--radius-full)',
                fontSize: 'var(--font-size-xs)',
                fontWeight: 600,
                background: tier === 'free' ? 'var(--color-bg-hover)' : 'var(--color-brand)',
                color: tier === 'free' ? 'var(--color-text-secondary)' : '#ffffff',
              }}
            >
              {TIER_LABELS[tier] ?? tier}
            </span>
          </div>

          {isTrialing && (
            <div
              style={{
                fontSize: 'var(--font-size-xs)',
                color: trialDaysLeft <= 2 ? 'var(--color-warning)' : 'var(--color-text-secondary)',
                marginBottom: 'var(--space-sm)',
                padding: 'var(--space-xs) var(--space-sm)',
                background: 'var(--color-warning-bg)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              Trial: {trialDaysLeft} day{trialDaysLeft !== 1 ? 's' : ''} remaining
            </div>
          )}

          {/* Usage bar */}
          {loading ? (
            <div
              style={{
                height: 40,
                background: 'var(--color-bg)',
                borderRadius: 'var(--radius-sm)',
                animation: 'skeleton-pulse 1.5s infinite',
              }}
            />
          ) : (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 'var(--font-size-xs)',
                  color: 'var(--color-text-secondary)',
                  marginBottom: '4px',
                }}
              >
                <span>Reviews this month</span>
                <span>
                  {used} / {tier === 'team' ? 'unlimited' : limit}
                </span>
              </div>
              <div
                style={{
                  height: 6,
                  background: 'var(--color-bg)',
                  borderRadius: 'var(--radius-full)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${Math.min(100, (used / limit) * 100)}%`,
                    background: used >= limit ? 'var(--color-critical)' : 'var(--color-brand)',
                    borderRadius: 'var(--radius-full)',
                    transition: 'width 0.3s',
                  }}
                />
              </div>
            </>
          )}

          {tier === 'free' && (
            <div
              style={{
                marginTop: 'var(--space-sm)',
                fontSize: 'var(--font-size-xs)',
                color: 'var(--color-text-secondary)',
              }}
            >
              Upgrade to Pro for all 8 categories, canvas annotations, Gemini Pro, and 200
              reviews/month.
            </div>
          )}
        </div>

        {/* Features by tier */}
        <div style={{ marginBottom: 'var(--space-xl)' }}>
          <div
            style={{
              fontSize: 'var(--font-size-xs)',
              fontWeight: 600,
              color: 'var(--color-text-secondary)',
              textTransform: 'uppercase',
              letterSpacing: '0.5px',
              marginBottom: 'var(--space-sm)',
            }}
          >
            Your Features
          </div>
          {[
            { label: 'Spacing, Alignment, Typography', available: true },
            { label: 'Color, Hierarchy, Layout, Components, UX', available: tier !== 'free' },
            { label: 'Canvas annotations', available: tier !== 'free' },
            { label: 'Gemini Pro AI model', available: tier !== 'free' },
            { label: 'Export report', available: tier !== 'free' },
          ].map((f) => (
            <div
              key={f.label}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-sm)',
                padding: '4px 0',
                fontSize: 'var(--font-size-sm)',
                color: f.available ? 'var(--color-text)' : 'var(--color-text-disabled)',
              }}
            >
              <span style={{ fontSize: '12px' }}>{f.available ? '\u2713' : '\u2717'}</span>
              <span>{f.label}</span>
            </div>
          ))}
        </div>

        {/* About */}
        <div
          style={{
            fontSize: 'var(--font-size-xs)',
            color: 'var(--color-text-disabled)',
            borderTop: '1px solid var(--color-border)',
            paddingTop: 'var(--space-md)',
          }}
        >
          <div>AI Design Reviewer v0.1.0</div>
          <div style={{ marginTop: '2px' }}>Powered by Google Gemini</div>
        </div>
      </div>
    </div>
  );
}
