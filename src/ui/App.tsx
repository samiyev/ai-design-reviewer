import React, { useState, useCallback } from 'react';
import type {
  FrameSummary,
  IssueCategory,
  AnalysisResult,
  AnalysisPayload,
  SandboxToUIMessage,
} from '@shared/types';
import { FREE_CATEGORIES } from '@shared/types';
import { useSandboxMessage, useSendToSandbox } from './hooks/usePluginMessages';
import { useToast } from './hooks/useToast';
import { useAnalytics } from './hooks/useAnalytics';
import { analyzeDesign, fetchProfile } from './api/client';
import { generateMarkdownReport, copyToClipboard } from './utils/export-report';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer } from './components/Toast';
import { HomeScreen } from './screens/HomeScreen';
import { AnalyzingScreen } from './screens/AnalyzingScreen';
import { ResultsScreen } from './screens/ResultsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { HistoryScreen } from './screens/HistoryScreen';

type Screen = 'onboarding' | 'home' | 'analyzing' | 'results' | 'settings' | 'history';

export function App() {
  const sendToSandbox = useSendToSandbox();
  const { toasts, addToast, dismissToast } = useToast();
  const [userTier, setUserTier] = useState<'free' | 'pro' | 'team'>('free');
  const { track } = useAnalytics(userTier);

  // State
  const [screen, setScreen] = useState<Screen>('onboarding');
  const [frames, setFrames] = useState<FrameSummary[]>([]);
  const [categories, setCategories] = useState<IssueCategory[]>([...FREE_CATEGORIES]);
  const [progressStep, setProgressStep] = useState('');
  const [progressPercent, setProgressPercent] = useState(0);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [apiKey, setApiKey] = useState('');

  // Pending analysis data from sandbox
  const [, setPendingPayload] = useState<AnalysisPayload | null>(null);

  // Handle messages from sandbox
  const handleSandboxMessage = useCallback(
    async (msg: SandboxToUIMessage) => {
      switch (msg.type) {
        case 'SELECTION_CHANGED':
          setFrames(msg.payload.frames);
          break;

        case 'ANALYSIS_PROGRESS':
          setProgressStep(msg.payload.step);
          setProgressPercent(msg.payload.percent);
          break;

        case 'ANALYSIS_DATA': {
          setPendingPayload(msg.payload);
          setProgressStep('AI is reviewing your design...');
          setProgressPercent(70);

          try {
            const aiResult = await analyzeDesign(
              msg.payload.sceneGraph,
              msg.payload.screenshot,
              msg.payload.preCheckIssues,
              categories,
              apiKey,
            );

            // Merge pre-check issues with AI issues
            const allIssues = [...msg.payload.preCheckIssues, ...aiResult.issues];
            setResult({ ...aiResult, issues: allIssues });
            setScreen('results');
            addToast(`Review complete! Score: ${aiResult.overallScore}/100`, 'success');
            track('analysis_completed', {
              score: aiResult.overallScore,
              issueCount: allIssues.length,
            });
          } catch (err) {
            const message = err instanceof Error ? err.message : 'AI analysis failed';
            addToast(message, 'error');

            // Still show pre-check results even if AI fails
            if (msg.payload.preCheckIssues.length > 0) {
              setResult({
                overallScore: 0,
                categoryScores: {},
                issues: msg.payload.preCheckIssues,
                summary: `AI analysis failed: ${message}. Showing ${msg.payload.preCheckIssues.length} pre-check issues only.`,
              });
              setScreen('results');
            } else {
              setScreen('home');
            }
          }
          break;
        }

        case 'ANNOTATIONS_CREATED':
          addToast('Annotations added to canvas', 'success');
          break;

        case 'SETTINGS_LOADED':
          if (typeof msg.payload.apiKey === 'string') {
            setApiKey(msg.payload.apiKey);
            // Fetch user tier from backend
            if (msg.payload.apiKey) {
              fetchProfile(msg.payload.apiKey)
                .then((profile) => setUserTier(profile.tier))
                .catch(() => {
                  /* keep default free tier */
                });
            }
          }
          // Skip onboarding if user already has an API key
          if (msg.payload.apiKey && msg.payload.onboardingCompleted) {
            setScreen('home');
          }
          break;

        case 'ERROR':
          addToast(msg.payload.message, 'error');
          setScreen('home');
          break;
      }
    },
    [categories, apiKey, addToast, track],
  );

  useSandboxMessage(handleSandboxMessage);

  // Load settings on mount
  React.useEffect(() => {
    sendToSandbox({ type: 'LOAD_SETTINGS' });
    track('plugin_opened');
  }, [sendToSandbox, track]);

  // Actions
  const handleAnalyze = () => {
    setScreen('analyzing');
    setProgressStep('Starting analysis...');
    setProgressPercent(5);
    sendToSandbox({ type: 'START_ANALYSIS', payload: { categories } });
    track('analysis_started', { categories, frameCount: frames.length });
  };

  const handleCancel = () => {
    setScreen('home');
  };

  const handleToggleCategory = (cat: IssueCategory) => {
    setCategories((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]));
  };

  const handleFocusNode = (nodeId: string) => {
    sendToSandbox({ type: 'FOCUS_NODE', payload: { nodeId } });
    track('issue_focused', { nodeId });
  };

  const handleShowOnCanvas = () => {
    if (result) {
      sendToSandbox({ type: 'ANNOTATE_ISSUES', payload: { issues: result.issues } });
      track('annotation_created', { issueCount: result.issues.length });
    }
  };

  const handleClearAnnotations = () => {
    sendToSandbox({ type: 'CLEAR_ANNOTATIONS' });
    addToast('Annotations cleared', 'info');
    track('annotation_cleared');
  };

  const handleExportReport = async () => {
    if (!result) return;
    const markdown = generateMarkdownReport(result);
    const ok = await copyToClipboard(markdown);
    if (ok) {
      addToast('Report copied to clipboard', 'success');
      track('report_exported');
    } else {
      addToast('Failed to copy report', 'error');
    }
  };

  const handleSaveApiKey = (key: string) => {
    setApiKey(key);
    sendToSandbox({ type: 'SAVE_SETTING', payload: { key: 'apiKey', value: key } });
    addToast('API key saved', 'success');
    // Refresh tier info
    fetchProfile(key)
      .then((profile) => setUserTier(profile.tier))
      .catch(() => {});
  };

  const handleOnboardingComplete = (key: string) => {
    if (key) handleSaveApiKey(key);
    sendToSandbox({ type: 'SAVE_SETTING', payload: { key: 'onboardingCompleted', value: true } });
    setScreen('home');
    track('onboarding_completed', { hasApiKey: !!key });
  };

  return (
    <ErrorBoundary>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      {screen === 'onboarding' && (
        <OnboardingScreen
          onComplete={handleOnboardingComplete}
          onSkip={() => handleOnboardingComplete('')}
        />
      )}

      {screen === 'home' && (
        <HomeScreen
          frames={frames}
          categories={categories}
          userTier={userTier}
          onToggleCategory={handleToggleCategory}
          onAnalyze={handleAnalyze}
          onOpenSettings={() => setScreen('settings')}
          onOpenHistory={() => setScreen('history')}
        />
      )}

      {screen === 'analyzing' && (
        <AnalyzingScreen step={progressStep} percent={progressPercent} onCancel={handleCancel} />
      )}

      {screen === 'results' && result && (
        <ResultsScreen
          result={result}
          onFocusNode={handleFocusNode}
          onShowOnCanvas={handleShowOnCanvas}
          onClearAnnotations={handleClearAnnotations}
          onReanalyze={handleAnalyze}
          onExport={handleExportReport}
          onBack={() => setScreen('home')}
        />
      )}

      {screen === 'settings' && (
        <SettingsScreen
          apiKey={apiKey}
          onSaveApiKey={handleSaveApiKey}
          onBack={() => setScreen('home')}
        />
      )}

      {screen === 'history' && <HistoryScreen apiKey={apiKey} onBack={() => setScreen('home')} />}
    </ErrorBoundary>
  );
}
