import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http, {
  type IncomingHttpHeaders,
  type RequestOptions,
  type Server,
} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import express, { type Express } from 'express';
import test, { type TestContext } from 'node:test';
import type {
  AgentRuntimeGateway,
  AgentService,
  OpaqueMetadata,
  SessionStore,
} from '../src/types.js';

const execFileAsync = promisify(execFile);
const { createAgentModule } = require('../src/app/createAgentModule') as typeof import('../src/app/createAgentModule');
const { createApp } = require('../src/app/createApp') as typeof import('../src/app/createApp');
const { prepareAgentRuntimeEnvironment } = require('../src/config/prepareAgentRuntimeEnvironment') as typeof import('../src/config/prepareAgentRuntimeEnvironment');
const { getWorkspaceRoot } = require('../src/config/workspaceConfig') as typeof import('../src/config/workspaceConfig');
const { createAgentRouter } = require('../src/routes/agent') as typeof import('../src/routes/agent');

interface HttpTestResponse {
  body: string;
  headers: IncomingHttpHeaders;
  statusCode: number;
}

async function listen(app: Express): Promise<Server> {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

function request(server: Server, options: RequestOptions, body?: string | Buffer): Promise<HttpTestResponse> {
  const address = server.address();
  assert.ok(address && typeof address !== 'string', '测试服务必须监听 TCP 端口。');
  return new Promise<HttpTestResponse>((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: address.port, ...options }, (res) => {
      let responseBody = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => { responseBody += chunk; });
      res.on('end', () => resolve({
        statusCode: res.statusCode ?? 0,
        headers: res.headers,
        body: responseBody,
      }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function close(server: Server): Promise<void> {
  return new Promise<void>((resolve, reject) => server.close((error) => {
    if (!error || (error as NodeJS.ErrnoException).code === 'ERR_SERVER_NOT_RUNNING') resolve();
    else reject(error);
  }));
}

function notImplemented(): never {
  throw new Error('测试替身未实现该操作。');
}

function createAgentServiceStub(overrides: Partial<AgentService> = {}): AgentService {
  return {
    createAgentSession: notImplemented,
    deleteAgentSession: notImplemented,
    forkTurn: notImplemented,
    interrupt: notImplemented,
    listAgentSessions: notImplemented,
    listEvents: notImplemented,
    listSuggestions: notImplemented,
    readSessionFile: notImplemented,
    rebindAgentSessions: notImplemented,
    saveClipboardFile: notImplemented,
    searchAgentSessions: notImplemented,
    startTurn: notImplemented,
    streamEvents: notImplemented,
    updateSessionMetadata: notImplemented,
    ...overrides,
  };
}

function createRuntimeGatewayStub(overrides: Partial<AgentRuntimeGateway> = {}): AgentRuntimeGateway {
  return {
    dispose: async () => undefined,
    discardRuntime: () => undefined,
    forkRuntimeSession: notImplemented,
    interrupt: notImplemented,
    startTurn: notImplemented,
    ...overrides,
  };
}

function createSessionStoreStub(overrides: Partial<SessionStore> = {}): SessionStore {
  return {
    appendEvent: notImplemented,
    appendEvents: notImplemented,
    createSession: notImplemented,
    deleteSession: notImplemented,
    dispose: async () => undefined,
    flushSessionPersistence: notImplemented,
    getEvents: notImplemented,
    getEventsPage: notImplemented,
    getSession: notImplemented,
    hydrateSessions: async () => 0,
    listSessions: notImplemented,
    rebindWorkspaceSessions: notImplemented,
    resetSessionStore: notImplemented,
    setSubscriberErrorReporter: notImplemented,
    subscribeEvents: notImplemented,
    updateSession: notImplemented,
    ...overrides,
  };
}

test('createApp 支持健康检查、CORS 与显式注入的 Agent router', async () => {
  const agentRouter = express.Router();
  agentRouter.get('/sessions', (_req, res) => res.sendStatus(403));
  const app = createApp({ routers: { agent: agentRouter }, config: { AI_EFFICIENCY_ACCESS_LOG: 'false' }, logger: { log() {}, error() {} }, requestLogger: (_req, _res, next) => next(), errorHooks: { logError() {} } });
  const server = await listen(app);
  try {
    const health = await request(server, { method: 'GET', path: '/' });
    assert.equal(health.statusCode, 200);
    assert.deepEqual(JSON.parse(health.body), { status: 'ok', service: 'ai-efficiency-service' });
    const cors = await request(server, { method: 'OPTIONS', path: '/api/agent/sessions', headers: { 'Access-Control-Request-Headers': 'x-test' } });
    assert.equal(cors.statusCode, 204);
    assert.equal(cors.headers['access-control-allow-origin'], '*');
    assert.equal(cors.headers['access-control-allow-headers'], 'x-test');
    assert.equal((await request(server, { method: 'GET', path: '/api/agent/sessions' })).statusCode, 403);
    assert.equal((await request(server, { method: 'GET', path: '/api/sso/user' })).statusCode, 404);
    assert.equal((await request(server, { method: 'GET', path: '/api/task/101/artifacts' })).statusCode, 404);
    assert.equal((await request(server, { method: 'POST', path: '/api/webhook/update' })).statusCode, 404);
    assert.equal((await request(server, { method: 'GET', path: '/api/unsupported' })).statusCode, 404);
  } finally { await close(server); }
});

test('访问日志过滤高频轮询端点但保留普通请求', async () => {
  const logs: string[] = [];
  const app = createApp({
    logger: {
      log(message: string) { logs.push(message); },
      error() {},
    },
  });
  const server = await listen(app);
  try {
    await request(server, { method: 'GET', path: '/' });
    await request(server, { method: 'GET', path: '/api/knowledge-repository/status' });
    await request(server, { method: 'GET', path: '/api/agent/sessions/session-1/events?limit=100&after=after%3A555%3Aevent-1' });
    await request(server, { method: 'GET', path: '/api/agent/sessions/session-1/stream' });
    await request(server, { method: 'POST', path: '/api/unsupported/post' });
  } finally { await close(server); }

  assert.equal(logs.some((line) => / GET \/$/.test(line)), true);
  assert.equal(logs.some((line) => line.includes('GET /api/knowledge-repository/status')), true);
  assert.equal(logs.some((line) => line.includes('GET /api/agent/sessions/session-1/events')), false);
  assert.equal(logs.some((line) => line.includes('GET /api/agent/sessions/session-1/stream')), false);
  assert.equal(logs.some((line) => line.includes('POST /api/unsupported/post')), true);
});

test('普通工作区路由同时锁定逻辑 ID 和 workspacePath', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-route-lock-'));
  const workspacePath = path.join(root, 'physical-workspace');
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const previousRoot = process.env.WORKSPACES_ROOT_DIR;
  const previousTemplate = process.env.TEMPLATE_REPO_URL;
  const previousAllRepos = process.env.ALL_REPOS_ROOT_DIR;
  process.env.WORKSPACES_ROOT_DIR = root;
  process.env.TEMPLATE_REPO_URL = `file://${workspacePath}`;
  process.env.ALL_REPOS_ROOT_DIR = path.join(root, 'all-repos');
  t.after(() => {
    if (previousRoot === undefined) delete process.env.WORKSPACES_ROOT_DIR;
    else process.env.WORKSPACES_ROOT_DIR = previousRoot;
  });
  t.after(() => {
    if (previousTemplate === undefined) delete process.env.TEMPLATE_REPO_URL;
    else process.env.TEMPLATE_REPO_URL = previousTemplate;
  });
  t.after(() => {
    if (previousAllRepos === undefined) delete process.env.ALL_REPOS_ROOT_DIR;
    else process.env.ALL_REPOS_ROOT_DIR = previousAllRepos;
  });
  await fs.mkdir(workspacePath, { recursive: true });
  await execFileAsync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: workspacePath });
  await fs.writeFile(path.join(workspacePath, 'README.md'), 'workspace fixture');
  await execFileAsync('git', ['add', 'README.md'], { cwd: workspacePath });
  await execFileAsync('git', [
    '-c', 'user.name=Test User', '-c', 'user.email=test@example.com',
    'commit', '--quiet', '-m', 'initialize workspace',
  ], { cwd: workspacePath });
  const keys: string[] = [];
  const app = createApp({
    config: { AI_EFFICIENCY_ACCESS_LOG: 'false' },
    logger: { log() {}, error() {} },
    workspaceActivity: async (workspaceId, operation) => {
      keys.push(workspaceId);
      return operation();
    },
  });
  const server = await listen(app);
  try {
    const response = await request(server, {
      method: 'POST',
      path: `/api/workspaces/logical-workspace/files/inventory?workspacePath=${encodeURIComponent(workspacePath)}`,
      headers: { 'Content-Type': 'application/json' },
    }, JSON.stringify({ roots: [] }));
    assert.equal(response.statusCode, 200, response.body);
  } finally {
    await close(server);
  }
  assert.deepEqual(keys, ['logical-workspace', workspacePath]);
});

test('Agent HTTP 路由只向服务传递会话参数且不要求操作者', async () => {
  const calls: Array<{ input: OpaqueMetadata } | { rebind: OpaqueMetadata }> = [];
  const agentRouter = createAgentRouter(createAgentServiceStub({
    async listSuggestions(input = {}) {
      calls.push({ input });
      return { slash: [], skills: [] };
    },
    async rebindAgentSessions(input = {}) {
      calls.push({ rebind: input });
      return {
        migratedSessionIds: ['session-1'],
        workspaceId: String(input.toWorkspaceId ?? ''),
      };
    },
  }));
  const app = createApp({
    routers: { agent: agentRouter },
    config: { AI_EFFICIENCY_ACCESS_LOG: 'false' },
    logger: { log() {}, error() {} },
    requestLogger: (_req, _res, next) => next(),
    errorHooks: { logError() {} },
  });
  const server = await listen(app);
  try {
    const response = await request(server, {
      method: 'GET',
      path: '/api/agent/suggestions?sessionId=session-1',
    });
    assert.equal(response.statusCode, 200);
    const rebind = await request(server, {
      method: 'POST',
      path: '/api/agent/sessions/rebind-workspace',
      headers: { 'Content-Type': 'application/json' },
    }, JSON.stringify({
      fromWorkspaceIds: ['legacy-workspace'],
      toWorkspaceId: 'current-workspace',
      workspacePath: '/tmp/current-workspace',
    }));
    assert.equal(rebind.statusCode, 200);
    assert.deepEqual(calls, [
      { input: { sessionId: 'session-1' } },
      { rebind: {
        fromWorkspaceIds: ['legacy-workspace'],
        toWorkspaceId: 'current-workspace',
        workspacePath: '/tmp/current-workspace',
      } },
    ]);
  } finally {
    await close(server);
  }
});

test('createAgentModule 显式串联同一 store、gateway、service 与 router', async () => {
  const calls: string[] = [];
  const sessionStore = createSessionStoreStub({
    dispose: async () => { calls.push('store-dispose'); },
    hydrateSessions: async () => { calls.push('hydrate'); return 3; },
  });
  const runtimeGateway = createRuntimeGatewayStub({
    dispose: async () => { calls.push('runtime-dispose'); },
  });
  const agentService = createAgentServiceStub();
  const router = express.Router();
  const module = createAgentModule({
    sessionStore,
    createRuntimeGateway(options) {
      assert.equal(options.storage, sessionStore);
      return runtimeGateway;
    },
    createService(options) {
      assert.equal(options.runtimeGateway, runtimeGateway);
      assert.equal(options.sessionStore, sessionStore);
      assert.equal(typeof options.workspaceOperations.runActivity, 'function');
      assert.equal(typeof options.workspaceOperations.runActivities, 'function');
      assert.equal(typeof options.workspaceOperations.runReset, 'function');
      return agentService;
    },
    createRouter(service) {
      assert.equal(service, agentService);
      return router;
    },
  });

  assert.equal(module.router, router);
  assert.equal(typeof module.resetWorkspace, 'function');
  assert.equal(await module.hydrateSessions(), 3);
  await module.dispose();
  assert.deepEqual(calls, ['hydrate', 'runtime-dispose', 'store-dispose']);
});

test('createAgentModule 默认创建彼此隔离的 session store', async () => {
  const first = createIsolatedAgentModule();
  const second = createIsolatedAgentModule();
  const firstSession = createPersistedSession('session-first', 'first');
  const secondSession = createPersistedSession('session-second', 'second');

  await first.hydrateSessions({ readPersistedSessions: async () => [firstSession] });
  await second.hydrateSessions({ readPersistedSessions: async () => [secondSession] });
  assert.deepEqual(first.sessionStore.listSessions().map((session) => session.id), ['session-first']);
  assert.deepEqual(second.sessionStore.listSessions().map((session) => session.id), ['session-second']);

  await first.dispose();
  assert.deepEqual(second.sessionStore.listSessions().map((session) => session.id), ['session-second']);
  await second.dispose();
});

function createIsolatedAgentModule() {
  return createAgentModule({
    createRuntimeGateway: () => createRuntimeGatewayStub(),
    createService: () => createAgentServiceStub(),
    createRouter: () => express.Router(),
  });
}

function createPersistedSession(id: string, ownerUserName: string): OpaqueMetadata {
  const workspacePath = path.join(getWorkspaceRoot(), ownerUserName);
  return {
    id,
    scopeType: 'workspace',
    scopeId: 'workspace:101',
    ownerUserName,
    workspaceId: 'workspace:101',
    workspacePath,
    cwd: workspacePath,
    events: [],
  };
}

test('Agent runtime 环境在组合边界补齐本地 CLI 路径且保持幂等', () => {
  const env: NodeJS.ProcessEnv = { PATH: '/usr/bin' };
  const serviceRoot = path.join(path.parse(__dirname).root, 'srv', 'agent-service');
  const expectedBin = path.join(serviceRoot, 'node_modules', '.bin');

  prepareAgentRuntimeEnvironment({ env, serviceRoot });
  prepareAgentRuntimeEnvironment({ env, serviceRoot });

  assert.equal(String(env.PATH).split(path.delimiter)[0], expectedBin);
  assert.equal(String(env.PATH).split(path.delimiter).filter((entry) => entry === expectedBin).length, 1);
  assert.equal(env.OPENCODE_CONFIG, path.join(serviceRoot, 'agent.runtime.json'));
});

test('本地部署可注入 Agent CLI 目录', () => {
  const packagedBin = path.join(path.parse(__dirname).root, 'Applications', 'AI Efficiency.app', 'Contents', 'Resources', 'runtime-bin');
  const env: NodeJS.ProcessEnv = { PATH: '/usr/bin', OPENCODE_BIN_DIR: packagedBin };

  prepareAgentRuntimeEnvironment({ env, serviceRoot: '/unused/service-root' });

  assert.equal(String(env.PATH).split(path.delimiter)[0], packagedBin);
  assert.equal(env.OPENCODE_CONFIG, path.join('/unused/service-root', 'agent.runtime.json'));
});

test('Agent runtime 可通过项目环境指定 Agent 配置文件', () => {
  const env: NodeJS.ProcessEnv = { PATH: '/usr/bin', OPENCODE_CONFIG: 'config/custom-agent.json' };

  prepareAgentRuntimeEnvironment({ env, serviceRoot: '/srv/agent-service' });

  assert.equal(env.OPENCODE_CONFIG, '/srv/agent-service/config/custom-agent.json');
});

test('createApp preserves public error whitelist and redacts paths', async () => {
  const router = express.Router();
  router.get('/boom', (_req, _res, next) => {
    const error = new Error('读取 /Users/test/private.sql 失败');
    Object.assign(error, { statusCode: 418, code: 'DB_TEST', secret: 'hidden' });
    next(error);
  });
  const app = createApp({ routers: { agent: router }, config: { AI_EFFICIENCY_ACCESS_LOG: 'false' }, logger: { log() {}, error() {} }, requestLogger: (_req, _res, next) => next(), errorHooks: { logError() {} } });
  const server = await listen(app);
  try {
    const response = await request(server, { method: 'GET', path: '/api/agent/boom' });
    assert.equal(response.statusCode, 418);
    assert.deepEqual(JSON.parse(response.body), { message: '读取 [redacted-path] 失败', code: 'DB_TEST' });
  } finally { await close(server); }
});

test('app import loads isolated env before frozen runtime dependencies without starting service', async (t) => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'app-env-order-'));
  const envPath = path.join(tempRoot, 'isolated.env');
  t.after(() => fs.rm(tempRoot, { force: true, recursive: true }));
  await fs.writeFile(envPath, [
    'AI_EFFICIENCY_AGENT_RUNTIME_LOG=true',
    'APP_ENV=test',
  ].join('\n'));
  const script = [
    "const signalListenersBefore = ['SIGTERM', 'SIGINT'].map((signal) => process.listenerCount(signal));",
    `require(${JSON.stringify(path.join(__dirname, '..', 'dist', 'app.js'))});`,
    "const signalListenersAfter = ['SIGTERM', 'SIGINT'].map((signal) => process.listenerCount(signal));",
    `const agent = require(${JSON.stringify(path.join(__dirname, '..', 'dist', 'src/services/agent/service.js'))});`,
    'const logs = [];',
    'const originalLog = console.log;',
    'console.log = (...args) => logs.push(args);',
    'console.log = originalLog;',
    'process.stdout.write(JSON.stringify({ runtime: agent.isAgentRuntimeLogEnabled(), signalListenersBefore, signalListenersAfter }));',
  ].join('\n');
  const env: NodeJS.ProcessEnv = { ...process.env, AI_EFFICIENCY_ENV_PATH: envPath };
  for (const name of ['AI_EFFICIENCY_AGENT_RUNTIME_LOG', 'APP_ENV']) delete env[name];

  const { stdout } = await execFileAsync(process.execPath, ['-e', script], { env });
  const loaded = JSON.parse(stdout);
  assert.equal(loaded.runtime, true);
  assert.deepEqual(loaded.signalListenersAfter, loaded.signalListenersBefore);
});

test('app source keeps env loading before deferred application imports', async () => {
  const source = await fs.readFile(path.join(__dirname, '..', 'app.ts'), 'utf8');
  assert.ok(source.indexOf('loadEnv(process.env.AI_EFFICIENCY_ENV_PATH)') < source.indexOf("import('./src/app/createApp.js')"));
  assert.match(source, /workspaceReset:\s*agentModule\.resetWorkspace/);
  assert.match(source, /if \(require\.main === module\)/);
});
