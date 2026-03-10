import type { SceneGraphData, IssueCategory, Issue } from '@shared/types';
import { analyzeSpacing } from './spacing-analyzer';
import { analyzeAlignment } from './alignment-analyzer';
import { analyzeTypography } from './typography-analyzer';
import { analyzeColors } from './color-analyzer';
import { analyzeLayout } from './layout-analyzer';
import { analyzeComponents } from './component-analyzer';

type AnalyzerFn = (graph: SceneGraphData) => Issue[];

const ANALYZER_MAP: Record<IssueCategory, AnalyzerFn | null> = {
  SPACING: analyzeSpacing,
  ALIGNMENT: analyzeAlignment,
  TYPOGRAPHY: analyzeTypography,
  COLOR_ACCESSIBILITY: analyzeColors,
  LAYOUT_QUALITY: analyzeLayout,
  COMPONENT_CONSISTENCY: analyzeComponents,
  // These categories are AI-only — no deterministic pre-checks
  VISUAL_HIERARCHY: null,
  GENERAL_UX: null,
};

export function runAllAnalyzers(graph: SceneGraphData, categories: IssueCategory[]): Issue[] {
  const issues: Issue[] = [];

  for (const category of categories) {
    const analyzer = ANALYZER_MAP[category];
    if (analyzer) {
      issues.push(...analyzer(graph));
    }
  }

  return issues;
}
