import type { SceneGraphData, Issue, SGNode } from '@shared/types';
import { ALIGNMENT_TOLERANCE } from '@shared/constants';
import { generateIssueId, walkAllNodes } from '@shared/utils';

interface Edge {
  nodeId: string;
  nodeName: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  centerX: number;
  centerY: number;
}

function getEdges(node: SGNode): Edge {
  const { x, y, width, height } = node.bounds;
  return {
    nodeId: node.id,
    nodeName: node.name,
    left: x,
    right: x + width,
    top: y,
    bottom: y + height,
    centerX: x + width / 2,
    centerY: y + height / 2,
  };
}

function isNearlyAligned(a: number, b: number): boolean {
  const diff = Math.abs(a - b);
  return diff > 0 && diff <= ALIGNMENT_TOLERANCE;
}

export function analyzeAlignment(graph: SceneGraphData): Issue[] {
  const issues: Issue[] = [];

  // Check siblings within each container for near-misalignments
  walkAllNodes(graph.root, (node) => {
    const children = node.children;
    if (!children || children.length < 2) return;

    const edges = children.filter((c) => c.visible).map(getEdges);

    for (let i = 0; i < edges.length; i++) {
      for (let j = i + 1; j < edges.length; j++) {
        const a = edges[i];
        const b = edges[j];

        // Left edge near-miss
        if (isNearlyAligned(a.left, b.left)) {
          issues.push({
            id: generateIssueId(),
            category: 'ALIGNMENT',
            severity: 'WARNING',
            title: `Near-miss left alignment (${Math.abs(a.left - b.left).toFixed(1)}px)`,
            description: `"${a.nodeName}" and "${b.nodeName}" are nearly left-aligned but off by ${Math.abs(a.left - b.left).toFixed(1)}px.`,
            suggestion: `Align both elements to the same left edge, or use auto-layout to enforce alignment.`,
            affectedNodeIds: [a.nodeId, b.nodeId],
            affectedNodeNames: [a.nodeName, b.nodeName],
          });
        }

        // Top edge near-miss (only for horizontal siblings)
        if (isNearlyAligned(a.top, b.top)) {
          issues.push({
            id: generateIssueId(),
            category: 'ALIGNMENT',
            severity: 'WARNING',
            title: `Near-miss top alignment (${Math.abs(a.top - b.top).toFixed(1)}px)`,
            description: `"${a.nodeName}" and "${b.nodeName}" are nearly top-aligned but off by ${Math.abs(a.top - b.top).toFixed(1)}px.`,
            suggestion: `Align both elements to the same top edge.`,
            affectedNodeIds: [a.nodeId, b.nodeId],
            affectedNodeNames: [a.nodeName, b.nodeName],
          });
        }

        // Center X near-miss
        if (isNearlyAligned(a.centerX, b.centerX)) {
          issues.push({
            id: generateIssueId(),
            category: 'ALIGNMENT',
            severity: 'INFO',
            title: `Near-miss center alignment`,
            description: `"${a.nodeName}" and "${b.nodeName}" are nearly center-aligned horizontally but off by ${Math.abs(a.centerX - b.centerX).toFixed(1)}px.`,
            suggestion: `Center-align both elements for a cleaner layout.`,
            affectedNodeIds: [a.nodeId, b.nodeId],
            affectedNodeNames: [a.nodeName, b.nodeName],
          });
        }
      }
    }
  });

  return issues;
}
