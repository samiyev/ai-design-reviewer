import type { SGNode } from './types';

let _idCounter = 0;

export function generateIssueId(): string {
  return `issue-${Date.now()}-${++_idCounter}`;
}

export function walkAllNodes(
  root: SGNode,
  callback: (node: SGNode, depth: number) => void,
  depth = 0,
): void {
  callback(root, depth);
  if (root.children) {
    for (const child of root.children) {
      walkAllNodes(child, callback, depth + 1);
    }
  }
}

export function getDirectChildren(node: SGNode): SGNode[] {
  return node.children ?? [];
}
