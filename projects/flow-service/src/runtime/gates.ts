import type { NodeAction, NodeDefinition } from '../domain/types';
import { RunLogger } from './logger';
import type { IntentService } from './intent';
import type { LlmService } from './llm';
import type { JudgeQuestion, RuntimeTask } from './types';

export interface SoftJudgeInput {
  task: RuntimeTask;
  node: NodeDefinition;
  action: NodeAction;
  artifact: string;
  questions: JudgeQuestion[];
  useIntent?: boolean;
}

export interface SoftJudgeResult {
  passed: boolean;
  needsHuman: boolean;
  reasons: string[];
  judge: 'llm';
  intentUsed: boolean;
  tokens: number;
}

const MAX_INTENT_TOKENS = 32_000;

/**
 * Soft gate: content correctness.
 * LLM is the authoritative judge; Intent is an optional accelerator.
 * If Intent is unavailable or over budget, the LLM still decides.
 */
export async function softJudge(
  llm: LlmService,
  intent: IntentService,
  logger: RunLogger,
  input: SoftJudgeInput,
): Promise<SoftJudgeResult> {
  const tokens = estimateTokens(input.artifact);
  let intentUsed = false;
  let hints: unknown;

  if (input.useIntent && tokens <= MAX_INTENT_TOKENS) {
    try {
      hints = await intent.judge({
        task: input.task,
        node: input.node,
        action: input.action,
        artifact: input.artifact,
        questions: input.questions,
        maxInputTokens: MAX_INTENT_TOKENS,
      });
      intentUsed = true;
      logger.event('artifact.intent.hint', {
        taskId: input.task.id,
        node: input.node.id,
        action: input.action,
        tokens,
      });
    } catch (error) {
      logger.event('artifact.intent.fallback', {
        taskId: input.task.id,
        node: input.node.id,
        action: input.action,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const decision = await llm.judgeJson({
    task: input.task,
    node: input.node,
    action: input.action,
    artifact: input.artifact,
    questions: input.questions,
    ...(hints === undefined ? {} : { hints }),
  });

  const result: SoftJudgeResult = {
    passed: decision.passed,
    needsHuman: decision.needsHuman === true,
    reasons: decision.reasons,
    judge: 'llm',
    intentUsed,
    tokens,
  };
  logger.event('artifact.soft.judge', {
    taskId: input.task.id,
    node: input.node.id,
    action: input.action,
    judge: result.judge,
    intentUsed,
    tokens,
    passed: result.passed,
    needsHuman: result.needsHuman,
    reasons: result.reasons,
  });
  return result;
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 2));
}
