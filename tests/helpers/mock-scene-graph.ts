import type { SceneGraphData, SGNode } from '../../src/shared/types';

/** Create a minimal SGNode with overrides */
export function mockNode(overrides: Partial<SGNode> & { id: string; name: string }): SGNode {
  return {
    type: 'FRAME',
    visible: true,
    locked: false,
    bounds: { x: 0, y: 0, width: 100, height: 100 },
    ...overrides,
  };
}

/** Create a minimal SceneGraphData wrapping a root node */
export function mockGraph(
  root: SGNode,
  metadataOverrides: Partial<SceneGraphData['metadata']> = {},
): SceneGraphData {
  return {
    root,
    metadata: {
      totalNodes: 1,
      maxDepth: 0,
      pageSize: { width: 1440, height: 900 },
      colorInventory: [],
      typographyInventory: [],
      spacingInventory: [],
      componentInventory: [],
      ...metadataOverrides,
    },
  };
}

/** Create a frame with auto-layout and specific spacing values */
export function mockAutoLayoutFrame(
  id: string,
  name: string,
  opts: {
    itemSpacing?: number;
    paddingTop?: number;
    paddingRight?: number;
    paddingBottom?: number;
    paddingLeft?: number;
    children?: SGNode[];
  } = {},
): SGNode {
  return mockNode({
    id,
    name,
    type: 'FRAME',
    layout: {
      layoutMode: 'VERTICAL',
      padding: {
        top: opts.paddingTop ?? 0,
        right: opts.paddingRight ?? 0,
        bottom: opts.paddingBottom ?? 0,
        left: opts.paddingLeft ?? 0,
      },
      itemSpacing: opts.itemSpacing ?? 0,
      counterAxisSpacing: null,
      primaryAxisSizingMode: 'AUTO',
      counterAxisSizingMode: 'AUTO',
      primaryAxisAlignItems: 'MIN',
      counterAxisAlignItems: 'MIN',
      layoutWrap: 'NO_WRAP',
    },
    children: opts.children,
  });
}

/** Create a text node */
export function mockTextNode(
  id: string,
  name: string,
  opts: {
    fontSize?: number;
    fontWeight?: number;
    fontFamily?: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    fillHex?: string;
    fillR?: number;
    fillG?: number;
    fillB?: number;
  } = {},
): SGNode {
  return mockNode({
    id,
    name,
    type: 'TEXT',
    bounds: {
      x: opts.x ?? 0,
      y: opts.y ?? 0,
      width: opts.width ?? 200,
      height: opts.height ?? 24,
    },
    text: {
      characters: name,
      fontFamily: opts.fontFamily ?? 'Inter',
      fontStyle: 'Regular',
      fontSize: opts.fontSize ?? 14,
      fontWeight: opts.fontWeight ?? 400,
      lineHeightPx: null,
      lineHeightPercent: null,
      letterSpacing: 0,
      textAlignHorizontal: 'LEFT',
      textAlignVertical: 'TOP',
      textDecoration: 'NONE',
    },
    fills: opts.fillHex
      ? [
          {
            type: 'SOLID',
            hex: opts.fillHex,
            rgba: {
              r: opts.fillR ?? 0,
              g: opts.fillG ?? 0,
              b: opts.fillB ?? 0,
              a: 1,
            },
            visible: true,
          },
        ]
      : undefined,
  });
}
