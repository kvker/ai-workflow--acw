import { createPublicError } from '../business/publicError';
import { isRecord } from '../types';
import type {
  IntentAnswer,
  IntentAnswerProbability,
  IntentJudgeRequest,
  IntentJudgeResult,
  IntentQuestion,
} from '../contracts/intent';

interface IntentConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
}

interface IntentDependencies {
  config?: IntentConfig;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_QUESTIONS = 50;
const MAX_INPUT_BYTES = 512 * 1024;

function resolveIntentConfig(env: NodeJS.ProcessEnv = process.env): IntentConfig {
  const baseUrl = String(env.INTENT_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = String(env.INTENT_API_KEY || '').trim();
  const model = String(env.INTENT_MODEL || '').trim();
  const configuredTimeout = Number(env.INTENT_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout > 0
    ? configuredTimeout
    : DEFAULT_TIMEOUT_MS;
  return { baseUrl, apiKey, model, timeoutMs };
}

async function judgeIntent(
  input: IntentJudgeRequest,
  dependencies: IntentDependencies = {},
): Promise<IntentJudgeResult> {
  const config = dependencies.config || resolveIntentConfig();
  if (!config.baseUrl || !config.apiKey) {
    throw createPublicError('意图判断服务未配置。', 500, 'INTENT_CONFIG_MISSING');
  }
  if (!isValidIntentInput(input.input)) {
    throw createPublicError('input 不能为空，且必须是字符串、JSON 对象或消息数组。', 400, 'INTENT_INPUT_INVALID');
  }
  const questions = normalizeQuestions(input.questions);
  const model = String(input.model || config.model || '').trim();
  if (!model) {
    throw createPublicError('意图判断模型未配置。', 500, 'INTENT_CONFIG_MISSING');
  }
  const inputBytes = Buffer.byteLength(JSON.stringify(input.input), 'utf8');
  if (inputBytes > MAX_INPUT_BYTES) {
    throw createPublicError('input 超过 512KB 上限。', 413, 'INTENT_INPUT_INVALID');
  }

  const fetchImpl = dependencies.fetchImpl || globalThis.fetch;
  const timeoutMs = Number.isFinite(input.timeoutMs) && Number(input.timeoutMs) > 0
    ? Number(input.timeoutMs)
    : config.timeoutMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${config.baseUrl}/decisions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({ model, input: input.input, questions }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw upstreamError(response.status, await readErrorBody(response));
    }
    const payload = await response.json().catch(() => null);
    if (!isRecord(payload) || !Array.isArray(payload.answers)) {
      throw invalidIntentResponse();
    }
    const answers = normalizeAnswers(payload.answers, questions);
    return {
      model: typeof payload.model === 'string' && payload.model.trim() ? payload.model.trim() : model,
      answers,
      ...(payload.usage !== undefined ? { usage: payload.usage } : {}),
    };
  } catch (error) {
    if (isRecord(error) && error.name === 'AbortError') {
      throw createPublicError('意图判断请求超时。', 504, 'INTENT_REQUEST_TIMEOUT');
    }
    if (isRecord(error) && typeof error.code === 'string') throw error;
    throw createPublicError('意图判断请求失败。', 502, 'INTENT_REQUEST_FAILED');
  } finally {
    clearTimeout(timer);
  }
}

const CONTEXT_ERROR_PATTERN = /max_tokens|max tokens|maximum context|context length|context window|too many tokens|token limit|input is too long|prompt is too long|exceed[a-z]* (?:the )?(?:maximum )?(?:context|token)/i;

// 上游错误体只用于诊断和分类，不向调用方回传原文；避免把供应商细节当成业务契约。
async function readErrorBody(response: Response): Promise<{ message?: string; code?: string }> {
  let text = '';
  try {
    text = (await response.text()).slice(0, 2_000);
  } catch {
    return {};
  }
  if (!text.trim()) return {};
  try {
    const payload: unknown = JSON.parse(text);
    if (isRecord(payload)) {
      const nested = isRecord(payload.error) ? payload.error : payload;
      const message = typeof nested.message === 'string' ? nested.message : undefined;
      const code = typeof nested.code === 'string' ? nested.code : undefined;
      return { ...(message ? { message } : {}), ...(code ? { code } : {}) };
    }
  } catch {
    // 非 JSON 错误体按纯文本处理。
  }
  return { message: text };
}

function upstreamError(status: number, body: { message?: string; code?: string }) {
  const detail = {
    status,
    ...(body.message ? { upstreamMessage: body.message } : {}),
    ...(body.code ? { upstreamCode: body.code } : {}),
  };
  const contextExceeded = status === 413
    || (body.message !== undefined && CONTEXT_ERROR_PATTERN.test(body.message))
    || (body.code !== undefined && CONTEXT_ERROR_PATTERN.test(body.code));
  if (contextExceeded) {
    return createPublicError(
      '意图判断输入超过模型上下文上限。',
      413,
      'INTENT_CONTEXT_EXCEEDED',
      detail,
    );
  }
  return createPublicError('意图判断请求失败。', 502, 'INTENT_REQUEST_FAILED', detail);
}

function isValidIntentInput(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return isRecord(value) && Object.keys(value).length > 0;
}

function normalizeQuestions(value: unknown): IntentQuestion[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_QUESTIONS) {
    throw createPublicError('questions 必须是 1 到 50 个问题的数组。', 400, 'INTENT_INPUT_INVALID');
  }
  const names = new Set<string>();
  return value.map((question) => {
    if (!isRecord(question)) {
      throw createPublicError('question 必须是对象。', 400, 'INTENT_INPUT_INVALID');
    }
    const type = question.type;
    const name = typeof question.name === 'string' ? question.name.trim() : '';
    if (!name || names.has(name)) {
      throw createPublicError('question.name 必须存在且不能重复。', 400, 'INTENT_INPUT_INVALID');
    }
    names.add(name);
    if (!isValidInstructions(question.instructions)) {
      throw createPublicError(`question ${name} 的 instructions 无效。`, 400, 'INTENT_INPUT_INVALID');
    }
    if (type === 'predicate') {
      return {
        type,
        name,
        instructions: question.instructions,
        ...(isRecord(question.criteria) ? { criteria: normalizeCriteria(question.criteria) } : {}),
      } as IntentQuestion;
    }
    if (type === 'choice') {
      if (!Array.isArray(question.choices) || question.choices.length < 2 || question.choices.length > 255) {
        throw createPublicError(`question ${name} 的 choices 必须是 2 到 255 个选项。`, 400, 'INTENT_INPUT_INVALID');
      }
      const choices = question.choices.map((choice) => {
        if (!isRecord(choice) || typeof choice.value !== 'string' || !choice.value.trim()) {
          throw createPublicError(`question ${name} 的 choices 包含无效选项。`, 400, 'INTENT_INPUT_INVALID');
        }
        return {
          value: choice.value.trim(),
          ...(typeof choice.description === 'string' ? { description: choice.description } : {}),
        };
      });
      return { type, name, instructions: question.instructions, choices } as IntentQuestion;
    }
    if (type === 'score') {
      if (!Array.isArray(question.levels) || question.levels.length < 2 || question.levels.length > 10) {
        throw createPublicError(`question ${name} 的 levels 必须是 2 到 10 个级别。`, 400, 'INTENT_INPUT_INVALID');
      }
      const levels = question.levels.map((level) => {
        if (!isRecord(level) || typeof level.label !== 'string' || !level.label.trim()) {
          throw createPublicError(`question ${name} 的 levels 包含无效级别。`, 400, 'INTENT_INPUT_INVALID');
        }
        return {
          label: level.label.trim(),
          ...(typeof level.description === 'string' ? { description: level.description } : {}),
        };
      });
      return { type, name, instructions: question.instructions, levels } as IntentQuestion;
    }
    throw createPublicError(`question ${name} 的 type 必须是 predicate、choice 或 score。`, 400, 'INTENT_INPUT_INVALID');
  });
}

function isValidInstructions(value: unknown): boolean {
  return (typeof value === 'string' && value.trim().length > 0) || isRecord(value);
}

function normalizeCriteria(value: Record<string, unknown>): { true: string; false: string } {
  if (typeof value.true !== 'string' || typeof value.false !== 'string') {
    throw createPublicError('predicate criteria 必须包含 true 和 false 文案。', 400, 'INTENT_INPUT_INVALID');
  }
  return { true: value.true, false: value.false };
}

function normalizeAnswers(value: unknown[], questions: IntentQuestion[]): IntentAnswer[] {
  if (value.length !== questions.length) throw invalidIntentResponse();
  return questions.map((question, index) => {
    const raw = value[index];
    if (!isRecord(raw) || raw.type !== question.type) throw invalidIntentResponse();
    if (raw.name !== undefined && String(raw.name) !== question.name) throw invalidIntentResponse();
    if (question.type === 'predicate') {
      const probability = Number(raw.probability);
      if (!Number.isFinite(probability) || probability < 0 || probability > 1) throw invalidIntentResponse();
      return { type: 'predicate', name: question.name, probability };
    }
    if (question.type === 'choice') {
      if (typeof raw.choice !== 'string' || !raw.choice.trim()) throw invalidIntentResponse();
      return {
        type: 'choice',
        name: question.name,
        choice: raw.choice.trim(),
        ...normalizeConfidence(raw.confidence),
        ...normalizeProbabilities(raw.probabilities),
      };
    }
    const score = Number(raw.score);
    if (!Number.isFinite(score)) throw invalidIntentResponse();
    return {
      type: 'score',
      name: question.name,
      score,
      ...normalizeConfidence(raw.confidence),
      ...normalizeProbabilities(raw.probabilities),
      ...(isRecord(raw.legend)
        ? { legend: Object.fromEntries(Object.entries(raw.legend).map(([key, item]) => [key, String(item)])) }
        : {}),
    };
  });
}

function normalizeConfidence(value: unknown): { confidence?: number } {
  if (value === undefined) return {};
  const confidence = Number(value);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw invalidIntentResponse();
  return { confidence };
}

function normalizeProbabilities(value: unknown): { probabilities?: IntentAnswerProbability[] } {
  if (value === undefined) return {};
  if (!Array.isArray(value)) throw invalidIntentResponse();
  return {
    probabilities: value.map((item) => {
      if (!isRecord(item) || (typeof item.value !== 'string' && typeof item.value !== 'number')) {
        throw invalidIntentResponse();
      }
      const probability = Number(item.probability);
      if (!Number.isFinite(probability) || probability < 0 || probability > 1) throw invalidIntentResponse();
      return {
        value: item.value,
        ...(typeof item.label === 'string' ? { label: item.label } : {}),
        probability,
      };
    }),
  };
}

function invalidIntentResponse() {
  return createPublicError('意图判断响应无效。', 502, 'INTENT_RESPONSE_INVALID');
}

export { judgeIntent, resolveIntentConfig, normalizeAnswers, normalizeQuestions };
export type { IntentConfig, IntentDependencies };
