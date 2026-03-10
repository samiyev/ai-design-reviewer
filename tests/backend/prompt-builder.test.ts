import { describe, it, expect } from 'vitest';
import {
  buildSystemPrompt,
  buildUserMessage,
  truncateSceneGraph,
} from '../../backend/src/services/prompt-builder';
import type { IssueCategory } from '../../src/shared/types/issues';
import type { SGNode, SceneGraphData } from '../../src/shared/types/analysis';
import { mockNode, mockGraph, mockTextNode } from '../helpers/mock-scene-graph';

// ---------------------------------------------------------------------------
// truncateSceneGraph
// ---------------------------------------------------------------------------

describe('truncateSceneGraph', () => {
  it('should preserve a shallow tree as-is', () => {
    const node = mockNode({
      id: 'root',
      name: 'Frame',
      children: [mockNode({ id: 'a', name: 'A' }), mockNode({ id: 'b', name: 'B' })],
    });

    const result = truncateSceneGraph(node);
    expect(result.id).toBe('root');
    expect((result.children as any[]).length).toBe(2);
    expect((result.children as any[])[0].id).toBe('a');
  });

  it('should cap tree at MAX_DEPTH=10', () => {
    // Build a chain 15 levels deep
    let deepest: SGNode = mockNode({ id: 'leaf', name: 'Leaf' });
    for (let i = 14; i >= 0; i--) {
      deepest = mockNode({ id: `d${i}`, name: `Level${i}`, children: [deepest] });
    }

    const result = truncateSceneGraph(deepest);

    // Walk down to depth 10 and check truncation marker
    let current = result;
    for (let i = 0; i < 10; i++) {
      expect(current.children).toBeDefined();
      current = (current.children as any[])[0];
    }
    // At depth 10, children should be truncated
    expect(current._truncated).toBe(true);
    expect(current._childCount).toBeDefined();
    expect(current.children).toBeUndefined();
  });

  it('should cap siblings at MAX_SIBLINGS=20 with placeholder', () => {
    const children = Array.from({ length: 30 }, (_, i) =>
      mockNode({ id: `c${i}`, name: `Child${i}` }),
    );
    const parent = mockNode({ id: 'parent', name: 'Parent', children });

    const result = truncateSceneGraph(parent);
    const kids = result.children as any[];

    // 10 first + 1 placeholder + 5 last = 16
    expect(kids.length).toBe(16);

    // First 10 are real nodes
    expect(kids[0].id).toBe('c0');
    expect(kids[9].id).toBe('c9');

    // Placeholder at index 10
    expect(kids[10]._placeholder).toBe(true);
    expect(kids[10]._omittedSiblings).toBe(15); // 30 - 10 - 5

    // Last 5 are real nodes
    expect(kids[11].id).toBe('c25');
    expect(kids[15].id).toBe('c29');
  });

  it('should include text info in slim representation', () => {
    const textNode = mockTextNode('t1', 'Hello World', {
      fontSize: 16,
      fontWeight: 700,
      fontFamily: 'Inter',
    });
    const result = truncateSceneGraph(textNode);

    expect(result.text).toBeDefined();
    expect((result.text as any).fontSize).toBe(16);
    expect((result.text as any).fontWeight).toBe(700);
    expect((result.text as any).fontFamily).toBe('Inter');
  });

  it('should truncate long text characters to 80 chars', () => {
    const longText = 'A'.repeat(120);
    const textNode = mockNode({
      id: 'lt',
      name: 'Long Text',
      type: 'TEXT',
      text: {
        characters: longText,
        fontFamily: 'Inter',
        fontStyle: 'Regular',
        fontSize: 14,
        fontWeight: 400,
        lineHeightPx: null,
        lineHeightPercent: null,
        letterSpacing: 0,
        textAlignHorizontal: 'LEFT',
        textAlignVertical: 'TOP',
        textDecoration: 'NONE',
      },
    });

    const result = truncateSceneGraph(textNode);
    expect((result.text as any).characters.length).toBe(80); // 77 + '...'
    expect((result.text as any).characters.endsWith('...')).toBe(true);
  });

  it('should include layout info when present', () => {
    const node = mockNode({
      id: 'layout',
      name: 'Layout Frame',
      layout: {
        layoutMode: 'HORIZONTAL',
        padding: { top: 8, right: 16, bottom: 8, left: 16 },
        itemSpacing: 12,
        counterAxisSpacing: null,
        primaryAxisSizingMode: 'AUTO',
        counterAxisSizingMode: 'AUTO',
        primaryAxisAlignItems: 'MIN',
        counterAxisAlignItems: 'MIN',
        layoutWrap: 'NO_WRAP',
      },
    });

    const result = truncateSceneGraph(node);
    expect(result.layout).toBeDefined();
    expect((result.layout as any).layoutMode).toBe('HORIZONTAL');
    expect((result.layout as any).itemSpacing).toBe(12);
  });

  it('should include fills when present', () => {
    const node = mockNode({
      id: 'filled',
      name: 'Filled',
      fills: [{ type: 'SOLID', hex: '#FF0000', rgba: { r: 1, g: 0, b: 0, a: 1 }, visible: true }],
    });

    const result = truncateSceneGraph(node);
    expect(result.fills).toBeDefined();
    expect((result.fills as any[])[0].hex).toBe('#FF0000');
  });

  it('should mark invisible nodes', () => {
    const node = mockNode({ id: 'hidden', name: 'Hidden', visible: false });
    const result = truncateSceneGraph(node);
    expect(result.visible).toBe(false);
  });

  it('should handle nodes with no children gracefully', () => {
    const node = mockNode({ id: 'solo', name: 'Solo' });
    const result = truncateSceneGraph(node);
    expect(result.children).toBeUndefined();
    expect(result._truncated).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// buildSystemPrompt
// ---------------------------------------------------------------------------

describe('buildSystemPrompt', () => {
  it('should include all requested categories', () => {
    const cats: IssueCategory[] = ['SPACING', 'ALIGNMENT', 'TYPOGRAPHY'];
    const prompt = buildSystemPrompt(cats);

    expect(prompt).toContain('SPACING');
    expect(prompt).toContain('ALIGNMENT');
    expect(prompt).toContain('TYPOGRAPHY');
    expect(prompt).not.toContain('VISUAL_HIERARCHY');
  });

  it('should include scoring guidelines', () => {
    const prompt = buildSystemPrompt(['SPACING']);
    expect(prompt).toContain('SCORING GUIDELINES');
    expect(prompt).toContain('90-100');
    expect(prompt).toContain('0-39');
  });

  it('should include JSON response schema', () => {
    const prompt = buildSystemPrompt(['SPACING']);
    expect(prompt).toContain('"overallScore"');
    expect(prompt).toContain('"categoryScores"');
    expect(prompt).toContain('"issues"');
    expect(prompt).toContain('"summary"');
  });

  it('should include issue guidelines with severity levels', () => {
    const prompt = buildSystemPrompt(['GENERAL_UX']);
    expect(prompt).toContain('CRITICAL');
    expect(prompt).toContain('WARNING');
    expect(prompt).toContain('INFO');
    expect(prompt).toContain('MAXIMUM of 15 issues');
  });

  it('should include all 8 categories when all are requested', () => {
    const allCats: IssueCategory[] = [
      'SPACING',
      'ALIGNMENT',
      'TYPOGRAPHY',
      'COLOR_ACCESSIBILITY',
      'VISUAL_HIERARCHY',
      'LAYOUT_QUALITY',
      'COMPONENT_CONSISTENCY',
      'GENERAL_UX',
    ];
    const prompt = buildSystemPrompt(allCats);
    for (const cat of allCats) {
      expect(prompt).toContain(cat);
    }
  });

  it('should include language requirement for non-English', () => {
    const prompt = buildSystemPrompt(['SPACING'], 'ru');
    expect(prompt).toContain('LANGUAGE REQUIREMENT');
    expect(prompt).toContain('Russian');
  });

  it('should not include language requirement for English', () => {
    const prompt = buildSystemPrompt(['SPACING'], 'en');
    expect(prompt).not.toContain('LANGUAGE REQUIREMENT');
  });

  it('should include industry context for SaaS', () => {
    const prompt = buildSystemPrompt(['SPACING'], undefined, 'saas');
    expect(prompt).toContain('INDUSTRY CONTEXT');
    expect(prompt).toContain('SaaS');
    expect(prompt).toContain('information density');
  });

  it('should include industry context for ecommerce', () => {
    const prompt = buildSystemPrompt(['SPACING'], undefined, 'ecommerce');
    expect(prompt).toContain('E-commerce');
    expect(prompt).toContain('Trust signals');
  });

  it('should include industry context for mobile', () => {
    const prompt = buildSystemPrompt(['SPACING'], undefined, 'mobile');
    expect(prompt).toContain('Mobile Application');
    expect(prompt).toContain('44x44px');
  });

  it('should include industry context for fintech', () => {
    const prompt = buildSystemPrompt(['SPACING'], undefined, 'fintech');
    expect(prompt).toContain('Financial Services');
    expect(prompt).toContain('currency');
  });

  it('should include industry context for healthcare', () => {
    const prompt = buildSystemPrompt(['SPACING'], undefined, 'healthcare');
    expect(prompt).toContain('Healthcare');
    expect(prompt).toContain('WCAG AAA');
  });

  it('should not include industry context for general', () => {
    const prompt = buildSystemPrompt(['SPACING'], undefined, 'general');
    expect(prompt).not.toContain('INDUSTRY CONTEXT');
  });

  it('should combine language and industry', () => {
    const prompt = buildSystemPrompt(['SPACING'], 'de', 'fintech');
    expect(prompt).toContain('LANGUAGE REQUIREMENT');
    expect(prompt).toContain('German');
    expect(prompt).toContain('Financial Services');
  });

  it('should include design tokens section when provided', () => {
    const prompt = buildSystemPrompt(['SPACING'], undefined, undefined, {
      spacingScale: [4, 8, 16, 24],
      allowedFonts: ['Inter', 'Roboto'],
      maxColors: 6,
    });
    expect(prompt).toContain('DESIGN SYSTEM COMPLIANCE');
    expect(prompt).toContain('4, 8, 16, 24');
    expect(prompt).toContain('Inter, Roboto');
    expect(prompt).toContain('6 unique colors');
  });

  it('should include primary colors in design tokens', () => {
    const prompt = buildSystemPrompt(['SPACING'], undefined, undefined, {
      primaryColors: ['#FF0000', '#0000FF'],
      minBodyFontSize: 16,
    });
    expect(prompt).toContain('#FF0000, #0000FF');
    expect(prompt).toContain('16px');
  });

  it('should include custom rules in design tokens', () => {
    const prompt = buildSystemPrompt(['SPACING'], undefined, undefined, {
      customRules: ['All buttons must have 12px border radius', 'Icons must be 24x24px'],
    });
    expect(prompt).toContain('Custom rules');
    expect(prompt).toContain('12px border radius');
    expect(prompt).toContain('24x24px');
  });

  it('should not include design tokens section when null', () => {
    const prompt = buildSystemPrompt(['SPACING'], undefined, undefined, null);
    expect(prompt).not.toContain('DESIGN SYSTEM COMPLIANCE');
  });

  it('should combine industry, language, and design tokens', () => {
    const prompt = buildSystemPrompt(['SPACING'], 'ja', 'mobile', {
      spacingScale: [8, 16],
      allowedFonts: ['Noto Sans'],
    });
    expect(prompt).toContain('LANGUAGE REQUIREMENT');
    expect(prompt).toContain('Japanese');
    expect(prompt).toContain('Mobile Application');
    expect(prompt).toContain('DESIGN SYSTEM COMPLIANCE');
    expect(prompt).toContain('Noto Sans');
  });
});

// ---------------------------------------------------------------------------
// buildUserMessage
// ---------------------------------------------------------------------------

describe('buildUserMessage', () => {
  function makeMinimalGraph(): SceneGraphData {
    return mockGraph(mockNode({ id: 'root', name: 'Frame' }), {
      typographyInventory: [
        {
          fontFamily: 'Inter',
          fontStyle: 'Regular',
          fontSize: 14,
          fontWeight: 400,
          lineHeight: '20px',
          letterSpacing: 0,
          isFromStyle: false,
          usageCount: 5,
        },
      ],
      colorInventory: [
        {
          hex: '#000000',
          rgba: { r: 0, g: 0, b: 0, a: 1 },
          isFromStyle: false,
          usageCount: 10,
        },
      ],
      spacingInventory: [4, 8, 16],
      componentInventory: [
        {
          componentName: 'Button',
          componentId: 'comp-1',
          instanceCount: 3,
          detachedCount: 0,
          detachedNodeIds: [],
        },
      ],
    });
  }

  it('should return image + text content blocks', () => {
    const result = buildUserMessage({
      sceneGraph: makeMinimalGraph(),
      screenshotBase64: 'iVBORw0KGgo=',
      preCheckIssues: [],
      categories: ['SPACING'],
    });

    expect(result).toHaveLength(2);
    expect(result[0].type).toBe('image');
    expect(result[1].type).toBe('text');
  });

  it('should include screenshot as base64 image', () => {
    const result = buildUserMessage({
      sceneGraph: makeMinimalGraph(),
      screenshotBase64: 'iVBORw0KGgo=',
      preCheckIssues: [],
      categories: ['SPACING'],
    });

    const imageBlock = result[0] as any;
    expect(imageBlock.source.type).toBe('base64');
    expect(imageBlock.source.media_type).toBe('image/png');
    expect(imageBlock.source.data).toBe('iVBORw0KGgo=');
  });

  it('should include typography inventory in text', () => {
    const result = buildUserMessage({
      sceneGraph: makeMinimalGraph(),
      screenshotBase64: 'iVBORw0KGgo=',
      preCheckIssues: [],
      categories: ['TYPOGRAPHY'],
    });

    const text = (result[1] as any).text;
    expect(text).toContain('TYPOGRAPHY INVENTORY');
    expect(text).toContain('Inter Regular 14px');
    expect(text).toContain('used 5x');
  });

  it('should include color inventory in text', () => {
    const result = buildUserMessage({
      sceneGraph: makeMinimalGraph(),
      screenshotBase64: 'iVBORw0KGgo=',
      preCheckIssues: [],
      categories: ['COLOR_ACCESSIBILITY'],
    });

    const text = (result[1] as any).text;
    expect(text).toContain('COLOR INVENTORY');
    expect(text).toContain('#000000');
  });

  it('should include spacing values', () => {
    const result = buildUserMessage({
      sceneGraph: makeMinimalGraph(),
      screenshotBase64: 'iVBORw0KGgo=',
      preCheckIssues: [],
      categories: ['SPACING'],
    });

    const text = (result[1] as any).text;
    expect(text).toContain('SPACING VALUES');
    expect(text).toContain('4, 8, 16');
  });

  it('should include component usage', () => {
    const result = buildUserMessage({
      sceneGraph: makeMinimalGraph(),
      screenshotBase64: 'iVBORw0KGgo=',
      preCheckIssues: [],
      categories: ['COMPONENT_CONSISTENCY'],
    });

    const text = (result[1] as any).text;
    expect(text).toContain('COMPONENT USAGE');
    expect(text).toContain('Button: 3 instances');
  });

  it('should include pre-check issues when provided', () => {
    const result = buildUserMessage({
      sceneGraph: makeMinimalGraph(),
      screenshotBase64: 'iVBORw0KGgo=',
      preCheckIssues: [
        {
          id: 'issue-1',
          category: 'SPACING',
          severity: 'WARNING',
          title: 'Off-grid spacing',
          description: '7px spacing is not on the 4/8px grid',
          affectedNodeIds: ['123'],
          affectedNodeNames: ['Card'],
        },
      ],
      categories: ['SPACING'],
    });

    const text = (result[1] as any).text;
    expect(text).toContain('PRE-CHECK ISSUES ALREADY DETECTED');
    expect(text).toContain('Off-grid spacing');
    expect(text).toContain('7px spacing');
    expect(text).toContain('nodes: Card');
  });

  it('should show "(none)" when no pre-check issues', () => {
    const result = buildUserMessage({
      sceneGraph: makeMinimalGraph(),
      screenshotBase64: 'iVBORw0KGgo=',
      preCheckIssues: [],
      categories: ['SPACING'],
    });

    const text = (result[1] as any).text;
    expect(text).toContain('(none)');
  });

  it('should include categories in review request', () => {
    const result = buildUserMessage({
      sceneGraph: makeMinimalGraph(),
      screenshotBase64: 'iVBORw0KGgo=',
      preCheckIssues: [],
      categories: ['SPACING', 'ALIGNMENT'],
    });

    const text = (result[1] as any).text;
    expect(text).toContain('Categories to review: SPACING, ALIGNMENT');
  });

  it('should include frame size and node count', () => {
    const result = buildUserMessage({
      sceneGraph: makeMinimalGraph(),
      screenshotBase64: 'iVBORw0KGgo=',
      preCheckIssues: [],
      categories: ['SPACING'],
    });

    const text = (result[1] as any).text;
    expect(text).toContain('FRAME SIZE: 1440x900px');
    expect(text).toContain('TOTAL NODES: 1');
  });
});
