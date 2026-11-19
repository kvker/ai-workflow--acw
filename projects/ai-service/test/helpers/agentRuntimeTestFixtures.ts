export interface HostedRuntimeConfig {
  runtimeBaseUrl: string;
  runtimeHostname: string;
  runtimePort: number;
  runtimeProviderId: string;
  runtimeStartTimeoutMs: number;
}

export interface HostedStartOptions {
  hostname: string;
  port: number;
  timeout: number;
}

export interface AgentEvent {
  type: string;
  code?: string;
  isModelVisibleTurn?: boolean;
  itemId?: string;
  message?: string;
  rawItemType?: string;
  role?: string;
  text?: string;
  title?: string;
  turnId?: string;
  [key: string]: unknown;
}

export interface TestSession {
  id: string;
  demandId: string;
  workspaceId: string;
  workspacePath?: string;
  cwd: string;
  model: string;
  status: string;
  metadata: Record<string, unknown>;
  activeTurnId?: string | null;
  runtimeRecoveredAt?: string;
  runtimeSessionId?: string;
  [key: string]: unknown;
}

export interface PromptAsyncInput {
  path: { id: string };
  body: {
    messageID?: string;
    parts: Array<{ text?: string; type?: string; [key: string]: unknown }>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface ForkInput {
  path: { id: string };
  body: { messageID?: string; [key: string]: unknown };
  [key: string]: unknown;
}

interface SubscribeOptions {
  signal?: AbortSignal;
}

interface GenericCallInput {
  [key: string]: unknown;
}

export interface FakeClient {
  calls: {
    abort: GenericCallInput[];
    fork: ForkInput[];
    promptAsync: PromptAsyncInput[];
    status: GenericCallInput[];
  };
  sessionStatus: string;
  event: {
    subscribe(options?: SubscribeOptions): Promise<{ stream: AsyncEventQueue<unknown> }>;
  };
  session: {
    abort(input: GenericCallInput): Promise<{ data: boolean }>;
    create(): Promise<{ data: { id: string } }>;
    fork(input: ForkInput): Promise<{ data: { id: string } }>;
    messages(): Promise<{ data: unknown[] }>;
    status(input: GenericCallInput): Promise<{ data: Record<string, { type: string }> }>;
    promptAsync(input: PromptAsyncInput): Promise<{ data: undefined }>;
  };
  postSessionIdPermissionsPermissionId(): Promise<{ data: boolean }>;
}

export interface FakeV2Client {
  calls: { subscribe: SubscribeOptions[] };
  v2: {
    event: {
      subscribe(options?: SubscribeOptions): Promise<{ stream: AsyncEventQueue<unknown> }>;
    };
  };
}

export function createHostedConfig(port: number): HostedRuntimeConfig {
  return {
    runtimeBaseUrl: '',
    runtimeHostname: '127.0.0.1',
    runtimePort: port,
    runtimeProviderId: '',
    runtimeStartTimeoutMs: 1000,
  };
}

export function createStorageState() {
  const events: AgentEvent[] = [];
  const session: TestSession = {
    id: 'platform-session',
    demandId: '101',
    workspaceId: 'demand:101',
    cwd: '/tmp/workspace',
    model: '',
    status: 'idle',
    metadata: {},
  };
  return {
    events,
    session,
    storage: {
      appendEvent(_sessionId: string, event: AgentEvent) {
        events.push(event);
        return event;
      },
      async getEvents() {
        return events;
      },
      getSession() {
        return session;
      },
      updateSession(_sessionId: string, patch: Record<string, unknown>) {
        Object.assign(session, patch);
        return session;
      },
    },
  };
}

export function createFakeClient(eventQueue: AsyncEventQueue<unknown>): FakeClient {
  const calls: FakeClient['calls'] = { abort: [], fork: [], promptAsync: [], status: [] };
  const client: FakeClient = {
    calls,
    sessionStatus: 'idle',
    event: {
      async subscribe({ signal }: SubscribeOptions = {}) {
        signal?.addEventListener('abort', () => eventQueue.end(), { once: true });
        return { stream: eventQueue };
      },
    },
    session: {
      async abort(input: GenericCallInput) {
        calls.abort.push(input);
        return { data: true };
      },
      async create() {
        return { data: { id: 'ses-runtime' } };
      },
      async fork(input: ForkInput) {
        calls.fork.push(input);
        return { data: { id: 'ses-forked' } };
      },
      async messages() {
        return { data: [] };
      },
      async status(input: GenericCallInput) {
        calls.status.push(input);
        return { data: { 'ses-runtime': { type: client.sessionStatus } } };
      },
      async promptAsync(input: PromptAsyncInput) {
        calls.promptAsync.push(input);
        return { data: undefined };
      },
    },
    async postSessionIdPermissionsPermissionId() {
      return { data: true };
    },
  };
  return client;
}

export function createFakeV2Client(eventQueue: AsyncEventQueue<unknown>): FakeV2Client {
  const calls: FakeV2Client['calls'] = { subscribe: [] };
  return {
    calls,
    v2: {
      event: {
        async subscribe(options: SubscribeOptions = {}) {
          calls.subscribe.push(options);
          options.signal?.addEventListener('abort', () => eventQueue.end(), { once: true });
          return { stream: eventQueue };
        },
      },
    },
  };
}

export function createAssistantMessageEvent(messageId: string, parentID: string | undefined) {
  return {
    type: 'message.updated',
    properties: {
      info: { id: messageId, sessionID: 'ses-runtime', role: 'assistant', parentID },
    },
  };
}

export function createAssistantTextEvent(messageId: string, partId: string, text: string) {
  return {
    type: 'message.part.updated',
    properties: {
      delta: text,
      part: { id: partId, messageID: messageId, sessionID: 'ses-runtime', type: 'text', text },
    },
  };
}

export function createV2TextDeltaEvent(messageId: string, textId: string, delta: string) {
  return {
    id: `evt-${messageId}-${textId}-${delta.length}`,
    type: 'session.next.text.delta',
    data: {
      timestamp: Date.now(),
      sessionID: 'ses-runtime',
      assistantMessageID: messageId,
      textID: textId,
      delta,
    },
  };
}

interface QueueWaiter<T> {
  resolve(result: IteratorResult<T>): void;
  reject(reason?: unknown): void;
}

export class AsyncEventQueue<T = unknown> implements AsyncIterableIterator<T> {
  private readonly values: T[] = [];
  private readonly waiters: QueueWaiter<T>[] = [];
  private ended = false;
  private failure: unknown;

  push(value: T): void {
    const waiter = this.waiters.shift();
    if (waiter) waiter.resolve({ done: false, value });
    else this.values.push(value);
  }

  end(): void {
    this.ended = true;
    this.waiters.splice(0).forEach(({ resolve }) => resolve({ done: true, value: undefined }));
  }

  fail(error: unknown): void {
    this.failure = error;
    this.waiters.splice(0).forEach(({ reject }) => reject(error));
  }

  [Symbol.asyncIterator](): AsyncIterableIterator<T> {
    return this;
  }

  next(): Promise<IteratorResult<T>> {
    if (this.values.length > 0) {
      return Promise.resolve({ done: false, value: this.values.shift() as T });
    }
    if (this.failure !== undefined) return Promise.reject(this.failure);
    if (this.ended) return Promise.resolve({ done: true, value: undefined });
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }
}

export async function waitFor(predicate: () => boolean, timeoutMs = 1000): Promise<void> {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) throw new Error('等待异步事件超时');
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
}
