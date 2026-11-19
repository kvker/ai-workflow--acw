import { randomBytes } from 'node:crypto';
import { isRecord } from '../../types.js';
import type { RuntimeEvent } from './agentEventMapper.js';
import type { RuntimeClient } from './runtimeTypes.js';

const { spawn } = require('node:child_process') as typeof import('node:child_process');

const DEFAULT_USERNAME = 'opencode';

interface V2CompatOptions {
  baseUrl?: string;
  password?: string;
  username?: string;
}

interface HostedServerHandle {
  password: string;
  server: { close(): void; url: string };
  username: string;
}

function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
}

/** 启动 V2 本地 server，等待监听地址输出后返回连接参数。 */
async function startHostedV2Server(options: { hostname: string; port: number; timeout: number }): Promise<HostedServerHandle> {
  const username = DEFAULT_USERNAME;
  const password = randomBytes(24).toString('hex');
  const env = { ...process.env, OPENCODE_SERVER_USERNAME: username, OPENCODE_SERVER_PASSWORD: password };
  const proc = spawn('opencode', ['serve', `--hostname=${options.hostname}`, `--port=${options.port}`], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const url = await new Promise<string>((resolve, reject) => {
    let output = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { proc.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error(`等待 Agent runtime V2 启动超时（${options.timeout}ms）。`));
    }, options.timeout);
    const finish = (error?: Error, value?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value as string);
    };
    const scan = (chunk: unknown) => {
      output += String(chunk);
      const match = output.match(/server listening on\s+(https?:\/\/\S+)/);
      if (match) finish(undefined, match[1]);
    };
    proc.stdout?.on('data', scan);
    proc.stderr?.on('data', (chunk: unknown) => { output += String(chunk); });
    proc.on('error', (error: Error) => finish(error));
    proc.on('exit', (code: number | null) => finish(new Error(`Agent runtime V2 进程退出（code=${code}）。\n${output}`)));
  });

  return {
    server: {
      url,
      close: () => {
        try { proc.kill('SIGTERM'); } catch { /* ignore */ }
      },
    },
    username,
    password,
  };
}

/** 用 V2 客户端构造符合既有 gateway 调用契约的客户端封装。 */
async function createV2CompatClient(options: V2CompatOptions): Promise<RuntimeClient> {
  const mod = (await import('@opencode/client')) as unknown as { OpenCode: { make(options: unknown): unknown } };
  const headers = options.username && options.password
    ? { authorization: basicAuthHeader(options.username, options.password) }
    : undefined;
  const v2 = mod.OpenCode.make({ baseUrl: options.baseUrl, ...(headers ? { headers } : {}) }) as V2ClientLike;
  return wrapV2Client(v2);
}

interface V2ClientLike {
  any?: unknown;
  [key: string]: any;
}

