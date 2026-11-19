const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const knowledgeRepositoryRouter = require('../src/routes/knowledgeRepository');
const { createWorkspacesRouter } = require('../src/routes/workspaces');
const {
  isZipBuffer,
  parseOverwriteFiles,
  sanitizeZipFileName,
} = require('../src/services/workspaceArtifactService');

interface RouterLayer {
  route?: {
    methods: Record<string, boolean>;
    path: string;
  };
}

interface RouterWithStack {
  stack: RouterLayer[];
}

const SERVICE_ROOT = path.resolve(__dirname, '..');
const EXPECTED_WORKSPACE_ROUTES = [
  'GET /:workspaceId/artifacts',
  'GET /:workspaceId/artifacts/inventory',
  'GET /:workspaceId/artifacts/preview',
  'GET /:workspaceId/files/:filePath',
  'GET /:workspaceId/inspection',
  'GET /:workspaceId/repository',
  'POST /:workspaceId/artifacts/direct-files',
  'POST /:workspaceId/artifacts/read',
  'POST /:workspaceId/artifacts/write',
  'POST /:workspaceId/capture/start',
  'POST /:workspaceId/capture/stop',
  'POST /:workspaceId/delete',
  'POST /:workspaceId/files/inventory',
  'POST /:workspaceId/files/sync-from-knowledge',
  'POST /:workspaceId/open',
  'POST /:workspaceId/prepare',
  'POST /:workspaceId/publish-workspace',
  'POST /:workspaceId/raw-input',
  'POST /:workspaceId/repositories/prepare',
  'POST /:workspaceId/repositories/publish',
  'POST /:workspaceId/reset',
  'POST /:workspaceId/sync',
];

test('workspaces 路由不直接依赖或调用文件系统', () => {
  const routeSource = fs.readFileSync(path.join(SERVICE_ROOT, 'src', 'routes', 'workspaces.ts'), 'utf8');
  assert.doesNotMatch(routeSource, /require\(['"]node:fs/);
  assert.doesNotMatch(routeSource, /\bfs\s*\./);
});

test('workspaces 路由只暴露中性 URL 集合', () => {
  assert.deepEqual(listRouterPaths(createWorkspacesRouter()), EXPECTED_WORKSPACE_ROUTES);
});

test('knowledge repository 路由只暴露更新、状态和目录清单', () => {
  assert.deepEqual(listRouterPaths(knowledgeRepositoryRouter), ['GET /status', 'POST /inventory', 'POST /update']);
});

test('工作区 zip 参数纯逻辑保持稳定', () => {
  assert.equal(sanitizeZipFileName('../input.ZIP'), 'input.ZIP');
  assert.equal(sanitizeZipFileName('input.txt'), '');
  assert.deepEqual(parseOverwriteFiles('a.md,../b.md,dir\\c.md'), ['a.md', 'dir/c.md']);
  assert.equal(isZipBuffer(Buffer.from([0x50, 0x4b, 0x03, 0x04])), true);
  assert.equal(isZipBuffer(Buffer.from('text')), false);
});

test('主工作区与仓库实现不解释业务字段或目录 taxonomy', () => {
  const serviceFiles = [
    'src/contracts/agent.ts',
    'src/contracts/common.ts',
    'src/contracts/index.ts',
    'src/contracts/repository.ts',
    'src/contracts/workspace.ts',
    'src/routes/workspaces.ts',
    'src/services/repositoryService.ts',
    'src/services/workspaceArtifactService.ts',
    'src/services/workspaceService.ts',
    'src/services/knowledgeWorkspaceSyncService.ts',
  ];
  const source = serviceFiles
    .map((file) => fs.readFileSync(path.join(SERVICE_ROOT, file), 'utf8'))
    .join('\n');
  assert.doesNotMatch(
    source,
    /demandId|deployPlanId|projectConfigId|projectCode|issueId|knowledge-materials|completion-evidence|\broles?\b|\bmaterials?\b|\bbackground\b|\bconventions\b|\bskills\b|['"](?:pm|fe|be|qa)['"]/,
  );
});

test('公共 contracts 只包含业务无关的 Service 能力契约', () => {
  const contractFiles = [
    'src/contracts/agent.ts',
    'src/contracts/common.ts',
    'src/contracts/index.ts',
    'src/contracts/repository.ts',
    'src/contracts/workspace.ts',
  ];
  const source = contractFiles
    .map((file) => fs.readFileSync(path.join(SERVICE_ROOT, file), 'utf8'))
    .join('\n');

  assert.doesNotMatch(
    source,
    /demand|deployPlan|projectConfig|projectCode|checkCommands|workflow|acceptance|difficulty|\bXS\b|prd-token|tech-token|qa-token/i,
  );
});


function listRouterPaths(router: RouterWithStack): string[] {
  return router.stack.flatMap((layer) => {
    if (!layer.route) return [];
    return Object.keys(layer.route.methods)
      .map((method) => `${method.toUpperCase()} ${layer.route?.path}`);
  }).sort();
}
