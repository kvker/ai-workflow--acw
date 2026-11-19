import type { RuntimeTask } from './types';

/**
 * Meta-framework task store port.
 *
 * The runtime only depends on this interface. The default adapter below is a
 * fixed/in-memory stub so the architecture can run without a database.
 *
 * Real integration: implement the same three methods over your task table.
 * Suggested table name: `tasks`; an existing system may call it `ops_tasks`.
 * Keep one task model; map the table columns to RuntimeTask instead of adding
 * another task shape. A real adapter should be async and transaction-safe.
 */
export interface RuntimeTaskStore {
  get(id: string): Promise<RuntimeTask | undefined>;
  list(): Promise<RuntimeTask[]>;
  save(task: RuntimeTask): Promise<void>;
}

/**
 * Fixed-value adapter stub.
 * It returns cloned in-memory tasks and keeps writes in the same map.
 * Replace this function with a real `tasks` table adapter when wiring storage.
 */
export function createFixedTaskStore(seed: RuntimeTask[] = []): RuntimeTaskStore {
  const tasks = new Map(seed.map((task) => [task.id, structuredClone(task)]));

  return {
    async get(id) {
      const task = tasks.get(id);
      return task ? structuredClone(task) : undefined;
    },
    async list() {
      return [...tasks.values()].map((task) => structuredClone(task));
    },
    async save(task) {
      tasks.set(task.id, structuredClone(task));
    },
  };
}
