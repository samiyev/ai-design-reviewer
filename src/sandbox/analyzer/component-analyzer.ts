import type { SceneGraphData, Issue } from '@shared/types';
import { generateIssueId } from '@shared/utils';

export function analyzeComponents(graph: SceneGraphData): Issue[] {
  const issues: Issue[] = [];
  const { componentInventory } = graph.metadata;

  // Flag components with high detachment rate
  for (const comp of componentInventory) {
    if (comp.detachedCount > 0) {
      const total = comp.instanceCount + comp.detachedCount;
      const detachedRatio = comp.detachedCount / total;

      if (detachedRatio > 0.3 || comp.detachedCount >= 3) {
        issues.push({
          id: generateIssueId(),
          category: 'COMPONENT_CONSISTENCY',
          severity: detachedRatio > 0.5 ? 'WARNING' : 'INFO',
          title: `"${comp.componentName}" frequently detached`,
          description: `Component "${comp.componentName}" has ${comp.detachedCount} detached instances out of ${total} total. Frequent detachment suggests the component may not cover all needed variations.`,
          suggestion: `Review whether this component needs additional variants or properties to reduce the need for detachment.`,
          affectedNodeIds: comp.detachedNodeIds.slice(0, 5),
          affectedNodeNames: [],
        });
      }
    }
  }

  // Components with only 1 instance (potential over-componentization)
  const singleUse = componentInventory.filter((c) => c.instanceCount === 1);
  if (singleUse.length > 5) {
    issues.push({
      id: generateIssueId(),
      category: 'COMPONENT_CONSISTENCY',
      severity: 'INFO',
      title: `${singleUse.length} single-use components`,
      description: `${singleUse.length} components are used only once in this frame. Single-use components add complexity without reusability benefits.`,
      suggestion: `Review whether these components are needed or can be simplified to regular frames.`,
      affectedNodeIds: [],
      affectedNodeNames: singleUse.map((c) => c.componentName),
    });
  }

  return issues;
}
