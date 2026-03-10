import { describe, it, expect } from 'vitest';
import { analyzeTypography } from '../../src/sandbox/analyzer/typography-analyzer';
import { mockGraph, mockNode } from '../helpers/mock-scene-graph';
import type { TypographyEntry } from '../../src/shared/types';

function makeTypoEntry(
  overrides: Partial<TypographyEntry> & { fontSize: number },
): TypographyEntry {
  return {
    fontFamily: 'Inter',
    fontStyle: 'Regular',
    fontWeight: 400,
    lineHeight: 'auto',
    usageCount: 1,
    nodeIds: ['node-1'],
    isFromStyle: true,
    ...overrides,
  };
}

describe('typography-analyzer', () => {
  it('should find no issues with ≤6 styles all using Figma styles', () => {
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      typographyInventory: [
        makeTypoEntry({ fontSize: 32 }),
        makeTypoEntry({ fontSize: 24 }),
        makeTypoEntry({ fontSize: 16 }),
        makeTypoEntry({ fontSize: 14 }),
      ],
    });
    const issues = analyzeTypography(graph);
    expect(issues).toHaveLength(0);
  });

  it('should warn when >6 unique text styles exist', () => {
    const inventory = Array.from({ length: 8 }, (_, i) => makeTypoEntry({ fontSize: 10 + i * 2 }));
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      typographyInventory: inventory,
    });
    const issues = analyzeTypography(graph);

    const styleIssue = issues.find((i) => i.title.includes('Too many text styles'));
    expect(styleIssue).toBeDefined();
    expect(styleIssue!.severity).toBe('WARNING');
    expect(styleIssue!.title).toContain('8');
  });

  it('should flag very small text (<10px)', () => {
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      typographyInventory: [
        makeTypoEntry({ fontSize: 8, nodeIds: ['tiny-text'] }),
        makeTypoEntry({ fontSize: 16 }),
      ],
    });
    const issues = analyzeTypography(graph);

    const smallIssue = issues.find((i) => i.title.includes('8px'));
    expect(smallIssue).toBeDefined();
    expect(smallIssue!.severity).toBe('WARNING');
  });

  it('should flag near-duplicate font sizes (1px apart)', () => {
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      typographyInventory: [
        makeTypoEntry({ fontSize: 14 }),
        makeTypoEntry({ fontSize: 15 }),
        makeTypoEntry({ fontSize: 24 }),
      ],
    });
    const issues = analyzeTypography(graph);

    const dupeIssue = issues.find((i) => i.title.includes('14px') && i.title.includes('15px'));
    expect(dupeIssue).toBeDefined();
    expect(dupeIssue!.severity).toBe('INFO');
  });

  it('should flag unstyled text when majority lacks Figma styles', () => {
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      typographyInventory: [
        makeTypoEntry({ fontSize: 16, isFromStyle: false }),
        makeTypoEntry({ fontSize: 14, isFromStyle: false }),
        makeTypoEntry({ fontSize: 12, isFromStyle: false }),
        makeTypoEntry({ fontSize: 24, isFromStyle: true }),
      ],
    });
    const issues = analyzeTypography(graph);

    const unstyledIssue = issues.find((i) => i.title.includes('without Figma styles'));
    expect(unstyledIssue).toBeDefined();
  });

  it('should not flag near-duplicates below 10px', () => {
    const graph = mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      typographyInventory: [makeTypoEntry({ fontSize: 8 }), makeTypoEntry({ fontSize: 9 })],
    });
    const issues = analyzeTypography(graph);

    // Should flag small text but NOT near-duplicate (below threshold)
    const dupeIssue = issues.find((i) => i.title.includes('Near-duplicate'));
    expect(dupeIssue).toBeUndefined();
  });
});
