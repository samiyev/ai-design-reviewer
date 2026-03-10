import type {
  UIToSandboxMessage,
  SandboxToUIMessage,
  FrameSummary,
  IssueCategory,
  Issue,
} from '@shared/types';
import { extractSceneGraph } from './analyzer/scene-graph-extractor';
import { runAllAnalyzers } from './analyzer';
import { exportScreenshot } from './exporter/screenshot';
import { createAnnotations, clearAnnotations } from './annotator';

// --- UI Setup ---

figma.showUI(__html__, {
  width: 360,
  height: 520,
  title: 'AI Design Reviewer',
  themeColors: true,
});

figma.skipInvisibleInstanceChildren = true;

// --- Helpers ---

function sendToUI(msg: SandboxToUIMessage) {
  figma.ui.postMessage(msg);
}

function getSelectedFrames(): FrameNode[] {
  return figma.currentPage.selection.filter(
    (n): n is FrameNode => n.type === 'FRAME' || n.type === 'COMPONENT' || n.type === 'INSTANCE',
  );
}

function frameSummary(frame: FrameNode): FrameSummary {
  return {
    id: frame.id,
    name: frame.name,
    width: Math.round(frame.width),
    height: Math.round(frame.height),
    childCount: frame.children.length,
  };
}

function notifySelectionChange() {
  const frames = getSelectedFrames();
  sendToUI({
    type: 'SELECTION_CHANGED',
    payload: { frames: frames.map(frameSummary) },
  });
}

// --- Analysis Flow ---

async function runAnalysis(categories: IssueCategory[]) {
  const frames = getSelectedFrames();
  if (frames.length === 0) {
    sendToUI({
      type: 'ERROR',
      payload: { message: 'Please select a frame to analyze.', code: 'NO_SELECTION' },
    });
    return;
  }

  const frame = frames[0];

  try {
    // Step 1: Extract scene graph
    sendToUI({
      type: 'ANALYSIS_PROGRESS',
      payload: { step: 'Extracting design data...', percent: 10 },
    });
    const sceneGraph = extractSceneGraph(frame);

    // Step 2: Run deterministic pre-checks
    sendToUI({
      type: 'ANALYSIS_PROGRESS',
      payload: { step: 'Running pre-checks...', percent: 30 },
    });
    const preCheckIssues = runAllAnalyzers(sceneGraph, categories);

    // Step 3: Export screenshot
    sendToUI({
      type: 'ANALYSIS_PROGRESS',
      payload: { step: 'Capturing screenshot...', percent: 50 },
    });
    const screenshot = await exportScreenshot(frame);

    // Step 4: Send everything to UI for AI analysis
    sendToUI({
      type: 'ANALYSIS_PROGRESS',
      payload: { step: 'Sending to AI...', percent: 60 },
    });
    sendToUI({
      type: 'ANALYSIS_DATA',
      payload: {
        sceneGraph,
        preCheckIssues,
        screenshot,
        frameMeta: frameSummary(frame),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error during analysis';
    sendToUI({
      type: 'ERROR',
      payload: { message, code: 'ANALYSIS_FAILED' },
    });
  }
}

// --- Annotation Flow ---

async function handleAnnotateIssues(issues: Issue[]) {
  const frames = getSelectedFrames();
  if (frames.length === 0) return;

  const count = await createAnnotations(frames[0], issues);
  sendToUI({ type: 'ANNOTATIONS_CREATED', payload: { count } });
  figma.notify(`Created ${count} annotations on canvas`);
}

function handleClearAnnotations() {
  const frames = getSelectedFrames();
  if (frames.length === 0) return;
  clearAnnotations(frames[0]);
  figma.notify('Annotations cleared');
}

function handleFocusNode(nodeId: string) {
  const node = figma.getNodeById(nodeId) as SceneNode | null;
  if (node) {
    figma.viewport.scrollAndZoomIntoView([node]);
    figma.currentPage.selection = [node];
  }
}

// --- Settings ---

async function handleSaveSetting(key: string, value: unknown) {
  await figma.clientStorage.setAsync(key, value);
}

async function handleLoadSettings() {
  const keys = await figma.clientStorage.keysAsync();
  const settings: Record<string, unknown> = {};
  for (const key of keys) {
    settings[key] = await figma.clientStorage.getAsync(key);
  }
  sendToUI({ type: 'SETTINGS_LOADED', payload: settings });
}

// --- Message Router ---

figma.ui.onmessage = async (msg: UIToSandboxMessage) => {
  switch (msg.type) {
    case 'START_ANALYSIS':
      await runAnalysis(msg.payload.categories);
      break;
    case 'ANNOTATE_ISSUES':
      await handleAnnotateIssues(msg.payload.issues);
      break;
    case 'CLEAR_ANNOTATIONS':
      handleClearAnnotations();
      break;
    case 'FOCUS_NODE':
      handleFocusNode(msg.payload.nodeId);
      break;
    case 'SAVE_SETTING':
      await handleSaveSetting(msg.payload.key, msg.payload.value);
      break;
    case 'LOAD_SETTINGS':
      await handleLoadSettings();
      break;
  }
};

// --- Selection Listener ---

figma.on('selectionchange', notifySelectionChange);

// Send initial selection state
notifySelectionChange();
