import type { NodeAction, NodeDefinition } from '../domain/types';
import type { JudgeQuestion, RuntimeTask } from './types';

export interface IntentJudgeInput {
  task: RuntimeTask;
  node: NodeDefinition;
  action: NodeAction;
  artifact: string;
  questions: JudgeQuestion[];
  maxInputTokens?: number;
}

export interface IntentJudgeResult {
  answers: Array<{
    type: JudgeQuestion['type'];
    name: string;
    probability?: number;
    score?: number;
    choice?: string;
    confidence?: number;
  }>;
}

export interface IntentService {
  judge(input: IntentJudgeInput): Promise<IntentJudgeResult>;
}

/**
 * Fake Intent used by the mock and tests.
 *
 * Real integration:
 * - call the Intent service with typed questions (predicate / choice / score);
 * - the service returns typed answers/probabilities;
 * - this is an optional accelerator for LLM judgment, not a separate gate.
 * - keep the 32K input budget; callers only use Intent when the artifact fits.
 */
export function createMockIntent(): IntentService {
  return {
    async judge(input) {
      return {
        answers: input.questions.map((question) => ({
          type: question.type,
          name: question.name,
          ...(question.type === 'predicate' ? { probability: 0.9, confidence: 0.9 } : {}),
          ...(question.type === 'score' ? { score: 0.9, confidence: 0.9 } : {}),
          ...(question.type === 'choice' ? { choice: question.choices?.[0] ?? 'yes', confidence: 0.9 } : {}),
        })),
      };
    },
  };
}
