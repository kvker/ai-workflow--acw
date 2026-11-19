import assert from 'node:assert/strict';
import test from 'node:test';
import type { Server } from 'node:http';
import { completeChat, resolveChatConfig } from '../src/services/chatService';
import { createApp } from '../src/app/createApp';
import { closeServer, requestJson } from './helpers/httpTestHelpers';

const config = { baseUrl: 'http://model.test/v1', apiKey: 'secret', model: 'demo', timeoutMs: 60_000 };

test('chat 配置解析使用 CHAT_ 配置', () => {
  const resolved = resolveChatConfig({
    CHAT_BASE_URL: 'https://api.deepseek.com/v1/',
    CHAT_API_KEY: 'k',
    CHAT_MODEL: 'deepseek-flash',
  } as NodeJS.ProcessEnv);
  assert.deepEqual(resolved, {
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'k',
    model: 'deepseek-flash',
    timeoutMs: 60_000,
  });
});

test('chat 配置允许 CHAT_ 专用覆盖', () => {
  const resolved = resolveChatConfig({
    CHAT_BASE_URL: 'http://chat.test/v1',
    CHAT_API_KEY: 'chat-key',
    CHAT_MODEL: 'chat-model',
    CHAT_TIMEOUT_MS: '15000',
  } as NodeJS.ProcessEnv);
  assert.deepEqual(resolved, {
    baseUrl: 'http://chat.test/v1',
    apiKey: 'chat-key',
    model: 'chat-model',
    timeoutMs: 15_000,
  });
});

test('completeChat 转发请求并返回 content 与解析后的 json', async () => {
  let captured: { url: string; init: RequestInit } | undefined;
  const fetchImpl = (async (url: string | URL, init: RequestInit) => {
    captured = { url: String(url), init };
    return new Response(JSON.stringify({
      choices: [{ message: { content: '{"ok":true}' } }],
      usage: { total_tokens: 5 },
    }), { status: 200 });
  }) as unknown as typeof fetch;

  const result = await completeChat(
    { messages: [{ role: 'user', content: 'hi' }], responseFormat: { type: 'json_object' } },
    { config, fetchImpl },
  );

  assert.equal(captured?.url, 'http://model.test/v1/chat/completions');
  const body = JSON.parse(String(captured?.init.body)) as Record<string, unknown>;
  assert.equal(body.model, 'demo');
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.deepEqual((captured?.init.headers as Record<string, string>).Authorization, 'Bearer secret');
  assert.equal(result.content, '{"ok":true}');
  assert.deepEqual(result.json, { ok: true });
});

test('completeChat 对上游错误与无效响应抛出公共错误', async () => {
  const failing = (async () => new Response('bad', { status: 500 })) as unknown as typeof fetch;
  await assert.rejects(
    completeChat({ messages: [{ role: 'user', content: 'x' }] }, { config, fetchImpl: failing }),
    { code: 'CHAT_REQUEST_FAILED' },
  );

  const invalid = (async () => new Response(JSON.stringify({ choices: [] }), { status: 200 })) as unknown as typeof fetch;
  await assert.rejects(
    completeChat({ messages: [{ role: 'user', content: 'x' }] }, { config, fetchImpl: invalid }),
    { code: 'CHAT_RESPONSE_INVALID' },
  );

  await assert.rejects(
    completeChat({ messages: [] }, { config, fetchImpl: failing }),
    { code: 'INVALID_CHAT_REQUEST' },
  );
});

test('chat 缺少配置或请求非法时返回公共错误', async () => {
  await assert.rejects(
    completeChat(
      { messages: [{ role: 'user', content: 'x' }] },
      { config: { baseUrl: '', apiKey: '', model: '', timeoutMs: 1000 }, fetchImpl: (async () => new Response('{}')) as unknown as typeof fetch },
    ),
    { code: 'CHAT_CONFIG_MISSING' },
  );
  await assert.rejects(
    completeChat({ messages: [] }, { config, fetchImpl: (async () => new Response('{}')) as unknown as typeof fetch }),
    { code: 'INVALID_CHAT_REQUEST' },
  );
  await assert.rejects(
    completeChat(
      { messages: [{ role: 'user', content: 'x' }] },
      { config: { ...config, model: '' }, fetchImpl: (async () => new Response('{}')) as unknown as typeof fetch },
    ),
    { code: 'CHAT_CONFIG_MISSING' },
  );
});

test('chat 传输失败与非法响应体映射为公共错误', async () => {
  const transport = (async () => { throw new Error('boom'); }) as unknown as typeof fetch;
  await assert.rejects(
    completeChat({ messages: [{ role: 'user', content: 'x' }] }, { config, fetchImpl: transport }),
    { code: 'CHAT_REQUEST_FAILED' },
  );
  const badJson = (async () => new Response('not-json', { status: 200 })) as unknown as typeof fetch;
  await assert.rejects(
    completeChat({ messages: [{ role: 'user', content: 'x' }] }, { config, fetchImpl: badJson }),
    { code: 'CHAT_RESPONSE_INVALID' },
  );
});

test('chat 接受数组型 content 并回传上游 model', async () => {
  const fetchImpl = (async () => new Response(JSON.stringify({
    model: 'upstream-x',
    choices: [{ message: { content: [{ type: 'text', text: 'hel' }, { type: 'text', text: 'lo' }] } }],
  }), { status: 200 })) as unknown as typeof fetch;
  const result = await completeChat({ messages: [{ role: 'user', content: 'x' }] }, { config, fetchImpl });
  assert.equal(result.content, 'hello');
  assert.equal(result.model, 'upstream-x');
});

test('POST /api/chat 对外提供中性转发', async (t) => {
  const originalFetch = globalThis.fetch;
  const originalEnv = {
    CHAT_BASE_URL: process.env.CHAT_BASE_URL,
    CHAT_API_KEY: process.env.CHAT_API_KEY,
    CHAT_MODEL: process.env.CHAT_MODEL,
  };
  process.env.CHAT_BASE_URL = 'http://model.test/v1';
  process.env.CHAT_API_KEY = 'secret';
  process.env.CHAT_MODEL = 'demo';
  globalThis.fetch = (async () => new Response(JSON.stringify({
    choices: [{ message: { content: 'ok' } }],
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
    path: '/api/chat',
    body: { messages: [{ role: 'user', content: 'hi' }] },
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { content: 'ok', json: null, model: 'demo' });
});
