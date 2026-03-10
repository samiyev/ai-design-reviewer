import { describe, it, expect } from 'vitest';
import { computeContentHash } from '../../backend/src/services/cache';

describe('Cache: computeContentHash', () => {
  const sampleSceneGraph = {
    root: {
      id: '1:2',
      name: 'Frame',
      type: 'FRAME',
      children: [{ id: '3:4', name: 'Text', type: 'TEXT', text: 'Hello' }],
    },
    metadata: {
      totalNodes: 2,
    },
  };
  const sampleScreenshot = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYA' + 'A'.repeat(200);

  it('should return a 64-char hex string (SHA-256)', () => {
    const hash = computeContentHash(sampleSceneGraph, sampleScreenshot);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('should return the same hash for identical inputs', () => {
    const h1 = computeContentHash(sampleSceneGraph, sampleScreenshot);
    const h2 = computeContentHash(sampleSceneGraph, sampleScreenshot);
    expect(h1).toBe(h2);
  });

  it('should return different hash when scene graph changes', () => {
    const h1 = computeContentHash(sampleSceneGraph, sampleScreenshot);
    const modified = {
      ...sampleSceneGraph,
      root: { ...sampleSceneGraph.root, name: 'Frame Modified' },
    };
    const h2 = computeContentHash(modified, sampleScreenshot);
    expect(h1).not.toBe(h2);
  });

  it('should return different hash when screenshot changes', () => {
    const h1 = computeContentHash(sampleSceneGraph, sampleScreenshot);
    const h2 = computeContentHash(sampleSceneGraph, 'differentBase64' + 'B'.repeat(200));
    expect(h1).not.toBe(h2);
  });

  it('should handle empty scene graph', () => {
    const hash = computeContentHash({}, '');
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('should be deterministic for complex nested objects', () => {
    const complex = {
      root: {
        id: '0:1',
        children: Array.from({ length: 50 }, (_, i) => ({
          id: `${i}:0`,
          name: `Node ${i}`,
          type: 'FRAME',
          bounds: { x: i * 10, y: 0, width: 100, height: 100 },
        })),
      },
    };
    const h1 = computeContentHash(complex, sampleScreenshot);
    const h2 = computeContentHash(complex, sampleScreenshot);
    expect(h1).toBe(h2);
  });
});
