import type {
  SceneGraphData,
  SGNode,
  SGNodeType,
  FillInfo,
  StrokeInfo,
  EffectInfo,
  TextInfo,
  LayoutInfo,
  ComponentInfo,
  ColorEntry,
  TypographyEntry,
  ComponentEntry,
} from '@shared/types';
import { MAX_TREE_DEPTH } from '@shared/constants';

// --- Color helpers ---

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function colorKey(r: number, g: number, b: number, a: number): string {
  return `${rgbToHex(r, g, b)}-${a.toFixed(2)}`;
}

function typoKey(family: string, style: string, size: number, weight: number): string {
  return `${family}|${style}|${size}|${weight}`;
}

// --- Extraction ---

export function extractSceneGraph(frame: FrameNode): SceneGraphData {
  const colorMap = new Map<string, ColorEntry>();
  const typoMap = new Map<string, TypographyEntry>();
  const spacingSet = new Set<number>();
  const componentMap = new Map<string, ComponentEntry>();
  let totalNodes = 0;
  let maxDepth = 0;

  function extractFills(fills: readonly Paint[], nodeId: string): FillInfo[] {
    const result: FillInfo[] = [];
    for (const fill of fills) {
      if (fill.type === 'SOLID') {
        const { r, g, b } = fill.color;
        const a = fill.opacity ?? 1;
        const hex = rgbToHex(r, g, b);
        const key = colorKey(r, g, b, a);

        const existing = colorMap.get(key);
        if (existing) {
          existing.usageCount++;
          existing.nodeIds.push(nodeId);
        } else {
          colorMap.set(key, {
            hex,
            rgba: { r, g, b, a },
            usageCount: 1,
            nodeIds: [nodeId],
            isFromStyle: false,
          });
        }

        result.push({ type: 'SOLID', hex, rgba: { r, g, b, a }, visible: fill.visible !== false });
      } else if (
        fill.type === 'GRADIENT_LINEAR' ||
        fill.type === 'GRADIENT_RADIAL' ||
        fill.type === 'GRADIENT_ANGULAR' ||
        fill.type === 'GRADIENT_DIAMOND'
      ) {
        result.push({ type: 'GRADIENT', visible: fill.visible !== false });
      } else if (fill.type === 'IMAGE') {
        result.push({ type: 'IMAGE', visible: fill.visible !== false });
      }
    }
    return result;
  }

  function extractStrokes(strokes: readonly Paint[], weight: number): StrokeInfo[] {
    const result: StrokeInfo[] = [];
    for (const stroke of strokes) {
      if (stroke.type === 'SOLID') {
        const { r, g, b } = stroke.color;
        const a = stroke.opacity ?? 1;
        result.push({
          hex: rgbToHex(r, g, b),
          rgba: { r, g, b, a },
          weight,
          visible: stroke.visible !== false,
        });
      } else {
        result.push({ weight, visible: stroke.visible !== false });
      }
    }
    return result;
  }

  function extractText(node: TextNode): TextInfo | null {
    const fontName = node.fontName;
    if (fontName === figma.mixed) {
      // Use first character's style as representative
      return {
        characters: node.characters,
        fontFamily: 'mixed',
        fontStyle: 'mixed',
        fontSize: typeof node.fontSize === 'number' ? node.fontSize : 0,
        fontWeight: typeof node.fontWeight === 'number' ? node.fontWeight : 400,
        lineHeightPx: null,
        lineHeightPercent: null,
        letterSpacing: 0,
        textAlignHorizontal: node.textAlignHorizontal,
        textAlignVertical: node.textAlignVertical,
        textDecoration: typeof node.textDecoration === 'string' ? node.textDecoration : 'NONE',
      };
    }

    const fontSize = typeof node.fontSize === 'number' ? node.fontSize : 0;
    const fontWeight = typeof node.fontWeight === 'number' ? node.fontWeight : 400;
    const family = fontName.family;
    const style = fontName.style;

    let lineHeightPx: number | null = null;
    let lineHeightPercent: number | null = null;
    const lh = node.lineHeight;
    if (lh !== figma.mixed) {
      if (lh.unit === 'PIXELS') lineHeightPx = lh.value;
      else if (lh.unit === 'PERCENT') lineHeightPercent = lh.value;
    }

    let letterSpacing = 0;
    const ls = node.letterSpacing;
    if (ls !== figma.mixed && ls.unit === 'PIXELS') {
      letterSpacing = ls.value;
    }

    // Add to typography inventory
    const key = typoKey(family, style, fontSize, fontWeight);
    const lhStr = lineHeightPx
      ? `${lineHeightPx}px`
      : lineHeightPercent
        ? `${lineHeightPercent}%`
        : 'auto';

    const existing = typoMap.get(key);
    if (existing) {
      existing.usageCount++;
      existing.nodeIds.push(node.id);
    } else {
      typoMap.set(key, {
        fontFamily: family,
        fontStyle: style,
        fontSize,
        fontWeight,
        lineHeight: lhStr,
        usageCount: 1,
        nodeIds: [node.id],
        isFromStyle: node.textStyleId !== '' && node.textStyleId !== figma.mixed,
        styleName: undefined,
      });
    }

    return {
      characters: node.characters,
      fontFamily: family,
      fontStyle: style,
      fontSize,
      fontWeight,
      lineHeightPx,
      lineHeightPercent,
      letterSpacing,
      textAlignHorizontal: node.textAlignHorizontal,
      textAlignVertical: node.textAlignVertical,
      textDecoration: typeof node.textDecoration === 'string' ? node.textDecoration : 'NONE',
    };
  }

  function extractLayout(node: FrameNode): LayoutInfo | null {
    if (node.layoutMode === 'NONE') return null;

    const info: LayoutInfo = {
      layoutMode: node.layoutMode as 'HORIZONTAL' | 'VERTICAL',
      padding: {
        top: node.paddingTop,
        right: node.paddingRight,
        bottom: node.paddingBottom,
        left: node.paddingLeft,
      },
      itemSpacing: node.itemSpacing,
      counterAxisSpacing: 'counterAxisSpacing' in node ? (node.counterAxisSpacing as number) : null,
      primaryAxisSizingMode: node.primaryAxisSizingMode,
      counterAxisSizingMode: node.counterAxisSizingMode,
      primaryAxisAlignItems: node.primaryAxisAlignItems,
      counterAxisAlignItems: node.counterAxisAlignItems,
      layoutWrap: 'layoutWrap' in node ? String(node.layoutWrap) : 'NO_WRAP',
    };

    // Collect spacing values
    spacingSet.add(node.itemSpacing);
    spacingSet.add(node.paddingTop);
    spacingSet.add(node.paddingRight);
    spacingSet.add(node.paddingBottom);
    spacingSet.add(node.paddingLeft);

    return info;
  }

  function extractComponent(node: InstanceNode): ComponentInfo {
    const mainComponent = node.mainComponent;
    const entry: ComponentInfo = {
      isInstance: true,
      mainComponentName: mainComponent?.name ?? null,
      mainComponentId: mainComponent?.id ?? null,
      overriddenProperties: [],
    };

    // Track in inventory
    if (mainComponent) {
      const existing = componentMap.get(mainComponent.id);
      if (existing) {
        existing.instanceCount++;
      } else {
        componentMap.set(mainComponent.id, {
          componentId: mainComponent.id,
          componentName: mainComponent.name,
          instanceCount: 1,
          detachedCount: 0,
          detachedNodeIds: [],
        });
      }
    }

    return entry;
  }

  function walkNode(node: SceneNode, depth: number): SGNode | null {
    if (!node.visible) return null;
    totalNodes++;
    maxDepth = Math.max(maxDepth, depth);

    const bounds = node.absoluteBoundingBox
      ? {
          x: node.absoluteBoundingBox.x,
          y: node.absoluteBoundingBox.y,
          width: node.absoluteBoundingBox.width,
          height: node.absoluteBoundingBox.height,
        }
      : { x: node.x, y: node.y, width: node.width, height: node.height };

    const sgNode: SGNode = {
      id: node.id,
      name: node.name,
      type: node.type as SGNodeType,
      visible: true,
      locked: node.locked,
      bounds,
    };

    // Opacity
    if ('opacity' in node && node.opacity < 1) {
      sgNode.opacity = node.opacity;
    }

    // Corner radius
    if ('cornerRadius' in node) {
      const cr = node.cornerRadius;
      if (cr !== figma.mixed && cr > 0) {
        sgNode.cornerRadius = cr;
      } else if (cr === figma.mixed) {
        const rNode = node as unknown as Record<string, number>;
        sgNode.cornerRadius = [
          rNode.topLeftRadius ?? 0,
          rNode.topRightRadius ?? 0,
          rNode.bottomRightRadius ?? 0,
          rNode.bottomLeftRadius ?? 0,
        ];
      }
    }

    // Fills
    if ('fills' in node && Array.isArray(node.fills)) {
      const fills = extractFills(node.fills as readonly Paint[], node.id);
      if (fills.length > 0) sgNode.fills = fills;
    }

    // Strokes
    if ('strokes' in node && Array.isArray(node.strokes) && (node.strokes as Paint[]).length > 0) {
      const weight = 'strokeWeight' in node ? (node.strokeWeight as number) : 1;
      sgNode.strokes = extractStrokes(node.strokes as readonly Paint[], weight);
    }

    // Effects
    if ('effects' in node && Array.isArray(node.effects) && (node.effects as Effect[]).length > 0) {
      sgNode.effects = (node.effects as Effect[]).map((e) => ({
        type: e.type as EffectInfo['type'],
        visible: e.visible,
      }));
    }

    // Text
    if (node.type === 'TEXT') {
      sgNode.text = extractText(node as TextNode) ?? undefined;
    }

    // Layout (auto-layout frames)
    if (node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'INSTANCE') {
      const layout = extractLayout(node as FrameNode);
      if (layout) sgNode.layout = layout;

      // Constraints for non-auto-layout children
      if ('constraints' in node) {
        sgNode.constraints = {
          horizontal: (node as FrameNode).constraints.horizontal,
          vertical: (node as FrameNode).constraints.vertical,
        };
      }
    }

    // Component instance
    if (node.type === 'INSTANCE') {
      sgNode.component = extractComponent(node as InstanceNode);
    }

    // Children
    if ('children' in node && depth < MAX_TREE_DEPTH) {
      const children: SGNode[] = [];
      for (const child of node.children) {
        const sgChild = walkNode(child as SceneNode, depth + 1);
        if (sgChild) children.push(sgChild);
      }
      if (children.length > 0) sgNode.children = children;
    }

    return sgNode;
  }

  const root = walkNode(frame, 0)!;

  return {
    root,
    metadata: {
      totalNodes,
      maxDepth,
      pageSize: { width: frame.width, height: frame.height },
      colorInventory: Array.from(colorMap.values()).sort((a, b) => b.usageCount - a.usageCount),
      typographyInventory: Array.from(typoMap.values()).sort((a, b) => b.usageCount - a.usageCount),
      spacingInventory: Array.from(spacingSet).sort((a, b) => a - b),
      componentInventory: Array.from(componentMap.values()),
    },
  };
}
