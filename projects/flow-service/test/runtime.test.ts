import assert from 'node:assert/strict';
import test from 'node:test';
import { createRuntimeHarness, makeTask, type RuntimeHarness } from '../src/runtime/harness';

async function withHarness(
  options: Parameters<typeof createRuntimeHarness>[0],
  run: (harness: RuntimeHarness) => Promise<void>,
): Promise<void> {
  const harness = await createRuntimeHarness(options);
  try {
    await run(harness);
  } finally {
    await harness.close();
  }
}

test('normal task reaches archive and can be confirmed', async () => {
  await withHarness({ tasks: [makeTask('task-1', '正常任务', '实现一个小功能。')] }, async (harness) => {
    const processed = await harness.worker.runUntilIdle();
    assert.equal(processed, 1);

    const task = await harness.engine.getTask('task-1');
    assert.equal(task.status, 'archive');
    assert.equal(task.failedCount, 0);
    await harness.engine.confirmArchive('task-1');
    assert.equal((await harness.engine.getTask('task-1')).status, 'archived');
    assert.ok(harness.lines.some((line) => line.includes('"event":"node.result"')));
    assert.ok(harness.lines.some((line) => line.includes('"event":"task.archive"')));
  });
});

test('soft rejection reworks the same node and then passes', async () => {
  await withHarness({
    behavior: { reject: { 'task-2:product/out': 1 } },
    tasks: [makeTask('task-2', '软拦截任务', 'PRD 首次不合格，返工后通过。')],
  }, async (harness) => {
    await harness.worker.runUntilIdle();

    const task = await harness.engine.getTask('task-2');
    assert.equal(task.status, 'archive');
    assert.equal(task.failedCount, 1);
    const productOut = harness.engine.handoffs.filter((handoff) => handoff.nodeId === 'product' && handoff.action === 'out');
    assert.equal(productOut.length, 2);
    assert.equal(productOut[0]?.result, 'rejected');
    assert.equal(productOut[1]?.result, 'passed');
    assert.ok(harness.lines.some((line) => line.includes('"event":"artifact.soft.judge"')));
  });
});

test('failure limit becomes human_needed and resume clears the counter', async () => {
  await withHarness({
    behavior: { reject: { 'task-3:test/out': 3 } },
    tasks: [makeTask('task-3', '失败上限任务', '测试报告连续被拒。')],
  }, async (harness) => {
    await harness.worker.runUntilIdle();

    const blocked = await harness.engine.getTask('task-3');
    assert.equal(blocked.status, 'human_needed');
    assert.equal(blocked.failedCount, 3);
    assert.ok(harness.lines.some((line) => line.includes('"event":"human.needed"')));

    await harness.engine.resume('task-3', {
      from: 'test/do',
      feedback: 'fix the report',
    });
    const resumed = await harness.engine.getTask('task-3');
    assert.equal(resumed.status, 'pending');
    assert.equal(resumed.failedCount, 0);
    assert.equal(resumed.lastError, 'fix the report');
    assert.equal(resumed.currentNodeId, 'test');
    assert.equal(resumed.currentAction, 'do');

    await harness.worker.runUntilIdle();
    assert.equal((await harness.engine.getTask('task-3')).status, 'archive');
    assert.equal((await harness.engine.getTask('task-3')).failedCount, 0);
  });
});

test('hard gate rejects an empty artifact before the soft gate', async () => {
  await withHarness({
    behavior: { emptyGenerate: { 'task-4:product/do': 1 } },
    tasks: [makeTask('task-4', '硬拦截任务', '首次 PRD 为空。')],
  }, async (harness) => {
    await harness.worker.runUntilIdle();

    const task = await harness.engine.getTask('task-4');
    assert.equal(task.status, 'archive');
    const productOut = harness.engine.handoffs.filter((handoff) => handoff.nodeId === 'product' && handoff.action === 'out');
    assert.equal(productOut.length, 2);
    assert.equal(productOut[0]?.result, 'rejected');
    assert.ok(harness.lines.some((line) => line.includes('"event":"artifact.hard.failed"')));
  });
});

test('Intent is optional and LLM remains the judge', async () => {
  await withHarness({ tasks: [makeTask('task-5', 'Intent 可选', '验证 Intent 只作为提效。')] }, async (harness) => {
    await harness.worker.runUntilIdle();

    const productOut = harness.engine.handoffs.find((handoff) => handoff.nodeId === 'product' && handoff.action === 'out');
    const testOut = harness.engine.handoffs.find((handoff) => handoff.nodeId === 'test' && handoff.action === 'out');
    assert.equal(productOut?.outputs.intentUsed, true);
    assert.equal(testOut?.outputs.intentUsed, false);
    assert.equal(productOut?.outputs.judge, 'llm');
    assert.equal(testOut?.outputs.judge, 'llm');
  });
});

test('runtime host owns handler registration and cleanup', async () => {
  const harness = await createRuntimeHarness({ tasks: [makeTask('task-6', 'handler 生命周期', '验证 handler 注册与清理。')] });
  try {
    assert.ok(harness.registry.names().length > 0);
    await harness.close();
    assert.equal(harness.registry.names().length, 0);
  } finally {
    await harness.close();
  }
});
