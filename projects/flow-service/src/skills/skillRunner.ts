import type { SkillRunInput, SkillRunResult } from '../domain/types';

export interface SkillRunner {
  run(input: SkillRunInput): Promise<SkillRunResult>;
}

/**
 * 默认执行器：只做占位通过，用于本地示例和测试。
 * 接入真实 AI 时实现同一接口，调用 Agent/Workspace 或外部 Skill 服务。
 */
export function createPassingSkillRunner(): SkillRunner {
  return {
    async run(input: SkillRunInput): Promise<SkillRunResult> {
      return {
        result: 'passed',
        summary: `${input.node.id}/${input.action} 通过（示例执行器）`,
        outputs: {
          nodeId: input.node.id,
          action: input.action,
        },
        evidence: [],
      };
    },
  };
}

/**
 * 按脚本返回结果，方便测试返工、阻断和人工介入路径。
 */
export function createScriptedSkillRunner(
  script: ReadonlyArray<SkillRunResult | ((input: SkillRunInput) => SkillRunResult | Promise<SkillRunResult>)>,
): SkillRunner {
  let index = 0;
  return {
    async run(input: SkillRunInput): Promise<SkillRunResult> {
      const step = script[index];
      if (!step) throw new Error('scripted skill runner exhausted');
      index += 1;
      return typeof step === 'function' ? step(input) : step;
    },
  };
}
