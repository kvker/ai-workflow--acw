import fs from 'node:fs/promises';
import path from 'node:path';
import type { Task } from '../domain/types';

export interface TaskStore {
  get(taskId: string): Promise<Task | undefined>;
  list(): Promise<Task[]>;
  save(task: Task): Promise<void>;
}

export class InMemoryTaskStore implements TaskStore {
  private readonly tasks = new Map<string, Task>();

  async get(taskId: string): Promise<Task | undefined> {
    return this.tasks.get(taskId);
  }

  async list(): Promise<Task[]> {
    return [...this.tasks.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async save(task: Task): Promise<void> {
    this.tasks.set(task.id, task);
  }
}

/**
 * 最小文件存储：一个 JSON 文件保存全部任务，写入时先写临时文件再原子替换。
 * 生产环境可以替换为数据库实现，只要满足 TaskStore 契约。
 */
export class FileTaskStore implements TaskStore {
  private cache: Map<string, Task> | null = null;

  constructor(private readonly filePath: string) {}

  async get(taskId: string): Promise<Task | undefined> {
    const tasks = await this.load();
    return tasks.get(taskId);
  }

  async list(): Promise<Task[]> {
    const tasks = await this.load();
    return [...tasks.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async save(task: Task): Promise<void> {
    const tasks = await this.load();
    tasks.set(task.id, task);
    await this.persist(tasks);
  }

  private async load(): Promise<Map<string, Task>> {
    if (this.cache) return this.cache;
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      const tasks = Array.isArray(parsed) ? parsed.filter(isTask) : [];
      this.cache = new Map(tasks.map((task) => [task.id, task]));
    } catch (error) {
      if (isNodeError(error) && error.code === 'ENOENT') {
        this.cache = new Map();
      } else {
        throw error;
      }
    }
    return this.cache;
  }

  private async persist(tasks: Map<string, Task>): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.${process.pid}.tmp`;
    await fs.writeFile(temporary, `${JSON.stringify([...tasks.values()], null, 2)}\n`, 'utf8');
    await fs.rename(temporary, this.filePath);
  }
}

function isTask(value: unknown): value is Task {
  return Boolean(value)
    && typeof value === 'object'
    && typeof (value as Task).id === 'string'
    && typeof (value as Task).title === 'string';
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error !== null && typeof error === 'object' && 'code' in error;
}
