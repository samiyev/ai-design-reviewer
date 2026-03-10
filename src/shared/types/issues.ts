export type IssueSeverity = 'CRITICAL' | 'WARNING' | 'INFO';

export type IssueCategory =
  | 'SPACING'
  | 'ALIGNMENT'
  | 'TYPOGRAPHY'
  | 'COLOR_ACCESSIBILITY'
  | 'VISUAL_HIERARCHY'
  | 'LAYOUT_QUALITY'
  | 'COMPONENT_CONSISTENCY'
  | 'GENERAL_UX';

export interface Issue {
  id: string;
  category: IssueCategory;
  severity: IssueSeverity;
  title: string;
  description: string;
  suggestion?: string;
  affectedNodeIds: string[];
  affectedNodeNames: string[];
  location?: {
    description: string;
    approximateBounds?: { x: number; y: number; width: number; height: number };
  };
}

export const SEVERITY_WEIGHT: Record<IssueSeverity, number> = {
  CRITICAL: 3,
  WARNING: 2,
  INFO: 1,
};

export const CATEGORY_LABELS: Record<IssueCategory, string> = {
  SPACING: 'Spacing',
  ALIGNMENT: 'Alignment',
  TYPOGRAPHY: 'Typography',
  COLOR_ACCESSIBILITY: 'Color & A11y',
  VISUAL_HIERARCHY: 'Hierarchy',
  LAYOUT_QUALITY: 'Layout',
  COMPONENT_CONSISTENCY: 'Components',
  GENERAL_UX: 'UX',
};

export const FREE_CATEGORIES: IssueCategory[] = ['SPACING', 'ALIGNMENT', 'TYPOGRAPHY'];
