import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
const { sanitizeSessionMeta } = require('../src/services/agent/sessionFileStorage');
const { createAgentService } = require('../src/services/agent/service');
const { createSessionStore } = require('../src/services/agent/sessionStore');

test('opaque workspaceId 贯穿 hydrate、精确查询和重绑定写回保持原值', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-opaque-roundtrip-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  const workspacePath = path.join(root, 'opaque-workspace');
  const writes: Array<Record<string, unknown>> = [];
  const sessions = ['opaque', ' opaque', 'opaque '].map((workspaceId, index) => ({
    id: `opaque-${index}`,
    workspaceId,
    workspacePath,
    cwd: workspacePath,
    ...(index === 1 ? { customLegacyField: { retained: true } } : {}),
    events: [],
  }));
  const store = createSessionStore(createPersistence({
    readPersistedSessions: async () => sessions,
    writeSessionMeta: async (session: Record<string, unknown>) => {
      writes.push(sanitizeSessionMeta(session));
    },
  }));
  const service = createAgentService({ runtimeGateway: createRuntimeGateway(), sessionStore: store });
  t.after(() => store.dispose());
  await store.hydrateSessions({ workspaceRoots: [root] });

  for (const session of sessions) {
    assert.deepEqual(
      service.listAgentSessions({ workspaceId: session.workspaceId }).sessions.map(({ id }: { id: string }) => id),
      [session.id],
    );
  }

  const result = await service.rebindAgentSessions({
    fromWorkspaceIds: [' opaque'],
    toWorkspaceId: ' target ',
    workspacePath,
  });

  assert.deepEqual(result, { migratedSessionIds: ['opaque-1'], workspaceId: ' target ' });
  assert.equal(writes.at(-1)?.workspaceId, ' target ');
  assert.deepEqual(writes.at(-1)?.customLegacyField, { retained: true });
});

function createRuntimeGateway() {
  return {
    discardRuntime() {},
    async interrupt() {},
    async startTurn() {},
  };
}

interface PersistenceOverrides {
  appendSessionEvents?: (...args: unknown[]) => Promise<unknown>;
  readSessionEvents?: (...args: unknown[]) => Promise<unknown[]>;
  readPersistedSessions?: (...args: unknown[]) => Promise<unknown[]>;
  writeSessionMeta?: (session: Record<string, unknown>, ...args: unknown[]) => Promise<unknown>;
}

function createPersistence(overrides: PersistenceOverrides = {}) {
  return {
    appendSessionEvents: async () => undefined,
    readSessionEvents: async () => [],
    readPersistedSessions: async () => [],
    writeSessionMeta: async () => undefined,
    ...overrides,
  };
}

function replaceEnvironment(t: TestContext, name: string, value: string): void {
  const previous = process.env[name];
  process.env[name] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  });
}
