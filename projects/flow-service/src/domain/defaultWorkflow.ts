import type { WorkflowDefinition } from './types';

/**
 * 示例工作流：产品 → 研发 → 测试 → 人工归档。
 * 每个阶段是一个节点，in/do/out 分别映射物料库的 pm-* / dev-* / test-* Skill。
 */
export const DEFAULT_WORKFLOW: WorkflowDefinition = {
  id: 'default',
  name: '产品 → 研发 → 测试 → 归档',
  nodes: [
    {
      id: 'product',
      title: '产品',
      kind: 'work',
      inSkill: 'pm-in',
      doSkill: 'pm-do',
      outSkill: 'pm-out',
    },
    {
      id: 'development',
      title: '研发',
      kind: 'work',
      inSkill: 'dev-in',
      doSkill: 'dev-do',
      outSkill: 'dev-out',
    },
    {
      id: 'test',
      title: '测试',
      kind: 'work',
      inSkill: 'test-in',
      doSkill: 'test-do',
      outSkill: 'test-out',
    },
    {
      id: 'archive',
      title: '归档',
      kind: 'manual',
    },
  ],
};

export function findNode(definition: WorkflowDefinition, nodeId: string) {
  return definition.nodes.find((node) => node.id === nodeId);
}

export function nextNode(definition: WorkflowDefinition, nodeId: string) {
  const index = definition.nodes.findIndex((node) => node.id === nodeId);
  return index >= 0 ? definition.nodes[index + 1] : undefined;
}
