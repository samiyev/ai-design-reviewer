import type { SceneGraphData, Issue } from '@shared/types';
import { MAX_TYPOGRAPHY_STYLES } from '@shared/constants';
import { generateIssueId } from '@shared/utils';

export function analyzeTypography(graph: SceneGraphData): Issue[] {
  const issues: Issue[] = [];
  const { typographyInventory } = graph.metadata;

  // Too many unique text styles
  if (typographyInventory.length > MAX_TYPOGRAPHY_STYLES) {
    issues.push({
      id: generateIssueId(),
      category: 'TYPOGRAPHY',
      severity: 'WARNING',
      title: `Too many text styles (${typographyInventory.length})`,
      description: `This frame uses ${typographyInventory.length} unique text style combinations. More than ${MAX_TYPOGRAPHY_STYLES} styles can create visual noise and hurt hierarchy.`,
      suggestion: `Consolidate to ${MAX_TYPOGRAPHY_STYLES} or fewer text styles. Consider using Figma text styles for consistency.`,
      affectedNodeIds: typographyInventory.flatMap((t) => t.nodeIds.slice(0, 2)),
      affectedNodeNames: [],
    });
  }

  // Styles not using Figma text styles
  const unstyled = typographyInventory.filter((t) => !t.isFromStyle);
  if (unstyled.length > 0 && typographyInventory.length > 2) {
    const ratio = unstyled.length / typographyInventory.length;
    if (ratio > 0.5) {
      issues.push({
        id: generateIssueId(),
        category: 'TYPOGRAPHY',
        severity: 'INFO',
        title: `${unstyled.length} text styles without Figma styles`,
        description: `${unstyled.length} of ${typographyInventory.length} text styles are not linked to Figma text styles. This makes design system maintenance harder.`,
        suggestion: `Create Figma text styles for frequently used combinations and apply them to text layers.`,
        affectedNodeIds: unstyled.flatMap((t) => t.nodeIds.slice(0, 1)),
        affectedNodeNames: [],
      });
    }
  }

  // Very small text
  const tinyText = typographyInventory.filter((t) => t.fontSize < 10 && t.fontSize > 0);
  for (const t of tinyText) {
    issues.push({
      id: generateIssueId(),
      category: 'TYPOGRAPHY',
      severity: 'WARNING',
      title: `Very small text: ${t.fontSize}px`,
      description: `"${t.fontFamily} ${t.fontStyle}" at ${t.fontSize}px may be too small for comfortable reading (used ${t.usageCount}x).`,
      suggestion: `Consider increasing to at least 10-12px for body text readability.`,
      affectedNodeIds: t.nodeIds.slice(0, 3),
      affectedNodeNames: [],
    });
  }

  // Duplicate font sizes that are too close (e.g., 14px and 15px)
  const sortedSizes = typographyInventory
    .map((t) => t.fontSize)
    .filter((s, i, arr) => arr.indexOf(s) === i)
    .sort((a, b) => a - b);

  for (let i = 0; i < sortedSizes.length - 1; i++) {
    const diff = sortedSizes[i + 1] - sortedSizes[i];
    if (diff === 1 && sortedSizes[i] >= 10) {
      issues.push({
        id: generateIssueId(),
        category: 'TYPOGRAPHY',
        severity: 'INFO',
        title: `Near-duplicate sizes: ${sortedSizes[i]}px & ${sortedSizes[i + 1]}px`,
        description: `Font sizes ${sortedSizes[i]}px and ${sortedSizes[i + 1]}px are only 1px apart. This difference is barely perceptible.`,
        suggestion: `Consolidate to a single size (${sortedSizes[i + 1]}px) for a cleaner type scale.`,
        affectedNodeIds: [],
        affectedNodeNames: [],
      });
    }
  }

  return issues;
}
