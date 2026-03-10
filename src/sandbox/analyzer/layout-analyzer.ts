import type { SceneGraphData, Issue } from '@shared/types';
import { generateIssueId, walkAllNodes } from '@shared/utils';

export function analyzeLayout(graph: SceneGraphData): Issue[] {
  const issues: Issue[] = [];

  walkAllNodes(graph.root, (node, depth) => {
    // Skip root frame itself and very deep nodes
    if (depth === 0 || depth > 10) return;

    // Frames with 3+ children that don't use auto-layout
    if (
      (node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'INSTANCE') &&
      !node.layout &&
      node.children &&
      node.children.length >= 3
    ) {
      issues.push({
        id: generateIssueId(),
        category: 'LAYOUT_QUALITY',
        severity: 'INFO',
        title: `No auto-layout on "${node.name}"`,
        description: `Frame "${node.name}" has ${node.children.length} children but does not use auto-layout. This makes the design less responsive and harder to maintain.`,
        suggestion: `Apply horizontal or vertical auto-layout to this frame for consistent spacing and responsive behavior.`,
        affectedNodeIds: [node.id],
        affectedNodeNames: [node.name],
        location: { description: node.name, approximateBounds: node.bounds },
      });
    }

    // Excessive nesting depth
    if (depth >= 8 && node.children && node.children.length > 0) {
      issues.push({
        id: generateIssueId(),
        category: 'LAYOUT_QUALITY',
        severity: 'INFO',
        title: `Deep nesting (${depth} levels)`,
        description: `"${node.name}" is nested ${depth} levels deep. Deep nesting can indicate overly complex layout structure.`,
        suggestion: `Consider flattening the hierarchy by removing unnecessary wrapper frames.`,
        affectedNodeIds: [node.id],
        affectedNodeNames: [node.name],
      });
    }

    // Fixed-size frames inside auto-layout parents that could be flexible
    if (node.type === 'FRAME' && node.bounds.width > 200 && !node.layout) {
      // Heuristic: large fixed frames are often candidates for auto-layout
      const hasMultipleTextChildren =
        (node.children ?? []).filter((c) => c.type === 'TEXT').length >= 2;
      if (hasMultipleTextChildren) {
        issues.push({
          id: generateIssueId(),
          category: 'LAYOUT_QUALITY',
          severity: 'INFO',
          title: `Fixed frame with text content`,
          description: `"${node.name}" is a fixed frame with multiple text layers. Auto-layout would better handle varying text lengths.`,
          suggestion: `Apply auto-layout to allow text to flow naturally.`,
          affectedNodeIds: [node.id],
          affectedNodeNames: [node.name],
        });
      }
    }
  });

  return issues;
}
