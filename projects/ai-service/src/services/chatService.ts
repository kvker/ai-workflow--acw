import { createPublicError } from '../business/publicError';
import { isRecord } from '../types';

interface ChatMessage {
  role: string;
  content: string;
}

interface ChatInput {
  messages: ChatMessage[];
  model?: string;
  temperature?: number;
  responseFormat?: unknown;
  maxTokens?: number;
  timeoutMs?: number;
  /** 供应商思考强度开关；none 表示关闭思考以提速。 */
  reasoningEffort?: string;
  /** 供应商专有参数透传；不得覆盖 model/messages/stream 等核心字段。 */
  extraBody?: Record<string, unknown>;
}

interface ChatResult {
  content: string;
  json: unknown;
  model: string;
  usage?: unknown;
}

interface ChatConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
}

interface ChatDependencies {
  config?: ChatConfig;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 60_000;

function resolveChatConfig(env: NodeJS.ProcessEnv = process.env): ChatConfig {
  const baseUrl = String(env.CHAT_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = String(env.CHAT_API_KEY || '').trim();
  const model = String(env.CHAT_MODEL || '').trim();
  const configuredTimeout = Number(env.CHAT_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout > 0
    ? configuredTimeout
    : DEFAULT_TIMEOUT_MS;
  return { baseUrl, apiKey, model, timeoutMs };
}

async function completeChat(input: ChatInput, dependencies: ChatDependencies = {}): Promise<ChatResult> {
  const config = dependencies.config || resolveChatConfig();
  if (!config.baseUrl || !config.apiKey) {
    throw createPublicError('Chat 服务未配置。', 500, 'CHAT_CONFIG_MISSING');
  }
  const messages = Array.isArray(input.messages) ? input.messages : null;
  if (!messages || messages.length === 0) {
    throw createPublicError('messages 不能为空。', 400, 'INVALID_CHAT_REQUEST');
  }
  const model = String(input.model || config.model || '').trim();
  if (!model) {
    throw createPublicError('Chat 模型未配置。', 500, 'CHAT_CONFIG_MISSING');
  }

  const fetchImpl = dependencies.fetchImpl || globalThis.fetch;
  const controller = new AbortController();
  const timeoutMs = Number.isFinite(input.timeoutMs) && Number(input.timeoutMs) > 0
    ? Number(input.timeoutMs)
    : config.timeoutMs;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        ...sanitizeExtraBody(input.extraBody),
        model,
        messages,
        ...(typeof input.temperature === 'number' ? { temperature: input.temperature } : {}),
        ...(typeof input.maxTokens === 'number' && Number.isSafeInteger(input.maxTokens) && input.maxTokens > 0
          ? { max_tokens: input.maxTokens }
          : {}),
        ...(input.responseFormat ? { response_format: input.responseFormat } : {}),
        ...(typeof input.reasoningEffort === 'string' && input.reasoningEffort.trim()
          ? { reasoning_effort: input.reasoningEffort.trim() }
          : {}),
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw createPublicError('Chat 请求失败。', 502, 'CHAT_REQUEST_FAILED', { status: response.status });
    }
    const payload = await response.json().catch(() => null);
    const content = extractContent(payload);
    if (typeof content !== 'string') {
      throw createPublicError('Chat 响应无效。', 502, 'CHAT_RESPONSE_INVALID');
    }
    const upstreamModel = isRecord(payload) && typeof payload.model === 'string' && payload.model.trim()
      ? payload.model.trim()
      : model;
    return {
      content,
      json: tryParseJson(content),
      model: upstreamModel,
      ...(isRecord(payload) && payload.usage !== undefined ? { usage: payload.usage } : {}),
    };
  } catch (error) {
    if (isRecord(error) && error.name === 'AbortError') {
      throw createPublicError('Chat 请求超时。', 504, 'CHAT_REQUEST_TIMEOUT');
    }
    if (isRecord(error) && typeof error.code === 'string') throw error;
    throw createPublicError('Chat 请求失败。', 502, 'CHAT_REQUEST_FAILED');
  } finally {
    clearTimeout(timer);
  }
}

// 透传参数只允许补充供应商字段，不允许覆盖判定请求的核心语义。
function sanitizeExtraBody(value: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const blocked = new Set(['model', 'messages', 'stream', 'response_format', 'max_tokens', 'reasoning_effort']);
  return Object.fromEntries(Object.entries(value).filter(([key]) => !blocked.has(key)));
}

function extractContent(payload: unknown): string | null {
  if (!isRecord(payload) || !Array.isArray(payload.choices) || payload.choices.length === 0) return null;
  const first = payload.choices[0];
  if (!isRecord(first) || !isRecord(first.message)) return null;
  const content = first.message.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const text = content
      .map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : ''))
      .join('');
    return text || null;
  }
  return null;
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export { completeChat, resolveChatConfig };
export type { ChatConfig, ChatInput, ChatResult };