function wrapV2Client(v2: V2ClientLike): RuntimeClient {
  const client = {
    event: {
      async subscribe(input?: unknown) {
        const options = isRecord(input) ? input : {};
        const stream = v2.event.subscribe(options.signal ? { signal: options.signal } : undefined);
        return { stream };
      },
    },
    session: {
      async create(input?: unknown) {
        const source = isRecord(input) ? input : {};
        const query = isRecord(source.query) ? source.query : {};
        const body = isRecord(source.body) ? source.body : {};
        const directory = typeof query.directory === 'string' ? query.directory : undefined;
        const title = typeof body.title === 'string' ? body.title : undefined;
        const created = await v2.session.create({
          ...(directory ? { location: { directory } } : {}),
          ...(title ? { title } : {}),
        });
        return { data: { id: String(created?.id || '') } };
      },
      async prompt(input?: unknown) {
        return promptAsync(input);
      },
      async promptAsync(input?: unknown) {
        return promptAsync(input);
      },
      async messages(input?: unknown) {
        const source = isRecord(input) ? input : {};
        const path = isRecord(source.path) ? source.path : {};
        const sessionID = String(path.id || '');
        const result = await v2.message.list({ sessionID, order: 'asc', limit: 500 });
        return { data: mapV2Messages(result?.data, sessionID) };
      },
      async status(input?: unknown) {
        const source = isRecord(input) ? input : {};
        const query = isRecord(source.query) ? source.query : {};
        try {
          const active = await v2.session.active();
          const data: Record<string, { type: string }> = {};
          if (isRecord(active)) {
            for (const key of Object.keys(active)) data[key] = { type: 'busy' };
          }
          if (typeof query.directory === 'string') void query.directory;
          return { data };
        } catch {
          return { data: {} };
        }
      },
      async abort(input?: unknown) {
        const source = isRecord(input) ? input : {};
        const path = isRecord(source.path) ? source.path : {};
        try {
          await v2.session.interrupt({ sessionID: String(path.id || '') });
        } catch { /* ignore */ }
        return { data: true };
      },
      async fork(input?: unknown) {
        const source = isRecord(input) ? input : {};
        const path = isRecord(source.path) ? source.path : {};
        const body = isRecord(source.body) ? source.body : {};
        const before = typeof body.messageID === 'string' ? body.messageID : undefined;
        const forked = await v2.session.fork({
          sessionID: String(path.id || ''),
          ...(before ? { before } : {}),
        });
        return { data: { id: String(forked?.id || '') } };
      },
    },
  } as unknown as RuntimeClient;

  async function promptAsync(input?: unknown) {
    const source = isRecord(input) ? input : {};
    const path = isRecord(source.path) ? source.path : {};
    const body = isRecord(source.body) ? source.body : {};
    const sessionID = String(path.id || '');
    const model = pickModel(body);
    if (model) {
      try { await v2.session.switchModel({ sessionID, model }); } catch { /* keep default model */ }
    }
    const text = buildPromptText(body);
    const files = buildPromptFiles(body);
    await v2.session.prompt({ sessionID, text, ...(files.length > 0 ? { files } : {}) });
    return { data: undefined };
  }

  return client;
}

function pickModel(body: Record<string, unknown>): { id: string; providerID: string } | undefined {
  const model = isRecord(body.model) ? body.model : undefined;
  if (!model) return undefined;
  const providerID = String(model.providerID || '').trim();
  const modelID = String(model.modelID || model.id || '').trim();
  if (!providerID || !modelID) return undefined;
  // V2 只认模型配置里声明的 variant；服务默认的 "medium" 在未定义变体时会被拒绝，故只切换模型。
  return { providerID, id: modelID };
}

function buildPromptText(body: Record<string, unknown>): string {
  const parts = Array.isArray(body.parts) ? body.parts : [];
  const text = parts
    .filter((part) => isRecord(part) && part.type === 'text')
    .map((part) => String((part as Record<string, unknown>).text ?? ''))
    .join('\n\n');
  const system = typeof body.system === 'string' ? body.system.trim() : '';
  return system ? `${system}\n\n${text}` : text;
}

function buildPromptFiles(body: Record<string, unknown>): Array<{ name?: string; uri: string }> {
  const parts = Array.isArray(body.parts) ? body.parts : [];
  return parts
    .filter((part) => isRecord(part) && part.type === 'file' && typeof (part as Record<string, unknown>).url === 'string')
    .map((part) => {
      const record = part as Record<string, unknown>;
      const name = typeof record.filename === 'string' && record.filename ? record.filename : undefined;
      return name ? { uri: String(record.url), name } : { uri: String(record.url) };
    })
    .filter((file) => file.uri);
}

function mapV2Messages(data: unknown, sessionID: string): Array<Record<string, unknown>> {
  const messages = Array.isArray(data) ? data : [];
  let lastUserId = '';
  return messages.map((message) => {
    const record = isRecord(message) ? message : {};
    const id = String(record.id || '');
    if (record.type === 'user') {
      lastUserId = id;
      const text = record.text === undefined ? undefined : String(record.text);
      return { info: { id, role: 'user', sessionID }, parts: text === undefined ? [] : [{ type: 'text', text }] };
    }
    if (record.type === 'assistant') {
      const content = Array.isArray(record.content) ? record.content : [];
      const parts = content
        .filter((item) => isRecord(item) && item.type === 'text')
        .map((item) => ({ type: 'text', text: String((item as Record<string, unknown>).text || '') }));
      return { info: { id, role: 'assistant', parentID: lastUserId || undefined, sessionID, error: record.error }, parts };
    }
    return { info: { id, role: typeof record.type === 'string' ? record.type : 'system', sessionID }, parts: [] };
  });
}

