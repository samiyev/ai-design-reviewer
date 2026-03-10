import { describe, it, expect } from 'vitest';
import { analyzeComponents } from '../../src/sandbox/analyzer/component-analyzer';
import { mockGraph, mockNode } from '../helpers/mock-scene-graph';
import type { ComponentEntry } from '../../src/shared/types';

function makeCompEntry(
  overrides: Partial<ComponentEntry> & { componentName: string },
): ComponentEntry {
  return {
    componentId: 'comp-1',
    instanceCount: 5,
    detachedCount: 0,
    detachedNodeIds: [],
    ...overrides,
  };
}

describe('component-analyzer', () => {
  it('should find no issues when components are used normally', () => {
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      componentInventory: [
        makeCompEntry({ componentName: 'Button', instanceCount: 10, detachedCount: 0 }),
        makeCompEntry({
          componentName: 'Card',
          componentId: 'comp-2',
          instanceCount: 5,
          detachedCount: 0,
        }),
      ],
    });
    const issues = analyzeComponents(graph);
    expect(issues).toHaveLength(0);
  });

  it('should flag components with high detachment rate (>30%)', () => {
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      componentInventory: [
        makeCompEntry({
          componentName: 'Header',
          instanceCount: 3,
          detachedCount: 3,
          detachedNodeIds: ['d1', 'd2', 'd3'],
        }),
      ],
    });
    const issues = analyzeComponents(graph);

    const detachIssue = issues.find((i) => i.title.includes('Header'));
    expect(detachIssue).toBeDefined();
    expect(detachIssue!.category).toBe('COMPONENT_CONSISTENCY');
    expect(detachIssue!.description).toContain('detached');
  });

  it('should use WARNING severity when >50% detached', () => {
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      componentInventory: [
        makeCompEntry({
          componentName: 'Avatar',
          instanceCount: 2,
          detachedCount: 5,
          detachedNodeIds: ['d1', 'd2', 'd3', 'd4', 'd5'],
        }),
      ],
    });
    const issues = analyzeComponents(graph);

    const detachIssue = issues.find((i) => i.title.includes('Avatar'));
    expect(detachIssue).toBeDefined();
    expect(detachIssue!.severity).toBe('WARNING');
  });

  it('should flag many single-use components (>5)', () => {
    const components = Array.from({ length: 7 }, (_, i) =>
      makeCompEntry({
        componentName: `Widget${i}`,
        componentId: `comp-${i}`,
        instanceCount: 1,
        detachedCount: 0,
      }),
    );
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      componentInventory: components,
    });
    const issues = analyzeComponents(graph);

    const singleUseIssue = issues.find((i) => i.title.includes('single-use'));
    expect(singleUseIssue).toBeDefined();
    expect(singleUseIssue!.severity).toBe('INFO');
    expect(singleUseIssue!.title).toContain('7');
  });

  it('should not flag ≤5 single-use components', () => {
    const components = Array.from({ length: 4 }, (_, i) =>
      makeCompEntry({
        componentName: `W${i}`,
        componentId: `comp-${i}`,
        instanceCount: 1,
      }),
    );
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      componentInventory: components,
    });
    const issues = analyzeComponents(graph);
    expect(issues.filter((i) => i.title.includes('single-use'))).toHaveLength(0);
  });
});
