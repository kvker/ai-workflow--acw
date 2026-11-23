import assert from 'node:assert/strict';
import test from 'node:test';
import { WorkflowEngine } from '../src/engine/workflowEngine';
import { DEFAULT_WORKFLOW } from '../src/domain/defaultWorkflow';
import { InMemoryTaskStore } from '../src/store/taskStore';
import { InMemoryHandoffStore } from '../src/skills/handoffStore';
import { createPassingSkillRunner, createScriptedSkillRunner } from '../src/skills/skillRunner';

function createEngine(scriptRunner = createPassingSkillRunner(), maxRework = 3) {
  const handoffStore = new InMemoryHandoffStore();
  const engine = new WorkflowEngine({
    definition: DEFAULT_WORKFLOW,
    store: new InMemoryTaskStore(),
    skillRunner: scriptRunner,
    handoffStore,
    maxRework,
    now: () => new Date('2026-01-01T00:00:00.000Z'),
  });
  return { engine, handoffStore };
}

test('示例工作流从产品推进到人工归档', async () => {
  const { engine, handoffStore } = createEngine();
  const created = await engine.createTask({ title: '示例任务', description: '演示' });
  assert.equal(created.state.status, 'pending');

  await engine.start(created.id);
  for (const nodeId of ['product', 'development', 'test']) {
    for (const action of ['in', 'do', 'out']) {
      const current = await engine.getTask(created.id);
      assert.equal(current.state.currentNodeId, nodeId);
      assert.equal(current.state.currentAction, action);
      await engine.run(created.id);
    }
  }

  const beforeManual = await engine.getTask(created.id);
  assert.equal(beforeManual.state.currentNodeId, 'archive');
  assert.equal(beforeManual.state.currentAction, null);

  const completed = await engine.completeManual(created.id);
  assert.equal(completed.state.status, 'completed');
  assert.equal(completed.state.currentNodeId, null);
  assert.equal((await handoffStore.list(created.id)).length, 9);
});

test('出口拒绝回到 do 并累计返工次数', async () => {
  let calls = 0;
  const runner = createScriptedSkillRunner([
    { result: 'passed' as const, summary: 'in' },
    { result: 'passed' as const, summary: 'do' },
    { result: 'rejected' as const, summary: '需要补测试' },
    { result: 'passed' as const, summary: 'do 重做' },
  ].map((step) => () => {
    calls += 1;
    return step;
  }));
  const { engine } = createEngine(runner);
  const task = await engine.createTask({ title: '返工任务' });
  await engine.start(task.id);
  for (let i = 0; i < 4; i += 1) {
    await engine.run(task.id);
  }
  const updated = await engine.getTask(task.id);
  assert.equal(calls, 4);
  assert.equal(updated.state.reworkCounts.product, 1);
  assert.equal(updated.state.currentNodeId, 'product');
  assert.equal(updated.state.currentAction, 'out');
});

test('超过最大返工次数后阻断', async () => {
  const runner = createScriptedSkillRunner([
    { result: 'passed' as const, summary: 'in' },
    { result: 'rejected' as const, summary: 'fail 1' },
    { result: 'rejected' as const, summary: 'fail 2' },
  ].map((step) => () => step));
  const { engine } = createEngine(runner, 1);
  const task = await engine.createTask({ title: '阻断任务' });
  await engine.start(task.id);
  await engine.run(task.id);
  await engine.run(task.id);
  await engine.run(task.id).catch(() => undefined);
  const updated = await engine.getTask(task.id);
  assert.equal(updated.state.status, 'blocked');
  assert.match(updated.state.blockedReason || '', /exceeded max rework/);
});

test('非当前节点或非当前动作的 handoff 被拒绝', async () => {
  const { engine } = createEngine();
  const task = await engine.createTask({ title: '手写 handoff' });
  await engine.start(task.id);
  await assert.rejects(
    () => engine.submitHandoff(task.id, { nodeId: 'development', result: 'passed', summary: 'wrong' }),
    /does not match current node/,
  );
  const passed = await engine.submitHandoff(task.id, { result: 'passed', summary: 'ok' });
  assert.equal(passed.handoff.nodeId, 'product');
  assert.equal(passed.task.state.currentAction, 'do');
});

test('manual 节点不能直接 run', async () => {
  const { engine } = createEngine();
  const task = await engine.createTask({ title: 'manual' });
  await engine.start(task.id);
  for (let i = 0; i < 9; i += 1) {
    await engine.run(task.id);
  }
  const beforeManual = await engine.getTask(task.id);
  assert.equal(beforeManual.state.currentNodeId, 'archive');
  assert.equal(beforeManual.state.currentAction, null);
  await assert.rejects(() => engine.run(task.id), /manual node/);
});

test('阻断后可通过 resume 恢复当前动作', async () => {
  const runner = createScriptedSkillRunner([
    { result: 'passed' as const, summary: 'in' },
    { result: 'needs_human' as const, summary: '等待人工确认' },
    { result: 'passed' as const, summary: 'do 恢复后通过' },
  ].map((step) => () => step));
  const { engine } = createEngine(runner);
  const task = await engine.createTask({ title: '恢复任务' });
  await engine.start(task.id);
  await engine.run(task.id);
  const blocked = await engine.run(task.id);
  assert.equal(blocked.task.state.status, 'blocked');
  assert.equal(blocked.task.state.currentAction, 'do');
  const resumed = await engine.resume(task.id);
  assert.equal(resumed.state.status, 'in_progress');
  assert.equal(resumed.state.currentAction, 'do');
  const next = await engine.run(task.id);
  assert.equal(next.task.state.status, 'in_progress');
  assert.equal(next.task.state.currentAction, 'out');
});
