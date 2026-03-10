import type { Issue } from '@shared/types';
import { ANNOTATION_FRAME_NAME, ANNOTATION_PLUGIN_DATA_KEY } from '@shared/constants';
import { createHighlightRect, createBadge, createCallout } from './shapes';

export async function createAnnotations(targetFrame: FrameNode, issues: Issue[]): Promise<number> {
  clearAnnotations(targetFrame);

  const annotationFrame = figma.createFrame();
  annotationFrame.name = ANNOTATION_FRAME_NAME;
  annotationFrame.setPluginData(ANNOTATION_PLUGIN_DATA_KEY, targetFrame.id);
  annotationFrame.locked = true;
  annotationFrame.fills = [];
  annotationFrame.clipsContent = false;

  const bbox = targetFrame.absoluteBoundingBox;
  if (bbox) {
    annotationFrame.x = bbox.x;
    annotationFrame.y = bbox.y;
    annotationFrame.resize(bbox.width, bbox.height);
  }

  let count = 0;

  for (const issue of issues) {
    if (!issue.affectedNodeIds?.length) continue;

    for (const nodeId of issue.affectedNodeIds) {
      const targetNode = figma.getNodeById(nodeId) as SceneNode | null;
      if (!targetNode || !('absoluteBoundingBox' in targetNode)) continue;

      const highlight = createHighlightRect(targetNode, targetFrame, issue.severity);
      annotationFrame.appendChild(highlight);

      const badge = await createBadge(count + 1, targetNode, targetFrame, issue.severity);
      annotationFrame.appendChild(badge);

      const callout = await createCallout(count + 1, issue, targetNode, targetFrame);
      annotationFrame.appendChild(callout);

      count++;
    }
  }

  return count;
}

export function clearAnnotations(targetFrame: FrameNode): void {
  const page = figma.currentPage;
  const existing = page.findAll(
    (node) =>
      node.name === ANNOTATION_FRAME_NAME &&
      node.getPluginData(ANNOTATION_PLUGIN_DATA_KEY) === targetFrame.id,
  );
  for (const node of existing) {
    node.remove();
  }
}
