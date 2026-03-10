import { describe, it, expect } from 'vitest';
import { analyzeAlignment } from '../../src/sandbox/analyzer/alignment-analyzer';
import { mockGraph, mockNode } from '../helpers/mock-scene-graph';

describe('alignment-analyzer', () => {
  it('should find no issues when siblings are perfectly aligned', () => {
    const root = mockNode({
      id: 'root',
      name: 'Container',
      children: [
        mockNode({ id: 'a', name: 'Card A', bounds: { x: 0, y: 0, width: 200, height: 100 } }),
        mockNode({ id: 'b', name: 'Card B', bounds: { x: 0, y: 120, width: 200, height: 100 } }),
      ],
    });
    const graph = mockGraph(root);
    const issues = analyzeAlignment(graph);
    // Left edges match perfectly → no issue
    expect(issues.filter((i) => i.title.includes('left alignment'))).toHaveLength(0);
  });

  it('should flag near-miss left alignment (1-3px off)', () => {
    const root = mockNode({
      id: 'root',
      name: 'Container',
      children: [
        mockNode({ id: 'a', name: 'Card A', bounds: { x: 10, y: 0, width: 200, height: 100 } }),
        mockNode({ id: 'b', name: 'Card B', bounds: { x: 12, y: 120, width: 200, height: 100 } }),
      ],
    });
    const graph = mockGraph(root);
    const issues = analyzeAlignment(graph);

    const leftIssue = issues.find((i) => i.title.includes('left alignment'));
    expect(leftIssue).toBeDefined();
    expect(leftIssue!.severity).toBe('WARNING');
    expect(leftIssue!.affectedNodeIds).toContain('a');
    expect(leftIssue!.affectedNodeIds).toContain('b');
  });

  it('should flag near-miss top alignment', () => {
    const root = mockNode({
      id: 'root',
      name: 'Row',
      children: [
        mockNode({ id: 'a', name: 'Item A', bounds: { x: 0, y: 50, width: 100, height: 40 } }),
        mockNode({ id: 'b', name: 'Item B', bounds: { x: 120, y: 52, width: 100, height: 40 } }),
      ],
    });
    const graph = mockGraph(root);
    const issues = analyzeAlignment(graph);

    expect(issues.some((i) => i.title.includes('top alignment'))).toBe(true);
  });

  it('should flag near-miss center alignment', () => {
    // Element A center X = 0 + 100/2 = 50
    // Element B center X = 48 + 100/2 = 98... no that's too far
    // Let's make them close:
    // A: x=10, w=100 → centerX = 60
    // B: x=11, w=100 → centerX = 61 → diff = 1 → flagged
    const root = mockNode({
      id: 'root',
      name: 'Container',
      children: [
        mockNode({ id: 'a', name: 'A', bounds: { x: 10, y: 0, width: 100, height: 100 } }),
        mockNode({ id: 'b', name: 'B', bounds: { x: 11, y: 200, width: 100, height: 100 } }),
      ],
    });
    const graph = mockGraph(root);
    const issues = analyzeAlignment(graph);

    expect(issues.some((i) => i.title.includes('center alignment'))).toBe(true);
  });

  it('should not flag elements that are far apart (>3px)', () => {
    const root = mockNode({
      id: 'root',
      name: 'Container',
      children: [
        mockNode({ id: 'a', name: 'Left', bounds: { x: 0, y: 0, width: 100, height: 50 } }),
        mockNode({ id: 'b', name: 'Right', bounds: { x: 50, y: 0, width: 100, height: 50 } }),
      ],
    });
    const graph = mockGraph(root);
    const issues = analyzeAlignment(graph);

    // 50px diff is way beyond tolerance → no near-miss
    expect(issues.filter((i) => i.title.includes('left alignment'))).toHaveLength(0);
  });

  it('should skip containers with fewer than 2 children', () => {
    const root = mockNode({
      id: 'root',
      name: 'Wrapper',
      children: [
        mockNode({
          id: 'only',
          name: 'Single Child',
          bounds: { x: 1, y: 0, width: 100, height: 50 },
        }),
      ],
    });
    const graph = mockGraph(root);
    const issues = analyzeAlignment(graph);
    expect(issues).toHaveLength(0);
  });
});
