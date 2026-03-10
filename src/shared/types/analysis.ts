import type { Issue, IssueCategory } from './issues';

// --- Scene Graph Data Model ---

export type SGNodeType =
  | 'FRAME'
  | 'GROUP'
  | 'COMPONENT'
  | 'INSTANCE'
  | 'RECTANGLE'
  | 'ELLIPSE'
  | 'POLYGON'
  | 'STAR'
  | 'LINE'
  | 'VECTOR'
  | 'TEXT'
  | 'BOOLEAN_OPERATION'
  | 'SECTION'
  | 'SLICE';

export interface FillInfo {
  type: 'SOLID' | 'GRADIENT' | 'IMAGE';
  hex?: string;
  rgba?: { r: number; g: number; b: number; a: number };
  visible: boolean;
}

export interface StrokeInfo {
  hex?: string;
  rgba?: { r: number; g: number; b: number; a: number };
  weight: number;
  visible: boolean;
}

export interface EffectInfo {
  type: 'DROP_SHADOW' | 'INNER_SHADOW' | 'LAYER_BLUR' | 'BACKGROUND_BLUR';
  visible: boolean;
}

export interface TextInfo {
  characters: string;
  fontFamily: string;
  fontStyle: string;
  fontSize: number;
  fontWeight: number;
  lineHeightPx: number | null;
  lineHeightPercent: number | null;
  letterSpacing: number;
  textAlignHorizontal: string;
  textAlignVertical: string;
  textDecoration: string;
}

export interface LayoutInfo {
  layoutMode: 'HORIZONTAL' | 'VERTICAL';
  padding: { top: number; right: number; bottom: number; left: number };
  itemSpacing: number;
  counterAxisSpacing: number | null;
  primaryAxisSizingMode: string;
  counterAxisSizingMode: string;
  primaryAxisAlignItems: string;
  counterAxisAlignItems: string;
  layoutWrap: string;
}

export interface ComponentInfo {
  isInstance: boolean;
  mainComponentName: string | null;
  mainComponentId: string | null;
  overriddenProperties: string[];
}

export interface SGNode {
  id: string;
  name: string;
  type: SGNodeType;
  visible: boolean;
  locked: boolean;
  bounds: { x: number; y: number; width: number; height: number };
  opacity?: number;
  cornerRadius?: number | number[];
  fills?: FillInfo[];
  strokes?: StrokeInfo[];
  effects?: EffectInfo[];
  text?: TextInfo;
  layout?: LayoutInfo;
  constraints?: { horizontal: string; vertical: string };
  component?: ComponentInfo;
  children?: SGNode[];
}

// --- Inventory Summaries ---

export interface ColorEntry {
  hex: string;
  rgba: { r: number; g: number; b: number; a: number };
  usageCount: number;
  nodeIds: string[];
  isFromStyle: boolean;
  styleName?: string;
}

export interface TypographyEntry {
  fontFamily: string;
  fontStyle: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: string;
  usageCount: number;
  nodeIds: string[];
  isFromStyle: boolean;
  styleName?: string;
}

export interface ComponentEntry {
  componentId: string;
  componentName: string;
  instanceCount: number;
  detachedCount: number;
  detachedNodeIds: string[];
}

export interface SceneGraphData {
  root: SGNode;
  metadata: {
    totalNodes: number;
    maxDepth: number;
    pageSize: { width: number; height: number };
    colorInventory: ColorEntry[];
    typographyInventory: TypographyEntry[];
    spacingInventory: number[];
    componentInventory: ComponentEntry[];
  };
}

// --- Analysis Request/Response ---

export interface FrameSummary {
  id: string;
  name: string;
  width: number;
  height: number;
  childCount: number;
}

export interface AnalysisPayload {
  sceneGraph: SceneGraphData;
  preCheckIssues: Issue[];
  screenshot: Uint8Array;
  frameMeta: FrameSummary;
}

export interface TierInfo {
  current: 'free' | 'pro' | 'team';
  analyzedCategories: IssueCategory[];
  restrictedCategories: IssueCategory[];
  features: {
    canvasAnnotations: boolean;
    exportReport: boolean;
  };
}

export interface AnalysisResult {
  overallScore: number;
  categoryScores: Partial<Record<IssueCategory, number>>;
  issues: Issue[];
  summary: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    estimatedCost: number;
  };
  meta?: {
    model: string;
    latencyMs: number;
    requestId: string;
  };
  tier?: TierInfo;
}
