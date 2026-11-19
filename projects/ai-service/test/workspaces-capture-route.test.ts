import assert from 'node:assert/strict';
import test from 'node:test';
import type { Server } from 'node:http';
import { once } from 'node:events';
import { createApp } from '../src/app/createApp';

async function withServer(app: ReturnType<typeof createApp>, run: (baseUrl: string) => Promise<void>) {
  const server: Server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('capture/start 使用注入实现并透传 workspaceId 与 workspacePath', async () => {
  const calls: Array<{ workspaceId: string; workspacePath?: string }> = [];
  const app = createApp({
    config: { AI_EFFICIENCY_ACCESS_LOG: 'false' },
    logger: { log() {}, error() {} },
    workspaceCaptureStart: async (input) => {
      calls.push(input);
      return { capture: 'started', workspaceId: input.workspaceId };
    },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/api/workspaces/ws-1/capture/start?workspacePath=${encodeURIComponent('/workspaces/ws-1')}`,
      { method: 'POST' },
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { capture: 'started', workspaceId: 'ws-1' });
  });

  assert.deepEqual(calls, [{ workspaceId: 'ws-1', workspacePath: '/workspaces/ws-1' }]);
});

test('capture/stop 使用注入实现并支持省略 workspacePath', async () => {
  const calls: Array<{ workspaceId: string; workspacePath?: string }> = [];
  const app = createApp({
    config: { AI_EFFICIENCY_ACCESS_LOG: 'false' },
    logger: { log() {}, error() {} },
    workspaceCaptureStop: async (input) => {
      calls.push(input);
      return { capture: 'stopped', workspaceId: input.workspaceId };
    },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/workspaces/ws-2/capture/stop`, { method: 'POST' });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { capture: 'stopped', workspaceId: 'ws-2' });
  });

  assert.deepEqual(calls, [{ workspaceId: 'ws-2' }]);
});

test('capture 路由拒绝空 workspaceId', async () => {
  const app = createApp({
    config: { AI_EFFICIENCY_ACCESS_LOG: 'false' },
    logger: { log() {}, error() {} },
    workspaceCaptureStart: async () => ({ capture: 'skipped', workspaceId: '' }),
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/workspaces/%20/capture/start`, { method: 'POST' });
    assert.equal(response.status, 400);
  });
});
