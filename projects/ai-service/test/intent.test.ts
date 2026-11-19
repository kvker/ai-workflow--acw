import assert from 'node:assert/strict';
import test from 'node:test';
import type { Server } from 'node:http';
import { judgeIntent, resolveIntentConfig } from '../src/services/intentService';
import { createApp } from '../src/app/createApp';
import { closeServer, requestJson } from './helpers/httpTestHelpers';

const config = {
  baseUrl: 'http://intent.test/v1',
  apiKey: 'secret',
  model: 'typesafe/jev-latest',
  timeoutMs: 30_000,
};

const questions = [
  {
    type: 'predicate' as const,
    name: 'leak',
    instructions: '是否像测试实现？',
  },
  {
    type: 'choice' as const,
    name: 'verdict',
    instructions: '是否阻断？',
    choices: [
      { value: 'block', description: '阻断' },
      { value: 'pass', description: '放行' },
    ],
  },
];

test('intent 配置解析使用 INTENT_ 配置', () => {
  const resolved = resolveIntentConfig({
    INTENT_BASE_URL: 'https://api.example.com/v1/',
    INTENT_API_KEY: 'k',
    INTENT_MODEL: 'typesafe/jev-latest',
    INTENT_TIMEOUT_MS: '12000',
  } as NodeJS.ProcessEnv);
  assert.deepEqual(resolved, {
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'k',
    model: 'typesafe/jev-latest',
    timeoutMs: 12_000,
  });
});

test('judgeIntent 转发 Decisions 请求并返回 typed answers', async () => {
  let captured: { url: string; init: RequestInit } | undefined;
  const fetchImpl = (async (url: string | URL, init: RequestInit) => {
    captured = { url: String(url), init };
    return new Response(JSON.stringify({
      model: 'typesafe/jev-latest',
      answers: [
        { type: 'predicate', name: 'leak', probability: 0.73 },
        {
          type: 'choice', name: 'verdict', choice: 'block', confidence: 0.83,
          probabilities: [
            { value: 'block', probability: 0.89 },
            { value: 'pass', probability: 0.11 },
          ],
        },
      ],
      usage: { prompt_tokens: 100, completion_tokens: 10 },
    }), { status: 200 });
  }) as unknown as typeof fetch;

  const result = await judgeIntent(
    { kind: 'source-integrity', input: { code: 'diff' }, questions },
    { config, fetchImpl },
  );

  assert.equal(captured?.url, 'http://intent.test/v1/decisions');
  const body = JSON.parse(String(captured?.init.body)) as Record<string, unknown>;
  assert.equal(body.model, 'typesafe/jev-latest');
  assert.deepEqual(body.input, { code: 'diff' });
  assert.equal((captured?.init.headers as Record<string, string>).Authorization, 'Bearer secret');
  assert.equal(result.answers[0]?.probability, 0.73);
  assert.equal(result.answers[1]?.choice, 'block');
  assert.equal(result.answers[1]?.probabilities?.[0]?.probability, 0.89);
});

