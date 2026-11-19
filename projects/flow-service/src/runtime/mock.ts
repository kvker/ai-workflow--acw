import { createRuntimeHarness, makeTask } from './harness';

/**
 * Mock-only entry point.
 *
 * It proves the architecture flow end to end:
 *   1. normal task: prd -> development -> testing -> archive
 *   2. soft rejection: prd/out rejected once, then rework and pass
 *   3. failure limit: testing/out rejected 3 times -> human_needed -> resume
 *
 * Every step is printed as one JSONL line. LLM / Intent are fake; see comments
 * in llm.ts / intent.ts for the real integration points.
 */
async function main(): Promise<void> {
  const harness = await createRuntimeHarness({
    echo: true,
    behavior: {
      reject: {
        'task-2:prd/out': 1,
        'task-3:testing/out': 3,
      },
    },
    tasks: [
      makeTask('task-1', '正常任务', '生成一个可验证的小功能。'),
      makeTask('task-2', '软拦截返工任务', 'PRD 首次内容不合格，返工后再通过。'),
      makeTask('task-3', '失败上限任务', '测试报告连续被拒，进入 human_needed。'),
    ],
  });

  try {
    const processed = await harness.worker.runUntilIdle();
    harness.logger.event('mock.worker.done', { processed });

    for (const task of await harness.engine.listTasks()) {
      harness.logger.event('mock.task.state', {
        taskId: task.id,
        status: task.status,
        failedCount: task.failedCount,
        lastError: task.lastError,
      });
    }

    for (const taskId of ['task-1', 'task-2']) {
      const task = await harness.engine.getTask(taskId);
      if (task.status === 'archive') await harness.engine.confirmArchive(taskId);
    }

    const blocked = await harness.engine.getTask('task-3');
    harness.logger.event('mock.human.required', {
      taskId: blocked.id,
      status: blocked.status,
      lastError: blocked.lastError,
    });

    await harness.engine.resume('task-3', {
      from: 'testing/do',
      feedback: 'fix the test report and rerun testing',
    });
    await harness.worker.runUntilIdle();

    const resumed = await harness.engine.getTask('task-3');
    if (resumed.status === 'archive') await harness.engine.confirmArchive('task-3');

    harness.logger.event('mock.summary', {
      tasks: (await harness.engine.listTasks()).map((task) => ({
        id: task.id,
        status: task.status,
        failedCount: task.failedCount,
      })),
      handoffs: harness.engine.handoffs.length,
    });
  } finally {
    await harness.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
