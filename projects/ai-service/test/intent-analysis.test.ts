import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeIntent, estimateTokens } from '../src/services/intentAnalysisService';

function jsonResponse(value: unknown) {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function chatAnswer(value: unknown) {
  return jsonResponse({
    model: 'chat-judge-model',
    choices: [{ message: { content: JSON.stringify(value) } }],
    usage: { prompt_tokens: 200, completion_tokens: 20 },
  });
}

function dependencies(overrides: { inputTokenBudget?: number; chatInputTokenBudget?: number } = {}) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    calls.push({ url, body });
    if (url.endsWith('/chat/completions')) {
      const wantsCompression = Array.isArray(body.messages)
        && JSON.stringify(body.messages).includes('物料压缩器');
      if (wantsCompression) {
        return jsonResponse({
          model: 'summary-model',
          choices: [{
            message: {
              content: JSON.stringify({ counts: { blocked: 1 }, summary: '压缩后的报告' }),
            },
          }],
          usage: { prompt_tokens: 120, completion_tokens: 30 },
        });
      }
      return chatAnswer({ answers: [{ type: 'predicate', name: 'code_issue_present', probability: 0.71 }] });
    }
    return jsonResponse({
      model: 'jev',
      answers: [{ type: 'predicate', name: 'code_issue_present', probability: 0.92 }],
      usage: { prompt_tokens: 80, completion_tokens: 5 },
    });
  };
  return {
    calls,
    dependencies: {
      config: {
        inputTokenBudget: overrides.inputTokenBudget ?? 1000,
        chatInputTokenBudget: overrides.chatInputTokenBudget ?? 10000,
        judgeStrategy: 'auto' as const,
        chatJudgeModel: 'chat-judge-model',
        chatJudgeTimeoutMs: 1000,
        chatJudgeMaxOutputTokens: 1000,
        chatReasoningEffort: 'none',
        preprocessModel: 'summary-model',
        preprocessTimeoutMs: 1000,
        preprocessMaxOutputTokens: 1000,
      },
      intentConfig: { baseUrl: 'http://intent.test/v1', apiKey: 'key', model: 'jev', timeoutMs: 1000 },
      chatConfig: { baseUrl: 'http://chat.test/v1', apiKey: 'key', model: 'summary-model', timeoutMs: 1000 },
      fetchImpl,
    },
  };
}

const questions = [{ type: 'predicate' as const, name: 'code_issue_present', instructions: '是否有代码问题？' }];

test('预算内 auto 直接调用 Jev，不调用 Chat', async () => {
  const setup = dependencies();
  const result = await analyzeIntent({
    input: '短物料',
    questions,
    preprocess: { mode: 'auto' },
  }, setup.dependencies);
  assert.equal(result.preprocess.applied, false);
  assert.equal(result.preprocess.reason, 'within_budget');
  assert.equal(result.judge, 'jev');
  assert.equal(result.answers[0]?.probability, 0.92);
  assert.equal(setup.calls.some((call) => call.url.endsWith('/chat/completions')), false);
  assert.equal(setup.calls.filter((call) => call.url.endsWith('/decisions')).length, 1);
});

test('超 Jev 预算但未超 chat 预算时走 chat judge，不再压缩物料', async () => {
  const setup = dependencies({ inputTokenBudget: 200 });
  const result = await analyzeIntent({
    input: { long: '很长的物料'.repeat(100), facts: { blocked: 1 } },
    questions,
    preprocess: { mode: 'auto' },
  }, setup.dependencies);
  assert.equal(result.preprocess.applied, false);
  assert.equal(result.judge, 'chat');
  assert.equal(result.answers[0]?.probability, 0.71);
  assert.equal(setup.calls.length, 1);
  assert.equal(setup.calls[0]?.url, 'http://chat.test/v1/chat/completions');
  assert.equal(setup.calls[0]?.body.reasoning_effort, 'none');
  assert.equal(setup.calls[0]?.body.response_format && (setup.calls[0]?.body.response_format as { type: string }).type, 'json_object');
  const prompt = JSON.stringify(setup.calls[0]?.body.messages);
  assert.match(prompt, /code_issue_present/);
  assert.match(prompt, /facts/);
});

test('超过 chat judge 预算时失败关闭并要求拆分', async () => {
  const setup = dependencies({ inputTokenBudget: 200, chatInputTokenBudget: 400 });
  await assert.rejects(
    analyzeIntent({
      input: { long: '很长的物料'.repeat(100) },
      questions,
      preprocess: { mode: 'auto' },
    }, setup.dependencies),
    { code: 'INTENT_INPUT_TOO_LARGE' },
  );
  assert.equal(setup.calls.length, 0);
});

test('judge=jev 时超预算直接失败关闭', async () => {
  const setup = dependencies({ inputTokenBudget: 200 });
  await assert.rejects(
    analyzeIntent({
      input: '很长的物料'.repeat(100),
      questions,
      judge: 'jev',
    }, setup.dependencies),
    { code: 'INTENT_INPUT_TOO_LARGE' },
  );
  assert.equal(setup.calls.length, 0);
});

