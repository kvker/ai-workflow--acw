import fs from 'node:fs/promises';
import path from 'node:path';
import type { Handoff } from '../domain/types';

export interface HandoffStore {
  save(handoff: Handoff): Promise<void>;
  list(taskId: string): Promise<Handoff[]>;
}

export class InMemoryHandoffStore implements HandoffStore {
  private readonly handoffs: Handoff[] = [];

  async save(handoff: Handoff): Promise<void> {
    this.handoffs.push(handoff);
  }

  async list(taskId: string): Promise<Handoff[]> {
    return this.handoffs.filter((handoff) => handoff.taskId === taskId);
  }
}

export class FileHandoffStore implements HandoffStore {
  constructor(private readonly directory: string) {}

  async save(handoff: Handoff): Promise<void> {
    const taskDirectory = path.join(this.directory, handoff.taskId);
    await fs.mkdir(taskDirectory, { recursive: true });
    const stamp = handoff.generatedAt.replace(/[:.]/g, '-');
    const fileName = `${handoff.nodeId}-${handoff.action}-${stamp}.json`;
    const temporary = path.join(taskDirectory, `${fileName}.${process.pid}.tmp`);
    await fs.writeFile(temporary, `${JSON.stringify(handoff, null, 2)}\n`, 'utf8');
    await fs.rename(temporary, path.join(taskDirectory, fileName));
  }

  async list(taskId: string): Promise<Handoff[]> {
    const taskDirectory = path.join(this.directory, taskId);
    let entries: string[] = [];
    try {
      entries = await fs.readdir(taskDirectory);
    } catch (error) {
      if (isNodeError(error) && error.code === 'ENOENT') return [];
      throw error;
    }
    const handoffs: Handoff[] = [];
    for (const entry of entries.sort()) {
      if (!entry.endsWith('.json')) continue;
      const raw = await fs.readFile(path.join(taskDirectory, entry), 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (isHandoff(parsed)) handoffs.push(parsed);
    }
    return handoffs;
  }
}

function isHandoff(value: unknown): value is Handoff {
  return Boolean(value)
    && typeof value === 'object'
    && typeof (value as Handoff).taskId === 'string'
    && typeof (value as Handoff).nodeId === 'string'
    && typeof (value as Handoff).action === 'string';
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error !== null && typeof error === 'object' && 'code' in error;
}
