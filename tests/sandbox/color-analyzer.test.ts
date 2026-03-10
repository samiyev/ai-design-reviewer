import { describe, it, expect } from 'vitest';
import { analyzeColors } from '../../src/sandbox/analyzer/color-analyzer';
import { mockGraph, mockNode, mockTextNode } from '../helpers/mock-scene-graph';
import type { ColorEntry } from '../../src/shared/types';

function makeColorEntry(
  hex: string,
  r: number,
  g: number,
  b: number,
  opts: Partial<ColorEntry> = {},
): ColorEntry {
  return {
    hex,
    rgba: { r, g, b, a: 1 },
    usageCount: 1,
    nodeIds: ['n1'],
    isFromStyle: true,
    ...opts,
  };
}

describe('color-analyzer', () => {
  it('should find no issues with a small, styled palette', () => {
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      colorInventory: [
        makeColorEntry('#333333', 0.2, 0.2, 0.2),
        makeColorEntry('#FFFFFF', 1, 1, 1),
        makeColorEntry('#0D99FF', 0.05, 0.6, 1),
      ],
    });
    const issues = analyzeColors(graph);
    expect(issues).toHaveLength(0);
  });

  it('should warn when >15 distinct colors are used', () => {
    const colors = Array.from({ length: 18 }, (_, i) =>
      makeColorEntry(`#${i.toString(16).padStart(6, '0')}`, i / 20, 0, 0),
    );
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      colorInventory: colors,
    });
    const issues = analyzeColors(graph);

    const colorIssue = issues.find((i) => i.title.includes('unique colors'));
    expect(colorIssue).toBeDefined();
    expect(colorIssue!.category).toBe('COLOR_ACCESSIBILITY');
  });

  it('should flag frequently used unstyled colors', () => {
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      colorInventory: [
        makeColorEntry('#FF0000', 1, 0, 0, { isFromStyle: false, usageCount: 5 }),
        makeColorEntry('#00FF00', 0, 1, 0, { isFromStyle: false, usageCount: 4 }),
        makeColorEntry('#0000FF', 0, 0, 1, { isFromStyle: false, usageCount: 3 }),
        makeColorEntry('#FFFF00', 1, 1, 0, { isFromStyle: false, usageCount: 3 }),
      ],
    });
    const issues = analyzeColors(graph);

    expect(issues.some((i) => i.title.includes('without styles'))).toBe(true);
  });

  it('should detect low contrast text on background', () => {
    // Light gray text on white background → very low contrast
    const textNode = mockTextNode('text1', 'Low contrast text', {
      fontSize: 14,
      fillHex: '#CCCCCC',
      fillR: 0.8,
      fillG: 0.8,
      fillB: 0.8,
    });
    const bg = mockNode({
      id: 'bg',
      name: 'Background',
      fills: [{ type: 'SOLID', hex: '#FFFFFF', rgba: { r: 1, g: 1, b: 1, a: 1 }, visible: true }],
      children: [textNode],
    });
    const root = mockNode({ id: 'root', name: 'Frame', children: [bg] });
    const graph = mockGraph(root);
    const issues = analyzeColors(graph);

    const contrastIssue = issues.find((i) => i.title.includes('contrast'));
    expect(contrastIssue).toBeDefined();
    expect(contrastIssue!.category).toBe('COLOR_ACCESSIBILITY');
  });

  it('should pass high contrast text', () => {
    // Black text on white → 21:1 contrast (perfect)
    const textNode = mockTextNode('text1', 'Good contrast', {
      fontSize: 14,
      fillHex: '#000000',
      fillR: 0,
      fillG: 0,
      fillB: 0,
    });
    const bg = mockNode({
      id: 'bg',
      name: 'Background',
      fills: [{ type: 'SOLID', hex: '#FFFFFF', rgba: { r: 1, g: 1, b: 1, a: 1 }, visible: true }],
      children: [textNode],
    });
    const root = mockNode({ id: 'root', name: 'Frame', children: [bg] });
    const graph = mockGraph(root);
    const issues = analyzeColors(graph);

    expect(issues.filter((i) => i.title.includes('contrast'))).toHaveLength(0);
  });
});