/** 把 V2 事件转换为既有 lifecycle/mapper 理解的内部事件；已是内部形状的（含 properties）原样透传。 */
function toInternalRuntimeEvents(event: unknown, runtime: { currentUserMessageId?: string | null }): RuntimeEvent[] {
  if (!isRecord(event)) return [];
  if (isRecord(event.properties)) return [event as RuntimeEvent];

  const type = typeof event.type === 'string' ? event.type : '';
  const data = isRecord(event.data) ? (event.data as Record<string, unknown>) : {};
  const sessionID = typeof data.sessionID === 'string' ? data.sessionID : undefined;

  switch (type) {
    case 'session.inbox.enqueued':
    case 'session.inbox.delivered': {
      const id = String(data.inboxID || '');
      if (!id) return [];
      return [{ type: 'message.updated', properties: { sessionID, info: { id, sessionID, role: 'user' } } }];
    }
    case 'session.step.started': {
      const id = String(data.assistantMessageID || '');
      if (!id) return [];
      return [{
        type: 'message.updated',
        properties: { sessionID, info: { id, sessionID, role: 'assistant', parentID: runtime.currentUserMessageId || undefined } },
      }];
    }
    case 'session.text.delta': {
      const assistantMessageID = String(data.assistantMessageID || '');
      if (!assistantMessageID) return [];
      const delta = String(data.delta ?? '');
      return [{ type: 'session.next.text.delta', properties: { sessionID, assistantMessageID, textID: `text-${Number(data.ordinal ?? 0)}`, delta } }];
    }
    case 'session.reasoning.delta': {
      const assistantMessageID = String(data.assistantMessageID || '');
      if (!assistantMessageID) return [];
      const delta = String(data.delta ?? '');
      return [{ type: 'session.next.reasoning.delta', properties: { sessionID, assistantMessageID, reasoningID: `reasoning-${Number(data.ordinal ?? 0)}`, delta } }];
    }
    case 'session.tool.called':
      return mapV2ToolEvent(data, sessionID, 'running');
    case 'session.tool.success':
      return mapV2ToolEvent(data, sessionID, 'completed');
    case 'session.tool.failed':
      return mapV2ToolEvent(data, sessionID, 'error');
    case 'permission.asked': {
      const id = String(data.id || '');
      if (!id) return [];
      const action = String(data.action || '');
      return [{ type: 'permission.updated', properties: { id, sessionID, type: action, title: String(data.message || action || '需要确认'), metadata: data.metadata } }];
    }
    case 'permission.replied':
      return [{ type: 'permission.replied', properties: { sessionID, permissionID: String(data.requestID || ''), response: data.reply } }];
    case 'session.status': {
      const status = isRecord(data.status) ? data.status : {};
      return [{ type: 'session.status', properties: { sessionID, status: { type: String(status.type || '') } } }];
    }
    case 'session.execution.succeeded':
    case 'session.idle':
      return [{ type: 'session.idle', properties: { sessionID } }];
    case 'session.execution.failed':
      return [{ type: 'session.error', properties: { sessionID, error: data.error } }];
    default:
      return [];
  }
}

function mapV2ToolEvent(data: Record<string, unknown>, sessionID: string | undefined, status: 'running' | 'completed' | 'error'): RuntimeEvent[] {
  const id = String(data.id || '');
  if (!id) return [];
  const assistantMessageID = String(data.assistantMessageID || '');
  const state: Record<string, unknown> = { status, title: '工具调用' };
  if (status === 'completed' && data.content !== undefined) {
    state.output = typeof data.content === 'string' ? data.content : JSON.stringify(data.content);
  }
  if (status === 'error') {
    state.error = isRecord(data.error) ? String(data.error.message || '') : String(data.error || '');
  }
  return [{
    type: 'message.part.updated',
    properties: {
      sessionID,
      part: { id, messageID: assistantMessageID, sessionID, type: 'tool', tool: '', callID: id, state },
    },
  }];
}

export {
  createV2CompatClient,
  startHostedV2Server,
  toInternalRuntimeEvents,
};
export type { HostedServerHandle };
