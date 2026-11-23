import type { NodeAction, NodeDefinition } from '../domain/types';
import type { JudgeQuestion, RuntimeTask } from './types';

export interface LlmGenerateInput {
  task: RuntimeTask;
  node: NodeDefinition;
  prompt: string;
}

export interface LlmJudgeInput {
  task: RuntimeTask;
  node: NodeDefinition;
  action: NodeAction;
  artifact: string;
  questions: JudgeQuestion[];
  /** Optional typed answers from Intent, used only as hints. */
  hints?: unknown;
}

export interface LlmDecision {
  passed: boolean;
  needsHuman?: boolean;
  reasons: string[];
  answers?: unknown[];
}

export interface LlmService {
  generate(input: LlmGenerateInput): Promise<string>;
  judgeJson(input: LlmJudgeInput): Promise<LlmDecision>;
}

export interface MockBehavior {
  /** key: `${taskId}:${nodeId}/${action}`; remaining rejections. */
  reject?: Record<string, number>;
  /** key: `${taskId}:${nodeId}/${action}`; remaining needs-human results. */
  needsHuman?: Record<string, number>;
  /** key: `${taskId}:${nodeId}/do`; remaining empty generations (hard gate demo). */
  emptyGenerate?: Record<string, number>;
  /** key: `${taskId}:${nodeId}/do`; remaining thrown generations (retry demo). */
  failGenerate?: Record<string, number>;
}

/**
 * Fake LLM used by the mock and tests.
 *
 * Real integration:
 * - generate(): call the configured LLM with the node prompt; return the artifact text.
 * - judgeJson(): call the LLM with a JSON schema / rubric; return { passed, reasons }.
 *   This is the authoritative soft gate. Intent is optional and only supplies hints.
 */
export function createMockLlm(behavior: MockBehavior = {}): LlmService {
  const take = (map: Record<string, number> | undefined, key: string): boolean => {
    const remaining = map?.[key] ?? 0;
    if (remaining <= 0) return false;
    map![key] = remaining - 1;
    return true;
  };

  return {
    async generate(input) {
      const key = `${input.task.id}:${input.node.id}/do`;
      if (take(behavior.failGenerate, key)) {
        throw new Error(`mock LLM generation failed at ${key}`);
      }
      if (take(behavior.emptyGenerate, key)) return '';
      return generateArtifact(input.task, input.node);
    },

    async judgeJson(input) {
      const key = `${input.task.id}:${input.node.id}/${input.action}`;
      if (take(behavior.needsHuman, key)) {
        return {
          passed: false,
          needsHuman: true,
          reasons: [`mock LLM requests human judgment at ${key}`],
        };
      }
      if (take(behavior.reject, key)) {
        return {
          passed: false,
          reasons: [`mock LLM rejected ${input.node.id}/${input.action}`],
        };
      }
      return { passed: true, reasons: [], answers: [] };
    },
  };
}

function generateArtifact(task: RuntimeTask, node: NodeDefinition): string {
  if (node.id === 'product') {
    return [
      `# ${task.title}`,
      '',
      '## 背景',
      task.description || '（无描述）',
      '',
      '## 目标',
      '- 完成需求描述中的目标。',
      '',
      '## 范围',
      '- 仅覆盖当前需求。',
      '',
      '## 验收标准',
      '- 需求目标可验证；',
      '- 无范围外改动。',
      '',
    ].join('\n');
  }

  if (node.id === 'development') {
    return JSON.stringify({
      result: 'passed',
      changedFiles: ['src/feature.ts'],
      noChange: false,
      summary: `实现 ${task.title}`,
    }, null, 2);
  }

  return [
    `# ${task.title} 测试报告`,
    '',
    '## 测试范围',
    '- 需求主路径与验收标准。',
    '',
    '## 用例',
    '- 正常路径：通过；',
    '- 边界路径：通过。',
    '',
    '## 结论',
    'passed',
    '',
  ].join('\n');
}
