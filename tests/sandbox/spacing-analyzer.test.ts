import { describe, it, expect } from 'vitest';
import { analyzeSpacing } from '../../src/sandbox/analyzer/spacing-analyzer';
import { mockGraph, mockAutoLayoutFrame, mockNode } from '../helpers/mock-scene-graph';

describe('spacing-analyzer', () => {
  it('should find no issues when spacing is on the 4px grid', () => {
    const root = mockAutoLayoutFrame('root', 'Container', {
      itemSpacing: 16,
      paddingTop: 24,
      paddingRight: 24,
      paddingBottom: 24,
      paddingLeft: 24,
    });
    const graph = mockGraph(root);
    const issues = analyzeSpacing(graph);
    expect(issues).toHaveLength(0);
  });

  it('should flag off-grid itemSpacing', () => {
    const root = mockAutoLayoutFrame('root', 'Card', {
      itemSpacing: 7, // not on 4px grid
      paddingTop: 16,
      paddingRight: 16,
      paddingBottom: 16,
      paddingLeft: 16,
    });
    const graph = mockGraph(root);
    const issues = analyzeSpacing(graph);

    const spacingIssue = issues.find((i) => i.title.includes('7px'));
    expect(spacingIssue).toBeDefined();
    expect(spacingIssue!.category).toBe('SPACING');
    expect(spacingIssue!.severity).toBe('WARNING');
    expect(spacingIssue!.suggestion).toContain('8px');
  });

  it('should flag off-grid padding values', () => {
    const root = mockAutoLayoutFrame('root', 'Section', {
      itemSpacing: 8,
      paddingTop: 15, // off-grid
      paddingRight: 16,
      paddingBottom: 16,
      paddingLeft: 16,
    });
    const graph = mockGraph(root);
    const issues = analyzeSpacing(graph);

    expect(issues.some((i) => i.title.includes('15px'))).toBe(true);
  });

  it('should flag asymmetric vertical padding', () => {
    const root = mockAutoLayoutFrame('root', 'Box', {
      itemSpacing: 8,
      paddingTop: 16,
      paddingRight: 24,
      paddingBottom: 14, // 2px diff from top → flagged
      paddingLeft: 24,
    });
    const graph = mockGraph(root);
    const issues = analyzeSpacing(graph);

    const asymmetricIssue = issues.find((i) => i.title.includes('Asymmetric vertical'));
    expect(asymmetricIssue).toBeDefined();
    expect(asymmetricIssue!.severity).toBe('INFO');
  });

  it('should flag asymmetric horizontal padding', () => {
    const root = mockAutoLayoutFrame('root', 'Box', {
      itemSpacing: 8,
      paddingTop: 16,
      paddingRight: 24,
      paddingBottom: 16,
      paddingLeft: 22, // 2px diff from right
    });
    const graph = mockGraph(root);
    const issues = analyzeSpacing(graph);

    expect(issues.some((i) => i.title.includes('Asymmetric horizontal'))).toBe(true);
  });

  it('should detect issues in nested auto-layout frames', () => {
    const child = mockAutoLayoutFrame('child', 'Inner', {
      itemSpacing: 5, // off-grid
    });
    const root = mockAutoLayoutFrame('root', 'Outer', {
      itemSpacing: 16,
      children: [child],
    });
    const graph = mockGraph(root);
    const issues = analyzeSpacing(graph);

    expect(issues.some((i) => i.title.includes('5px'))).toBe(true);
  });

  it('should not flag zero spacing values', () => {
    const root = mockAutoLayoutFrame('root', 'Compact', {
      itemSpacing: 0,
      paddingTop: 0,
      paddingRight: 0,
      paddingBottom: 0,
      paddingLeft: 0,
    });
    const graph = mockGraph(root);
    const issues = analyzeSpacing(graph);
    expect(issues).toHaveLength(0);
  });

  it('should not flag nodes without auto-layout', () => {
    const root = mockNode({ id: 'root', name: 'Plain Frame' });
    const graph = mockGraph(root);
    const issues = analyzeSpacing(graph);
    expect(issues).toHaveLength(0);
  });
});
