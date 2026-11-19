import { createCordisRuntimeHost, type CordisRuntimeHost } from './cordisHost';
import { RuntimeEngine, type CreateRuntimeTaskInput } from './engine';
import { FlowRunner } from './flowRunner';
import { createMockIntent } from './intent';
import { createMockLlm, type MockBehavior } from './llm';
import { RunLogger } from './logger';
import { createDefaultNodeSpecs } from './nodes';
import { SkillRegistry } from './registry';
import { TaskWorker } from './taskWorker';

export interface RuntimeHarness {
  engine: RuntimeEngine;
  worker: TaskWorker;
  host: CordisRuntimeHost;
  registry: SkillRegistry;
  logger: RunLogger;
  lines: string[];
  close(): Promise<void>;
}

export async function createRuntimeHarness(options: {
  behavior?: MockBehavior;
  tasks?: CreateRuntimeTaskInput[];
  echo?: boolean;
} = {}): Promise<RuntimeHarness> {
  const lines: string[] = [];
  const logger = new RunLogger((line) => {
    lines.push(line);
    if (options.echo) console.log(line);
  });
  const registry = new SkillRegistry();
  const llm = createMockLlm(options.behavior);
  const intent = createMockIntent();
  const host = await createCordisRuntimeHost({
    registry,
    specs: createDefaultNodeSpecs(),
    deps: { llm, intent, logger },
  });
  const engine = new RuntimeEngine({ skillRunner: host.skillRunner, logger });
  const flowRunner = new FlowRunner(engine, logger);
  const worker = new TaskWorker({ engine, flowRunner, logger });

  for (const task of options.tasks ?? []) {
    await engine.createTask(task);
  }

  let closed = false;
  return {
    engine,
    worker,
    host,
    registry,
    logger,
    lines,
    close: async () => {
      if (closed) return;
      closed = true;
      await host.close();
    },
  };
}

export function makeTask(id: string, title: string, description: string): CreateRuntimeTaskInput {
  return { id, title, description };
}
