import type { IssueCategory, Issue } from './issues';
import type { AnalysisPayload, FrameSummary } from './analysis';

// --- UI → Sandbox Messages ---

export type UIToSandboxMessage =
  | { type: 'START_ANALYSIS'; payload: { categories: IssueCategory[] } }
  | { type: 'ANNOTATE_ISSUES'; payload: { issues: Issue[] } }
  | { type: 'CLEAR_ANNOTATIONS' }
  | { type: 'FOCUS_NODE'; payload: { nodeId: string } }
  | { type: 'SAVE_SETTING'; payload: { key: string; value: unknown } }
  | { type: 'LOAD_SETTINGS' };

// --- Sandbox → UI Messages ---

export type SandboxToUIMessage =
  | { type: 'SELECTION_CHANGED'; payload: { frames: FrameSummary[] } }
  | { type: 'ANALYSIS_DATA'; payload: AnalysisPayload }
  | { type: 'ANALYSIS_PROGRESS'; payload: { step: string; percent: number } }
  | { type: 'ANNOTATIONS_CREATED'; payload: { count: number } }
  | { type: 'SETTINGS_LOADED'; payload: Record<string, unknown> }
  | { type: 'ERROR'; payload: { message: string; code: string } };
