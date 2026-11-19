import assert from 'node:assert/strict';
import test from 'node:test';
import type { Server } from 'node:http';
import { once } from 'node:events';
import { createApp } from '../src/app/createApp';
import type { OpaqueMetadata, WorkspaceDescriptor } from '../src/types';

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

test('未注入 resetWorkspace 时 reset 返回 503', async () => {
  const app = createApp({
    config: { AI_EFFICIENCY_ACCESS_LOG: 'false' },
    logger: { log() {}, error() {} },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/workspaces/ws-1/reset`, { method: 'POST' });
    assert.equal(response.status, 503);
  });
});

test('注入 resetWorkspace 时 reset 使用注入实现', async () => {
  const calls: OpaqueMetadata[] = [];
  const workspace: WorkspaceDescriptor = {
    workspaceId: 'ws-1', branchName: 'task-1', workspaceFolder: 'ws-1', workspacePath: '/workspaces/ws-1',
  };
  const app = createApp({
    config: { AI_EFFICIENCY_ACCESS_LOG: 'false' },
    logger: { log() {}, error() {} },
    workspaceReset: async (input: OpaqueMetadata) => { calls.push(input); return workspace; },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/workspaces/ws-1/reset?branchName=task-1`, { method: 'POST' });
    assert.equal(response.status, 200);
    assert.equal((await response.json() as { id: string }).id, 'ws-1');
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].workspaceId, 'ws-1');
});