test('judge=chat 时在 chat 预算内强制走 chat judge', async () => {
  const setup = dependencies({ inputTokenBudget: 1000, chatInputTokenBudget: 10000 });
  const result = await analyzeIntent({
    input: '短物料',
    questions,
    judge: 'chat',
  }, setup.dependencies);
  assert.equal(result.judge, 'chat');
  assert.equal(setup.calls.length, 1);
  assert.equal(setup.calls[0]?.url, 'http://chat.test/v1/chat/completions');
});

test('显式 mode=always 保留 Chat 压缩 + Jev 的兼容路径', async () => {
  const setup = dependencies({ inputTokenBudget: 200 });
  const result = await analyzeIntent({
    input: { long: '很长的物料'.repeat(100), facts: { blocked: 1 } },
    questions,
    preprocess: {
      mode: 'always',
      format: {
        schema: {
          type: 'object',
          required: ['counts', 'summary'],
          properties: {
            counts: { type: 'object', additionalProperties: true },
            summary: { type: 'string' },
          },
          additionalProperties: false,
        },
      },
      preserve: ['/facts'],
    },
  }, setup.dependencies);
  assert.equal(result.preprocess.applied, true);
  assert.equal(result.preprocess.reason, 'over_budget');
  assert.equal(result.judge, 'jev');
  assert.equal((result.preprocess.prepared as { facts: { blocked: number } }).facts.blocked, 1);
  assert.equal(setup.calls[0]?.url, 'http://chat.test/v1/chat/completions');
  assert.equal(setup.calls[1]?.url, 'http://intent.test/v1/decisions');
});

test('mode=none 超预算时失败关闭', async () => {
  const setup = dependencies({ inputTokenBudget: 200 });
  await assert.rejects(
    analyzeIntent({
      input: '很长的物料'.repeat(100),
      questions,
      preprocess: { mode: 'none' },
    }, setup.dependencies),
    { code: 'INTENT_INPUT_TOO_LARGE' },
  );
  assert.equal(setup.calls.length, 0);
});

test('请求预算超过服务上限时拒绝，避免绕过全局预算', async () => {
  const setup = dependencies({ inputTokenBudget: 1000 });
  await assert.rejects(
    analyzeIntent({
      input: '短物料',
      questions,
      preprocess: { mode: 'auto', maxInputTokens: 5000 },
    }, setup.dependencies),
    { code: 'INTENT_BUDGET_INVALID' },
  );
  assert.equal(setup.calls.length, 0);
});

test('chat judge 输出不符合 typed answers 时失败关闭', async () => {
  const setup = dependencies({ inputTokenBudget: 200 });
  setup.dependencies.fetchImpl = async () => chatAnswer({ answers: [{ type: 'predicate', name: 'code_issue_present' }] });
  await assert.rejects(
    analyzeIntent({
      input: '很长的物料'.repeat(100),
      questions,
    }, setup.dependencies),
    { code: 'INTENT_RESPONSE_INVALID' },
  );
});

test('chat judge 支持按问题名返回答案对象', async () => {
  const setup = dependencies({ inputTokenBudget: 200 });
  setup.dependencies.fetchImpl = async () => chatAnswer({
    answers: { code_issue_present: { type: 'predicate', name: 'code_issue_present', probability: 0.33 } },
  });
  const result = await analyzeIntent({
    input: '很长的物料'.repeat(100),
    questions,
  }, setup.dependencies);
  assert.equal(result.answers[0]?.probability, 0.33);
});

test('Chat 压缩输出不符合 schema 时失败关闭', async () => {
  const setup = dependencies({ inputTokenBudget: 200 });
  setup.dependencies.fetchImpl = async (input) => {
    const url = String(input);
    if (url.endsWith('/chat/completions')) {
      return jsonResponse({ choices: [{ message: { content: JSON.stringify({ summary: 1 }) } }] });
    }
    return jsonResponse({ model: 'jev', answers: [] });
  };
  await assert.rejects(
    analyzeIntent({
      input: '很长的物料'.repeat(100),
      questions,
      preprocess: {
        mode: 'always',
        format: {
          schema: {
            type: 'object',
            required: ['summary'],
            properties: { summary: { type: 'string' } },
            additionalProperties: false,
          },
        },
      },
    }, setup.dependencies),
    { code: 'PREPROCESS_OUTPUT_INVALID' },
  );
});

test('token 估算对中文与 JSON 体积保守', () => {
  assert.ok(estimateTokens('中文') > 2);
  assert.ok(estimateTokens({ text: '中文'.repeat(100) }) > estimateTokens({ text: 'abc'.repeat(100) }));
  // 中文按 1.5 token/字估算，需明显高于字符数的一半，避免贴边打满上游上下文。
  assert.ok(estimateTokens('中'.repeat(1000)) > 1400);
});
