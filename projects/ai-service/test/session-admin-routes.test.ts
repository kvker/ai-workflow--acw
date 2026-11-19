import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import type { Server } from 'node:http';
import { once } from 'node:events';
import { createAgentRouter } from '../src/routes/agent';

async function withServer(app: ReturnType<typeof express>, run: (baseUrl: string) => Promise<void>) {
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

function createApp(admin?: Parameters<typeof createAgentRouter>[1]) {
  const app = express();
  app.use(express.json());
  app.use('/api/agent', createAgentRouter({} as never, admin));
  return app;
}

test('未提供 admin 时会话回收接口返回 503', async () => {
  await withServer(createApp(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/agent/sessions/cleanup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun: true }),
    });
    assert.equal(response.status, 503);
  });
});

test('admin 会话回收与定向物理删除可用', async () => {
  const admin = {
    cleanup: async (input?: Record<string, unknown>) => ({ deleted: [], echo: input }),
    purge: async (sessionId: string) => ({ success: true, sessionId }),
  };
  await withServer(createApp(admin), async (baseUrl) => {
    const cleanupResponse = await fetch(`${baseUrl}/api/agent/sessions/cleanup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun: true, retentionDays: 30 }),
    });
    assert.equal(cleanupResponse.status, 200);
    assert.deepEqual(await cleanupResponse.json(), { deleted: [], echo: { dryRun: true, retentionDays: 30 } });

    const purgeResponse = await fetch(`${baseUrl}/api/agent/sessions/sess-9/purge`, { method: 'POST' });
    assert.equal(purgeResponse.status, 200);
    assert.deepEqual(await purgeResponse.json(), { success: true, sessionId: 'sess-9' });
  });
});
