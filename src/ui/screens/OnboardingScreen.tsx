import React, { useState } from 'react';

interface OnboardingScreenProps {
  onComplete: (apiKey: string) => void;
  onSkip: () => void;
}

const STEPS = [
  {
    title: 'AI Design Reviewer',
    subtitle: 'Get expert-level design feedback in seconds',
    content:
      'Analyze your Figma frames for spacing consistency, alignment issues, typography hierarchy, color accessibility, and more — powered by AI.',
  },
  {
    title: 'How it works',
    subtitle: '3 simple steps',
    content:
      '1. Select a frame on the canvas\n2. Choose review categories\n3. Click "Analyze" and get instant feedback with scores, issues, and suggestions',
  },
  {
    title: 'Get started',
    subtitle: 'Enter your API key to begin',
    content:
      'Your API key is stored locally on your device and is never shared with anyone except the review server.',
  },
];

export function OnboardingScreen({ onComplete, onSkip }: OnboardingScreenProps) {
  const [step, setStep] = useState(0);
  const [apiKey, setApiKey] = useState('');

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  const handleNext = () => {
    if (isLast) {
      onComplete(apiKey.trim());
    } else {
      setStep(step + 1);
    }
  };

  return (
    <div className="screen">
      <div
        className="screen__body"
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 'var(--space-lg)',
        }}
      >
        {/* Step indicator */}
        <div style={{ display: 'flex', justifyContent: 'center', gap: '6px' }}>
          {STEPS.map((_, i) => (
            <div
              key={i}
              style={{
                width: i === step ? 24 : 8,
                height: 8,
                borderRadius: 4,
                background: i === step ? 'var(--color-brand)' : 'var(--color-border)',
                transition: 'all 0.2s',
              }}
            />
          ))}
        </div>

        {/* Content */}
        <div style={{ textAlign: 'center' }}>
          <h1
            style={{
              fontSize: 'var(--font-size-xl)',
              fontWeight: 700,
              marginBottom: 'var(--space-xs)',
            }}
          >
            {current.title}
          </h1>
          <p
            style={{
              fontSize: 'var(--font-size-sm)',
              color: 'var(--color-brand)',
              fontWeight: 500,
              marginBottom: 'var(--space-md)',
            }}
          >
            {current.subtitle}
          </p>
          <p
            style={{
              fontSize: 'var(--font-size-sm)',
              color: 'var(--color-text-secondary)',
              lineHeight: 1.6,
              whiteSpace: 'pre-line',
            }}
          >
            {current.content}
          </p>
        </div>

        {/* API key input on last step */}
        {isLast && (
          <div style={{ marginTop: 'var(--space-sm)' }}>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Enter your API key"
              style={{
                width: '100%',
                padding: 'var(--space-sm) var(--space-md)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                fontSize: 'var(--font-size-sm)',
                fontFamily: 'monospace',
                background: 'var(--color-bg)',
                color: 'var(--color-text)',
                outline: 'none',
              }}
            />
          </div>
        )}
      </div>

      <div className="screen__footer" style={{ flexDirection: 'column', gap: 'var(--space-sm)' }}>
        <button
          className="btn btn--primary btn--full"
          onClick={handleNext}
          disabled={isLast && !apiKey.trim()}
        >
          {isLast ? 'Start Reviewing' : 'Next'}
        </button>
        <button
          className="btn btn--sm"
          onClick={onSkip}
          style={{
            alignSelf: 'center',
            color: 'var(--color-text-secondary)',
            fontSize: 'var(--font-size-xs)',
          }}
        >
          {isLast ? 'Skip for now' : 'Skip onboarding'}
        </button>
      </div>
    </div>
  );
}