test('judgeIntent 对缺少配置、非法输入和非法问题抛出公共错误', async () => {
  const fetchImpl = (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
  await assert.rejects(
    judgeIntent({ input: 'x', questions }, { config: { ...config, baseUrl: '', apiKey: '' }, fetchImpl }),
    { code: 'INTENT_CONFIG_MISSING' },
  );
  await assert.rejects(
    judgeIntent({ input: '', questions }, { config, fetchImpl }),
    { code: 'INTENT_INPUT_INVALID' },
  );
  await assert.rejects(
    judgeIntent({ input: 'x', questions: [] }, { config, fetchImpl }),
    { code: 'INTENT_INPUT_INVALID' },
  );
  await assert.rejects(
    judgeIntent({
      input: 'x',
      questions: [{ type: 'choice', name: 'a', instructions: 'x', choices: [{ value: 'one' }] }],
    }, { config, fetchImpl }),
    { code: 'INTENT_INPUT_INVALID' },
  );
});

test('judgeIntent 对上游错误和非法响应抛出公共错误', async () => {
  const failing = (async () => new Response('bad', { status: 500 })) as unknown as typeof fetch;
  await assert.rejects(
    judgeIntent({ input: 'x', questions }, { config, fetchImpl: failing }),
    { code: 'INTENT_REQUEST_FAILED' },
  );
  const invalid = (async () => new Response(JSON.stringify({ answers: [{ type: 'predicate' }] }), { status: 200 })) as unknown as typeof fetch;
  await assert.rejects(
    judgeIntent({ input: 'x', questions }, { config, fetchImpl: invalid }),
    { code: 'INTENT_RESPONSE_INVALID' },
  );
});

test('judgeIntent 把上游上下文超限识别为可区分的 INTENT_CONTEXT_EXCEEDED', async () => {
  const contextExceeded = (async () => new Response(JSON.stringify({
    error: { message: 'max_tokens_exceeded: input is too long for this model', code: 'max_tokens_exceeded' },
  }), { status: 400 })) as unknown as typeof fetch;
  await assert.rejects(
    judgeIntent({ input: 'x', questions }, { config, fetchImpl: contextExceeded }),
    (error: unknown) => {
      const appError = error as { code?: string; statusCode?: number; details?: Record<string, unknown> };
      assert.equal(appError.code, 'INTENT_CONTEXT_EXCEEDED');
      assert.equal(appError.statusCode, 413);
      assert.match(String(appError.details?.upstreamMessage), /max_tokens_exceeded/);
      return true;
    },
  );
});

test('POST /api/intent/judge 对外提供中性 typed judgment', async (t) => {
  const originalFetch = globalThis.fetch;
  const originalEnv = {
    INTENT_BASE_URL: process.env.INTENT_BASE_URL,
    INTENT_API_KEY: process.env.INTENT_API_KEY,
    INTENT_MODEL: process.env.INTENT_MODEL,
  };
  process.env.INTENT_BASE_URL = 'http://intent.test/v1';
  process.env.INTENT_API_KEY = 'secret';
  process.env.INTENT_MODEL = 'typesafe/jev-latest';
  globalThis.fetch = (async () => new Response(JSON.stringify({
    model: 'typesafe/jev-latest',
    answers: [
      { type: 'predicate', name: 'leak', probability: 0.1 },
      { type: 'choice', name: 'verdict', choice: 'pass', confidence: 0.9, probabilities: [{ value: 'pass', probability: 0.9 }, { value: 'block', probability: 0.1 }] },
    ],
  }), { status: 200 })) as unknown as typeof fetch;

  const app = createApp({ logger: { log() {}, error() {} } });
  const server: Server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await closeServer(server);
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const response = await requestJson(server, {
    method: 'POST',
    path: '/api/intent/judge',
    body: { kind: 'source-integrity', input: 'diff', questions },
  });
  assert.equal(response.statusCode, 200);
  assert.equal((response.body as { answers: unknown[] }).answers.length, 2);
});

test('judgeIntent 支持 score 问题类型', async () => {
  const scoreQuestions = [{
    type: 'score' as const,
    name: 'risk',
    instructions: '风险等级？',
    levels: [{ label: 'low' }, { label: 'high' }],
  }];
  const fetchImpl = (async () => new Response(JSON.stringify({
    model: 'typesafe/jev-latest',
    answers: [{
      type: 'score', name: 'risk', score: 1.43, confidence: 0.88,
      legend: { '0': 'low', '1': 'high' },
      probabilities: [{ value: 0, label: 'low', probability: 0.2 }, { value: 1, label: 'high', probability: 0.8 }],
    }],
  }), { status: 200 })) as unknown as typeof fetch;

  const result = await judgeIntent({ input: 'diff', questions: scoreQuestions }, { config, fetchImpl });
  assert.equal(result.answers[0]?.score, 1.43);
  assert.equal(result.answers[0]?.confidence, 0.88);
  assert.deepEqual(result.answers[0]?.legend, { '0': 'low', '1': 'high' });
});
