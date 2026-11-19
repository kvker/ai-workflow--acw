import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import http, { type ClientRequest, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import express, { type Request, type Response } from 'express';
const { startService } = require('../src/app/startService');
const { registerShutdownHandlers } = require('../app');

test('startService closes an active SSE connection and releases resources', { timeout: 2000 }, async (t: TestContext) => {
  const events: string[] = [];
  const app = express();
  app.get('/events', (_req: Request, res: Response) => {
    res.setHeader('content-type', 'text/event-stream');
    res.write('data: open\n\n');
  });
  const result = await startService({
    app,
    port: 0,
    hydrate: async () => 0,
    disposeAgent: async () => { events.push('agent-dispose'); },
    logger: { log() {} },
  });
  let request: ClientRequest | undefined;
  t.after(async () => {
    request?.destroy();
    await result.close();
  });

  await new Promise<void>((resolve, reject) => {
    const address = requireTcpAddress(result.server.address());
    request = http.get({ hostname: '127.0.0.1', port: address.port, path: '/events' }, (response: IncomingMessage) => {
      response.once('data', () => resolve());
      response.on('aborted', () => undefined);
      response.on('error', () => undefined);
    });
    request.on('error', reject);
  });
  await Promise.race([
    result.close(),
    new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error('SSE close timed out')), 500)),
  ]);

  assert.deepEqual(events, ['agent-dispose']);
  assert.equal(result.server.listening, false);
  assert.equal(await connectionCount(result.server), 0);
});

test('startService preserves EADDRINUSE and attaches cleanup errors', async (t: TestContext) => {
  const blocker = http.createServer();
  await new Promise<void>((resolve, reject) => {
    blocker.once('error', reject);
    blocker.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise<void>((resolve, reject) => blocker.close((error) => {
    if (error) reject(error);
    else resolve();
  })));
  const app = {
    listen(port: number, callback: () => void): Server {
      return http.createServer().listen(port, '127.0.0.1', callback);
    },
  };
  const blockerAddress = requireTcpAddress(blocker.address());

  await assert.rejects(
    startService({
      app,
      port: blockerAddress.port,
      hydrate: async () => 0,
      disposeAgent: async () => { throw new Error('agent cleanup failed'); },
      logger: { log() {} },
    }),
    (error: unknown) => {
      const details = requireCleanupError(error);
      assert.equal(details.code, 'EADDRINUSE');
      assert.deepEqual(errorMessages(details.cleanupErrors), ['agent cleanup failed']);
      return true;
    },
  );
});

test('registerShutdownHandlers closes once and removes both signal listeners', async () => {
  const processTarget = Object.assign(new EventEmitter(), { exitCode: 0 });
  const logged: unknown[][] = [];
  let closeCount = 0;
  const registration = registerShutdownHandlers({
    processTarget,
    logger: { error: (...args: unknown[]) => logged.push(args) },
    close: async () => {
      closeCount += 1;
      throw new Error('close failed');
    },
  });

  assert.equal(processTarget.listenerCount('SIGTERM'), 1);
  assert.equal(processTarget.listenerCount('SIGINT'), 1);
  processTarget.emit('SIGTERM');
  processTarget.emit('SIGINT');
  await registration.shutdown();
  assert.equal(closeCount, 1);
  assert.equal(processTarget.listenerCount('SIGTERM'), 0);
  assert.equal(processTarget.listenerCount('SIGINT'), 0);
  assert.equal(processTarget.exitCode, 1);
  assert.equal(logged.length, 1);
});

test('startService keeps deterministic first error and aggregates remaining close errors', async () => {
  const server = {
    address: () => ({ address: '127.0.0.1', port: 3210 }),
    once() {},
    removeListener() {},
    close(callback: (error?: Error) => void) { callback(new Error('server close failed')); },
    closeAllConnections() { throw new Error('connection close failed'); },
  };
  const app = {
    listen(_port: number, hostOrCallback: string | (() => void), callback?: () => void) {
      const onListening = typeof hostOrCallback === 'function' ? hostOrCallback : callback;
      if (!onListening) throw new TypeError('缺少 listen callback');
      process.nextTick(onListening);
      return server;
    },
  };
  const result = await startService({
    app,
    hydrate: async () => 0,
    disposeAgent: async () => { throw new Error('agent cleanup failed'); },
    logger: { log() {} },
  });

  await assert.rejects(result.close(), (error: unknown) => {
    const details = requireCleanupError(error);
    assert.equal(details.message, 'connection close failed');
    assert.deepEqual(errorMessages(details.cleanupErrors), ['agent cleanup failed', 'server close failed']);
    return true;
  });
  await assert.rejects(result.close(), /connection close failed/);
});

interface CleanupError extends Error {
  code?: string;
  cleanupErrors: unknown[];
}

function requireTcpAddress(address: string | AddressInfo | null): AddressInfo {
  assert.ok(address && typeof address !== 'string', '测试服务必须监听 TCP 端口');
  return address;
}

function connectionCount(server: Server): Promise<number> {
  return new Promise((resolve, reject) => server.getConnections((error, count) => {
    if (error) reject(error);
    else resolve(count);
  }));
}

function requireCleanupError(error: unknown): CleanupError {
  assert.ok(error instanceof Error, '必须抛出 Error');
  const cleanupErrors = (error as { cleanupErrors?: unknown }).cleanupErrors;
  assert.ok(Array.isArray(cleanupErrors), '错误必须包含 cleanupErrors');
  return Object.assign(error, { cleanupErrors }) as CleanupError;
}

function errorMessages(errors: unknown[]): string[] {
  return errors.map((error) => {
    assert.ok(error instanceof Error, 'cleanupErrors 元素必须是 Error');
    return error.message;
  });
}
