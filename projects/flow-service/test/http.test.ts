import assert from 'node:assert/strict';
import test from 'node:test';
import type { Server } from 'node:http';
import { createApp } from '../src/http/createApp';
import { WorkflowEngine } from '../src/engine/workflowEngine';
import { DEFAULT_WORKFLOW } from '../src/domain/defaultWorkflow';
import { InMemoryTaskStore } from '../src/store/taskStore';
import { InMemoryHandoffStore } from '../src/skills/handoffStore';
import { createPassingSkillRunner } from '../src/skills/skillRunner';

test('HTTP 创建、启动、执行任务并读取 handoff', async () => {
  const engine = new WorkflowEngine({
    definition: DEFAULT_WORKFLOW,
    store: new InMemoryTaskStore(),
    skillRunner: createPassingSkillRunner(),
    handoffStore: new InMemoryHandoffStore(),
  });
  const app = createApp({ engine, definition: DEFAULT_WORKFLOW });
  const server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const base = `http://127.0.0.1:${address.port}`;

    const health = await fetch(`${base}/health`).then((res) => res.json());
    assert.equal(health.status, 'ok');

    const created = await fetch(`${base}/api/tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'HTTP 任务' }),
    }).then((res) => res.json());
    assert.equal(created.state.status, 'pending');

    await fetch(`${base}/api/tasks/${created.id}/start`, { method: 'POST' });
    const run = await fetch(`${base}/api/tasks/${created.id}/run`, { method: 'POST' }).then((res) => res.json());
    assert.equal(run.handoff.result, 'passed');
    assert.equal(run.task.state.currentAction, 'do');

    const handoffs = await fetch(`${base}/api/tasks/${created.id}/handoffs`).then((res) => res.json());
    assert.equal(handoffs.handoffs.length, 1);

    const missing = await fetch(`${base}/api/tasks/not-found`);
    assert.equal(missing.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
