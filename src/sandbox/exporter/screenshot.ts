import { SCREENSHOT_FORMAT, SCREENSHOT_MAX_WIDTH } from '@shared/constants';

export async function exportScreenshot(node: SceneNode): Promise<Uint8Array> {
  return node.exportAsync({
    format: SCREENSHOT_FORMAT,
    constraint: {
      type: 'WIDTH',
      value: Math.min(node.width * 2, SCREENSHOT_MAX_WIDTH),
    },
  });
}
