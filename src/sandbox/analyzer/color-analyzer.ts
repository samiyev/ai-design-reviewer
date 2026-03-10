import type { SceneGraphData, Issue, SGNode } from '@shared/types';
import {
  WCAG_AA_NORMAL,
  WCAG_AA_LARGE,
  LARGE_TEXT_SIZE,
  LARGE_TEXT_BOLD_SIZE,
  BOLD_WEIGHT_THRESHOLD,
} from '@shared/constants';
import { generateIssueId, walkAllNodes } from '@shared/utils';

// --- WCAG Contrast Ratio Calculation ---

function sRGBtoLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * sRGBtoLinear(r) + 0.7152 * sRGBtoLinear(g) + 0.0722 * sRGBtoLinear(b);
}

function contrastRatio(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function isLargeText(fontSize: number, fontWeight: number): boolean {
  if (fontSize >= LARGE_TEXT_SIZE) return true;
  if (fontSize >= LARGE_TEXT_BOLD_SIZE && fontWeight >= BOLD_WEIGHT_THRESHOLD) return true;
  return false;
}

export function analyzeColors(graph: SceneGraphData): Issue[] {
  const issues: Issue[] = [];
  const { colorInventory } = graph.metadata;

  // Check for too many unique colors
  const distinctColors = colorInventory.filter((c) => c.rgba.a >= 0.5);
  if (distinctColors.length > 15) {
    issues.push({
      id: generateIssueId(),
      category: 'COLOR_ACCESSIBILITY',
      severity: 'INFO',
      title: `Many unique colors (${distinctColors.length})`,
      description: `This frame uses ${distinctColors.length} distinct colors. A focused palette typically has 5-8 primary colors.`,
      suggestion: `Review color usage and consolidate similar colors. Consider using Figma color styles for consistency.`,
      affectedNodeIds: [],
      affectedNodeNames: [],
    });
  }

  // Check colors not using Figma styles
  const unstyledColors = colorInventory.filter((c) => !c.isFromStyle && c.usageCount >= 3);
  if (unstyledColors.length > 3) {
    issues.push({
      id: generateIssueId(),
      category: 'COLOR_ACCESSIBILITY',
      severity: 'INFO',
      title: `${unstyledColors.length} frequently used colors without styles`,
      description: `${unstyledColors.length} colors are used 3+ times but not linked to Figma color styles, making palette management harder.`,
      suggestion: `Create Figma color styles for these frequently used colors.`,
      affectedNodeIds: unstyledColors.flatMap((c) => c.nodeIds.slice(0, 1)),
      affectedNodeNames: [],
    });
  }

  // Check text-on-background contrast ratios
  // Walk tree to find TEXT nodes and their parent fills
  walkAllNodes(graph.root, (node) => {
    if (!node.text || !node.fills || node.fills.length === 0) return;

    const textFill = node.fills.find((f) => f.type === 'SOLID' && f.visible && f.rgba);
    if (!textFill?.rgba) return;

    // Try to find parent with a background fill
    // We look at the nearest parent that has a solid fill
    const parentBg = findParentBackground(graph.root, node.id);
    if (!parentBg) return;

    const fgLum = relativeLuminance(textFill.rgba.r, textFill.rgba.g, textFill.rgba.b);
    const bgLum = relativeLuminance(parentBg.r, parentBg.g, parentBg.b);
    const ratio = contrastRatio(fgLum, bgLum);

    const large = node.text.fontSize > 0 && isLargeText(node.text.fontSize, node.text.fontWeight);
    const threshold = large ? WCAG_AA_LARGE : WCAG_AA_NORMAL;

    if (ratio < threshold) {
      issues.push({
        id: generateIssueId(),
        category: 'COLOR_ACCESSIBILITY',
        severity: ratio < 2.5 ? 'CRITICAL' : 'WARNING',
        title: `Low contrast: ${ratio.toFixed(1)}:1`,
        description: `"${node.name}" has a contrast ratio of ${ratio.toFixed(1)}:1 (minimum ${threshold}:1 for WCAG AA${large ? ' large text' : ''}).`,
        suggestion: `Increase contrast by darkening the text or lightening the background. Target at least ${threshold}:1.`,
        affectedNodeIds: [node.id],
        affectedNodeNames: [node.name],
        location: { description: node.name, approximateBounds: node.bounds },
      });
    }
  });

  return issues;
}

// Simple parent background finder: walks up looking for solid fills
function findParentBackground(
  root: SGNode,
  targetId: string,
): { r: number; g: number; b: number } | null {
  const path: SGNode[] = [];
  findPath(root, targetId, path);

  // Walk from parent to root, find first node with a solid fill
  for (let i = path.length - 2; i >= 0; i--) {
    const node = path[i];
    if (node.fills) {
      const solidFill = node.fills.find((f) => f.type === 'SOLID' && f.visible && f.rgba);
      if (solidFill?.rgba) {
        return { r: solidFill.rgba.r, g: solidFill.rgba.g, b: solidFill.rgba.b };
      }
    }
  }

  return null;
}

function findPath(node: SGNode, targetId: string, path: SGNode[]): boolean {
  path.push(node);
  if (node.id === targetId) return true;
  if (node.children) {
    for (const child of node.children) {
      if (findPath(child, targetId, path)) return true;
    }
  }
  path.pop();
  return false;
}
