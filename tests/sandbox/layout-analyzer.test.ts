import { describe, it, expect } from 'vitest';
import { analyzeLayout } from '../../src/sandbox/analyzer/layout-analyzer';
import {
  mockGraph,
  mockNode,
  mockAutoLayoutFrame,
  mockTextNode,
} from '../helpers/mock-scene-graph';

describe('layout-analyzer', () => {
  it('should find no issues on well-structured auto-layout frames', () => {
    const child = mockAutoLayoutFrame('child', 'Card', { itemSpacing: 8 });
    const root = mockAutoLayoutFrame('root', 'Page', {
      itemSpacing: 16,
      children: [child],
    });
    const graph = mockGraph(root);
    const issues = analyzeLayout(graph);
    expect(issues).toHaveLength(0);
  });

  it('should flag frames with 3+ children but no auto-layout', () => {
    const root = mockNode({
      id: 'root',
      name: 'Page',
      children: [
        mockNode({
          id: 'card-list',
          name: 'Card List',
          type: 'FRAME',
          children: [
            mockNode({ id: 'c1', name: 'Card 1' }),
            mockNode({ id: 'c2', name: 'Card 2' }),
            mockNode({ id: 'c3', name: 'Card 3' }),
          ],
        }),
      ],
    });
    const graph = mockGraph(root);
    const issues = analyzeLayout(graph);

    const layoutIssue = issues.find((i) => i.title.includes('No auto-layout'));
    expect(layoutIssue).toBeDefined();
    expect(layoutIssue!.category).toBe('LAYOUT_QUALITY');
    expect(layoutIssue!.description).toContain('3 children');
  });

  it('should not flag frames with <3 children', () => {
    const root = mockNode({
      id: 'root',
      name: 'Page',
      children: [
        mockNode({
          id: 'pair',
          name: 'Pair',
          type: 'FRAME',
          children: [mockNode({ id: 'a', name: 'A' }), mockNode({ id: 'b', name: 'B' })],
        }),
      ],
    });
    const graph = mockGraph(root);
    const issues = analyzeLayout(graph);
    expect(issues.filter((i) => i.title.includes('No auto-layout'))).toHaveLength(0);
  });

  it('should flag deep nesting (>=8 levels)', () => {
    // Build a chain 9 levels deep
    let current: any = mockNode({
      id: 'leaf',
      name: 'Leaf',
      type: 'FRAME',
      children: [mockNode({ id: 'inner', name: 'Inner' })],
    });
    for (let i = 7; i >= 1; i--) {
      current = mockNode({
        id: `level-${i}`,
        name: `Level ${i}`,
        type: 'FRAME',
        children: [current],
      });
    }
    const root = mockNode({ id: 'root', name: 'Root', children: [current] });
    const graph = mockGraph(root);
    const issues = analyzeLayout(graph);

    expect(issues.some((i) => i.title.includes('Deep nesting'))).toBe(true);
  });

  it('should flag fixed frames with multiple text children', () => {
    const root = mockNode({
      id: 'root',
      name: 'Page',
      children: [
        mockNode({
          id: 'card',
          name: 'Card',
          type: 'FRAME',
          bounds: { x: 0, y: 0, width: 300, height: 200 },
          children: [mockTextNode('t1', 'Title'), mockTextNode('t2', 'Description')],
        }),
      ],
    });
    const graph = mockGraph(root);
    const issues = analyzeLayout(graph);

    expect(issues.some((i) => i.title.includes('Fixed frame with text'))).toBe(true);
  });
});
