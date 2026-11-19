import type { NodeAction, NodeDefinition } from '../domain/types';
import { DEFAULT_WORKFLOW } from '../domain/defaultWorkflow';
import type { ArtifactSpec } from './artifacts';
import { hardCheckArtifact, readArtifact, writeArtifact } from './artifacts';
import type { IntentService } from './intent';
import type { LlmService } from './llm';
import type { RunLogger } from './logger';
import { softJudge } from './gates';
import { SkillRegistry } from './registry';
import type {
  CordisPluginContext,
  JudgeQuestion,
  RuntimeResult,
  RuntimeSkillInput,
  RuntimeSkillResult,
} from './types';

export interface NodeRuntimeSpec {
  node: NodeDefinition;
  artifact: ArtifactSpec;
  upstream: string[];
  questions: JudgeQuestion[];
  useIntent: boolean;
}

export interface NodeRuntimeDeps {
  llm: LlmService;
  intent: IntentService;
  logger: RunLogger;
}

export const RUNTIME_NODES = DEFAULT_WORKFLOW.nodes.filter((node) => node.kind === 'work');
export const RUNTIME_NODE_BY_ID = new Map(RUNTIME_NODES.map((node) => [node.id, node]));

export function createDefaultNodeSpecs(): NodeRuntimeSpec[] {
  return [
    {
      node: requireNode('prd'),
      artifact: {
        path: 'artifacts/prd.md',
        format: 'markdown',
        requiredSections: ['## 背景', '## 目标', '## 范围', '## 验收标准'],
      },
      upstream: [],
      questions: [
        { type: 'predicate', name: 'requirement_clear', instructions: '需求描述是否足够启动？' },
        { type: 'score', name: 'acceptance_testable', instructions: '验收标准是否可测试？' },
      ],
      useIntent: true,
    },
    {
      node: requireNode('development'),
      artifact: {
        path: 'artifacts/development-handoff.json',
        format: 'json',
        requiredKeys: ['result', 'changedFiles', 'noChange'],
      },
      upstream: ['artifacts/prd.md'],
      questions: [
        { type: 'predicate', name: 'covers_prd', instructions: '变更是否覆盖 PRD 范围？' },
        { type: 'predicate', name: 'no_scope_drift', instructions: '是否存在范围外改动？' },
      ],
      useIntent: true,
    },
    {
      node: requireNode('testing'),
      artifact: {
        path: 'artifacts/testing-report.md',
        format: 'markdown',
        requiredSections: ['## 测试范围', '## 用例', '## 结论'],
      },
      upstream: ['artifacts/development-handoff.json'],
      questions: [
        { type: 'predicate', name: 'report_closed_loop', instructions: '测试报告是否与验收标准闭环？' },
      ],
      useIntent: false,
    },
  ];
}

export function createRuntimeNodePlugin(spec: NodeRuntimeSpec, deps: NodeRuntimeDeps) {
  return Object.assign((ctx: CordisPluginContext) => {
    const registry = ctx.get('skillRegistry') as SkillRegistry;
    if (!(registry instanceof SkillRegistry)) {
      throw new Error('Cordis service "skillRegistry" is not available');
    }
    for (const action of ['in', 'do', 'out'] as const) {
      const skill = spec.node[`${action}Skill`];
      if (!skill) continue;
      registry.register(skill, (input) => runNodeAction(spec, action, input, deps));
      ctx.effect(() => () => registry.unregister(skill));
    }
  }, { inject: ['skillRegistry'] });
}

async function runNodeAction(
  spec: NodeRuntimeSpec,
  action: NodeAction,
  input: RuntimeSkillInput,
  deps: NodeRuntimeDeps,
): Promise<RuntimeSkillResult> {
  const { task, node } = input;

  if (action === 'in') {
    if (node.id === 'prd') {
      if (!task.description.trim()) {
        return { result: 'needs_human', summary: 'requirement description is empty' };
      }
      const soft = await softJudge(deps.llm, deps.intent, deps.logger, {
        task,
        node,
        action,
        artifact: task.description,
        questions: spec.questions,
        useIntent: spec.useIntent,
      });
      if (soft.needsHuman) return { result: 'needs_human', summary: soft.reasons.join('; ') || 'requirement needs human' };
      return soft.passed
        ? { result: 'passed', summary: 'requirement accepted' }
        : { result: 'rejected', summary: soft.reasons.join('; ') || 'requirement rejected' };
    }

    const missing = spec.upstream.filter((path) => !readArtifact(task, path));
    if (missing.length > 0) {
      return { result: 'rejected', summary: `missing upstream artifact: ${missing.join(', ')}` };
    }
    return { result: 'passed', summary: `upstream artifacts ready for ${node.id}` };
  }

  if (action === 'do') {
    const content = await deps.llm.generate({
      task,
      node,
      prompt: `generate ${node.id} artifact for ${task.title}`,
    });
    writeArtifact(task, spec.artifact.path, content);
    deps.logger.event('artifact.write', {
      taskId: task.id,
      node: node.id,
      path: spec.artifact.path,
      chars: content.length,
    });
    return {
      result: 'passed',
      summary: `generated ${spec.artifact.path}`,
      outputs: { path: spec.artifact.path, chars: content.length },
    };
  }

  const hard = hardCheckArtifact(task, spec.artifact);
  if (!hard.passed) {
    deps.logger.event('artifact.hard.failed', {
      taskId: task.id,
      node: node.id,
      path: spec.artifact.path,
      reason: hard.reason,
    });
    return { result: 'rejected', summary: hard.reason ?? 'artifact hard check failed' };
  }

  const artifact = readArtifact(task, spec.artifact.path) ?? '';
  const soft = await softJudge(deps.llm, deps.intent, deps.logger, {
    task,
    node,
    action,
    artifact,
    questions: spec.questions,
    useIntent: spec.useIntent,
  });
  const result: RuntimeResult = soft.needsHuman ? 'needs_human' : soft.passed ? 'passed' : 'rejected';
  return {
    result,
    summary: soft.reasons.join('; ') || (soft.passed ? `${node.id}/out passed` : `${node.id}/out rejected`),
    outputs: {
      judge: soft.judge,
      intentUsed: soft.intentUsed,
      tokens: soft.tokens,
      path: spec.artifact.path,
    },
  };
}

function requireNode(nodeId: string): NodeDefinition {
  const node = RUNTIME_NODES.find((candidate) => candidate.id === nodeId);
  if (!node) throw new Error(`runtime node not found: ${nodeId}`);
  return node;
}
