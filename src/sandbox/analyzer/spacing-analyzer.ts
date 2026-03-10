import type { SceneGraphData, Issue } from '@shared/types';
import { SPACING_SCALE } from '@shared/constants';
import { generateIssueId, walkAllNodes } from '@shared/utils';

function isOnScale(value: number): boolean {
  return SPACING_SCALE.includes(value);
}

function nearestOnScale(value: number): number {
  return SPACING_SCALE.reduce((prev, curr) =>
    Math.abs(curr - value) < Math.abs(prev - value) ? curr : prev,
  );
}

export function analyzeSpacing(graph: SceneGraphData): Issue[] {
  const issues: Issue[] = [];

  walkAllNodes(graph.root, (node) => {
    if (!node.layout) return;

    const checks = [
      { prop: 'itemSpacing', val: node.layout.itemSpacing },
      { prop: 'paddingTop', val: node.layout.padding.top },
      { prop: 'paddingRight', val: node.layout.padding.right },
      { prop: 'paddingBottom', val: node.layout.padding.bottom },
      { prop: 'paddingLeft', val: node.layout.padding.left },
    ];

    for (const { prop, val } of checks) {
      if (val > 0 && !isOnScale(val)) {
        issues.push({
          id: generateIssueId(),
          category: 'SPACING',
          severity: 'WARNING',
          title: `Off-grid spacing: ${val}px`,
          description: `"${node.name}" uses ${val}px for ${prop}. Nearest scale value is ${nearestOnScale(val)}px.`,
          suggestion: `Change ${prop} from ${val}px to ${nearestOnScale(val)}px to align with the 4px spacing grid.`,
          affectedNodeIds: [node.id],
          affectedNodeNames: [node.name],
          location: {
            description: `${node.name} → ${prop}`,
            approximateBounds: node.bounds,
          },
        });
      }
    }

    // Check asymmetric padding
    const { top, right, bottom, left } = node.layout.padding;
    if (top !== bottom && top > 0 && bottom > 0) {
      const diff = Math.abs(top - bottom);
      if (diff > 0 && diff <= 4) {
        issues.push({
          id: generateIssueId(),
          category: 'SPACING',
          severity: 'INFO',
          title: `Asymmetric vertical padding`,
          description: `"${node.name}" has paddingTop=${top}px but paddingBottom=${bottom}px (${diff}px difference).`,
          suggestion: `Consider equalizing vertical padding to ${Math.max(top, bottom)}px for visual balance.`,
          affectedNodeIds: [node.id],
          affectedNodeNames: [node.name],
        });
      }
    }
    if (left !== right && left > 0 && right > 0) {
      const diff = Math.abs(left - right);
      if (diff > 0 && diff <= 4) {
        issues.push({
          id: generateIssueId(),
          category: 'SPACING',
          severity: 'INFO',
          title: `Asymmetric horizontal padding`,
          description: `"${node.name}" has paddingLeft=${left}px but paddingRight=${right}px (${diff}px difference).`,
          suggestion: `Consider equalizing horizontal padding to ${Math.max(left, right)}px.`,
          affectedNodeIds: [node.id],
          affectedNodeNames: [node.name],
        });
      }
    }
  });

  return issues;
}
