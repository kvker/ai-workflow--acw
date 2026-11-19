import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import type { ServiceApp, ServiceServer } from '../src/app/startService.js';
const { startService } = require('../src/app/startService') as typeof import('../src/app/startService');
const { resolveEnvPath } = require('../src/config/loadEnv') as typeof import('../src/config/loadEnv');

interface FakeServer extends ServiceServer {
  closeCount: number;
  events?: string[];
}

function createFakeServer(): FakeServer {
  return {
    closeCount: 0,
    address: () => ({ address: '127.0.0.1', family: 'IPv4', port: 3210 }),
    once() {},
    close(callback: (error?: Error) => void) {
      this.closeCount += 1;
      this.events?.push('server-close');
      callback();
    },
  };
}

function createFakeApp(server: FakeServer): ServiceApp {
  return {
    listen(
      _port: number,
      hostOrCallback: string | (() => void),
      maybeCallback?: () => void,
    ): FakeServer {
      const callback = typeof hostOrCallback === 'function' ? hostOrCallback : maybeCallback;
      assert.ok(callback);
      process.nextTick(callback);
      return server;
    },
  };
}

test('startService follows lifecycle order and close is idempotent', async () => {
  const events: string[] = [];
  const server = createFakeServer();
  server.events = events;
  const result = await startService({ app: createFakeApp(server), hydrate: async () => { events.push('hydrate'); return 2; }, disposeAgent: async () => events.push('agent-dispose'), logger: { log() {} } });
  events.push('listened');
  await Promise.all([result.close(), result.close()]);
  assert.deepEqual(events, ['hydrate', 'listened', 'server-close', 'agent-dispose']);
  assert.equal(server.closeCount, 1);
  assert.equal(events.filter((event) => event === 'agent-dispose').length, 1);
});

test('startService 使用配置注入的本机监听地址', async () => {
  const server = createFakeServer();
  let listenInput: { port: number; host: string } | undefined;
  const app: ServiceApp = {
    listen(
      port: number,
      hostOrCallback: string | (() => void),
      maybeCallback?: () => void,
    ): FakeServer {
      assert.equal(typeof hostOrCallback, 'string');
      listenInput = { port, host: hostOrCallback as string };
      assert.ok(maybeCallback);
      process.nextTick(maybeCallback);
      return server;
    },
  };
  const result = await startService({
    app,
    port: 0,
    host: '127.0.0.1',
    hydrate: async () => 0,
    disposeAgent: async () => undefined,
    logger: { log() {} },
  });

  assert.deepEqual(listenInput, { port: 0, host: '127.0.0.1' });
  await result.close();
});

test('Service 默认从根 .env 加载并优先使用专属监听变量', async () => {
  assert.equal(resolveEnvPath(), path.resolve(__dirname, '../../..', '.env'));
  const names = ['AI_SERVICE_PORT', 'AI_SERVICE_HOST', 'PORT', 'HOST'] as const;
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  names.forEach((name) => { delete process.env[name]; });
  process.env.AI_SERVICE_PORT = '3211';
  process.env.AI_SERVICE_HOST = '127.0.0.2';
  process.env.PORT = '3212';
  process.env.HOST = '127.0.0.3';
  const server = createFakeServer();
  let listenInput: { port: number; host: string } | undefined;
  const result = await startService({
    app: {
      listen(port: number, hostOrCallback: string | (() => void), callback?: () => void): FakeServer {
        assert.equal(typeof hostOrCallback, 'string');
        listenInput = { port, host: hostOrCallback as string };
        assert.ok(callback);
        process.nextTick(callback);
        return server;
      },
    },
    hydrate: async () => 0,
    disposeAgent: async () => undefined,
    logger: { log() {} },
  });
  try {
    assert.deepEqual(listenInput, { port: 3211, host: '127.0.0.2' });
  } finally {
    await result.close();
    names.forEach((name) => {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    });
  }
});

test('startService cleans Agent resources when hydrate fails', async () => {
  const events: string[] = [];
  await assert.rejects(startService({ app: { listen() { throw new Error('must not listen'); } }, hydrate: async () => { events.push('hydrate'); throw new Error('hydrate failed'); }, disposeAgent: async () => events.push('agent-dispose'), logger: { log() {} } }), /hydrate failed/);
  assert.deepEqual(events, ['hydrate', 'agent-dispose']);
});
