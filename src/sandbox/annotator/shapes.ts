import type { Issue, IssueSeverity } from '@shared/types';

const SEVERITY_COLORS: Record<IssueSeverity, RGB> = {
  CRITICAL: { r: 0.91, g: 0.2, b: 0.2 },
  WARNING: { r: 0.95, g: 0.65, b: 0.15 },
  INFO: { r: 0.2, g: 0.56, b: 0.94 },
};

function getRelativePosition(
  targetNode: SceneNode,
  parentFrame: FrameNode,
): { x: number; y: number } {
  const targetBbox = targetNode.absoluteBoundingBox;
  const parentBbox = parentFrame.absoluteBoundingBox;
  if (!targetBbox || !parentBbox) return { x: 0, y: 0 };
  return {
    x: targetBbox.x - parentBbox.x,
    y: targetBbox.y - parentBbox.y,
  };
}

export function createHighlightRect(
  targetNode: SceneNode,
  parentFrame: FrameNode,
  severity: IssueSeverity,
): RectangleNode {
  const rect = figma.createRectangle();
  const color = SEVERITY_COLORS[severity];
  const pos = getRelativePosition(targetNode, parentFrame);

  rect.x = pos.x - 4;
  rect.y = pos.y - 4;
  rect.resize(targetNode.width + 8, targetNode.height + 8);
  rect.fills = [{ type: 'SOLID', color, opacity: 0.08 }];
  rect.strokes = [{ type: 'SOLID', color }];
  rect.strokeWeight = 2;
  rect.dashPattern = [6, 4];
  rect.cornerRadius = 4;
  rect.name = `Highlight-${severity}`;

  return rect;
}

export async function createBadge(
  number: number,
  targetNode: SceneNode,
  parentFrame: FrameNode,
  severity: IssueSeverity,
): Promise<FrameNode> {
  const badge = figma.createFrame();
  const color = SEVERITY_COLORS[severity];
  const pos = getRelativePosition(targetNode, parentFrame);

  badge.resize(24, 24);
  badge.cornerRadius = 12;
  badge.fills = [{ type: 'SOLID', color }];
  badge.x = pos.x + targetNode.width - 8;
  badge.y = pos.y - 16;

  const text = figma.createText();
  await figma.loadFontAsync({ family: 'Inter', style: 'Bold' });
  text.characters = String(number);
  text.fontSize = 12;
  text.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
  text.textAlignHorizontal = 'CENTER';
  text.textAlignVertical = 'CENTER';
  badge.appendChild(text);
  text.x = (24 - text.width) / 2;
  text.y = (24 - text.height) / 2;

  badge.name = `Badge-${number}`;
  return badge;
}

export async function createCallout(
  number: number,
  issue: Issue,
  targetNode: SceneNode,
  parentFrame: FrameNode,
): Promise<FrameNode> {
  const color = SEVERITY_COLORS[issue.severity];

  await figma.loadFontAsync({ family: 'Inter', style: 'Semi Bold' });
  await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });

  const title = figma.createText();
  title.fontName = { family: 'Inter', style: 'Semi Bold' };
  title.characters = `#${number} ${issue.title}`;
  title.fontSize = 11;
  title.fills = [{ type: 'SOLID', color: { r: 0.13, g: 0.13, b: 0.13 } }];

  const desc = figma.createText();
  desc.fontName = { family: 'Inter', style: 'Regular' };
  desc.characters = issue.suggestion || issue.description;
  desc.fontSize = 10;
  desc.fills = [{ type: 'SOLID', color: { r: 0.4, g: 0.4, b: 0.4 } }];
  desc.resize(220, desc.height);
  desc.textAutoResize = 'HEIGHT';

  const callout = figma.createFrame();
  callout.layoutMode = 'VERTICAL';
  callout.itemSpacing = 4;
  callout.paddingTop = 8;
  callout.paddingBottom = 8;
  callout.paddingLeft = 10;
  callout.paddingRight = 10;
  callout.primaryAxisSizingMode = 'AUTO';
  callout.counterAxisSizingMode = 'AUTO';
  callout.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
  callout.strokes = [{ type: 'SOLID', color, opacity: 0.5 }];
  callout.strokeWeight = 1;
  callout.cornerRadius = 6;
  callout.effects = [
    {
      type: 'DROP_SHADOW',
      color: { r: 0, g: 0, b: 0, a: 0.1 },
      offset: { x: 0, y: 2 },
      radius: 8,
      visible: true,
      blendMode: 'NORMAL',
      spread: 0,
    },
  ];

  callout.appendChild(title);
  callout.appendChild(desc);

  const parentBbox = parentFrame.absoluteBoundingBox;
  callout.x = parentBbox ? parentBbox.width + 40 : parentFrame.width + 40;
  callout.y = (number - 1) * 80;
  callout.name = `Callout-${number}`;

  return callout;
}
