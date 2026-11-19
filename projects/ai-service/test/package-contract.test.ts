import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const projectRoot = path.resolve(__dirname, '..');
const repositoryRoot = path.resolve(projectRoot, '../..');

test('root architecture gate rejects retired service directories', () => {
  const source = fs.readFileSync(path.join(repositoryRoot, 'scripts/check-architecture.mjs'), 'utf8');
  assert.match(
    source,
    /\['projects\/ai-service'\]/,
  );
});

test('published package exposes self-contained plugin and neutral Service contracts', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
    exports?: Record<string, { default?: string; require?: string; types?: string }>;
    files?: string[];
    private?: boolean;
  };
  assert.equal(manifest.private, undefined);
  assert.ok(manifest.dependencies?.['@types/express']);
  assert.ok(manifest.dependencies?.['@types/node']);
  assert.deepEqual(manifest.files, ['dist', 'README.md']);
  assert.deepEqual(manifest.exports?.['./contracts'], {
    types: './dist/src/contracts/index.d.ts',
    require: './dist/src/contracts/index.js',
    default: './dist/src/contracts/index.js',
  });

  const consumerRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'service-package-consumer-'));
  try {
    execFileSync('pnpm', ['pack', '--pack-destination', consumerRoot], {
      cwd: projectRoot,
      stdio: 'pipe',
    });
    const archiveName = `ai-efficiency-service-${JSON.parse(
      fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'),
    ).version}.tgz`;
    const archivePath = path.join(consumerRoot, archiveName);
    const archiveEntries = execFileSync('tar', ['-tzf', archivePath], { encoding: 'utf8' })
      .trim()
      .split('\n');
    assert.ok(archiveEntries.includes('package/package.json'));
    assert.ok(archiveEntries.includes('package/README.md'));
    assert.ok(archiveEntries.includes('package/dist/src/index.js'));
    assert.ok(archiveEntries.includes('package/dist/src/index.d.ts'));
    assert.ok(archiveEntries.includes('package/dist/src/contracts/index.js'));
    assert.ok(archiveEntries.includes('package/dist/src/contracts/index.d.ts'));
    assert.ok(archiveEntries.every((entry) => (
      entry === 'package/package.json'
      || entry === 'package/README.md'
      || entry === 'package/LICENSE'
      || entry.startsWith('package/dist/')
    )));

    fs.writeFileSync(path.join(consumerRoot, 'package.json'), `${JSON.stringify({
      private: true,
      dependencies: {
        '@ai-efficiency/service': `file:./${archiveName}`,
      },
      devDependencies: {
        typescript: '5.9.3',
      },
    }, null, 2)}\n`);
    fs.writeFileSync(path.join(consumerRoot, 'pnpm-workspace.yaml'), 'packages:\n  - .\n');
    fs.copyFileSync(path.join(repositoryRoot, '.npmrc'), path.join(consumerRoot, '.npmrc'));
    try {
      execFileSync('pnpm', ['install', '--prefer-offline', '--ignore-scripts'], {
        cwd: consumerRoot,
        stdio: 'pipe',
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'stdout' in error && 'stderr' in error) {
        process.stderr.write(String(error.stdout));
        process.stderr.write(String(error.stderr));
      }
      throw error;
    }
    fs.writeFileSync(path.join(consumerRoot, 'index.ts'), [
      "import { createBusinessHost, type BusinessPlugin } from '@ai-efficiency/service';",
      "import type { AgentEventsResponse, AgentSessionListResponse, AgentSessionResponse, CreateAgentSessionRequest, PrepareRepositoriesRequest, PrepareWorkspaceInput, StartAgentTurnRequest, WorkspaceResponse } from '@ai-efficiency/service/contracts';",
      'declare const plugin: BusinessPlugin;',
      'declare const agentSessionResponse: AgentSessionResponse;',
      'declare const agentEventsResponse: AgentEventsResponse;',
      'declare const sessionListResponse: AgentSessionListResponse;',
      'createBusinessHost({ plugins: [plugin] });',
      "const workspaceInput: PrepareWorkspaceInput = { workspaceId: 'workspace-1' };",
      "const workspace: WorkspaceResponse = { id: workspaceInput.workspaceId, branchName: 'main', workspaceFolder: 'workspace-1', workspacePath: '/workspaces/workspace-1' };",
      "const session: CreateAgentSessionRequest = { workspaceId: workspace.id, workspacePath: workspace.workspacePath };",
      "const turn: StartAgentTurnRequest = { text: '执行任务' };",
      'const responseBranch: string | undefined = agentSessionResponse.branch;',
      'const eventType: string | undefined = agentEventsResponse.events[0]?.type;',
      'const firstSession: AgentSessionResponse | undefined = sessionListResponse.sessions[0];',
      "const repositories: PrepareRepositoriesRequest = { repositories: [{ id: 'repo-1', branchName: 'main', repositoryUrl: 'ssh://git@example.com/repo.git' }] };",
      'void session;',
      'void responseBranch;',
      'void turn;',
      'void eventType;',
      'void firstSession;',
      'void repositories;',
      '',
    ].join('\n'));
    fs.writeFileSync(path.join(consumerRoot, 'tsconfig.json'), JSON.stringify({
      compilerOptions: {
        module: 'Node16',
        moduleResolution: 'Node16',
        esModuleInterop: true,
        strict: true,
        skipLibCheck: false,
      },
      include: ['index.ts'],
    }));
    execFileSync(process.execPath, [
      path.join(consumerRoot, 'node_modules/typescript/bin/tsc'),
      '--project',
      path.join(consumerRoot, 'tsconfig.json'),
      '--noEmit',
    ], { cwd: consumerRoot, stdio: 'pipe' });
    const runtimeExports = JSON.parse(execFileSync(process.execPath, ['-e', [
      "const service = require('@ai-efficiency/service');",
      "process.stdout.write(JSON.stringify(Object.keys(service).sort()));",
    ].join('')], { cwd: consumerRoot, encoding: 'utf8' }));
    assert.deepEqual(runtimeExports, [
      'GIT_IDENTITY_KEYS',
      'assertGitIdentityConfig',
      'createApp',
      'createBusinessHost',
      'createPublicError',
      'serializePublicError',
      'startService',
    ]);
    const contractRuntimeExports = JSON.parse(execFileSync(process.execPath, ['-e', [
      "const contracts = require('@ai-efficiency/service/contracts');",
      "process.stdout.write(JSON.stringify(Object.keys(contracts).sort()));",
    ].join('')], { cwd: consumerRoot, encoding: 'utf8' }));
    assert.deepEqual(contractRuntimeExports, []);
  } finally {
    fs.rmSync(consumerRoot, { recursive: true, force: true });
  }
});

test('公共 Service 契约不包含外部业务概念', () => {
  const contractsRoot = path.join(projectRoot, 'src/contracts');
  const contents = fs.readdirSync(contractsRoot)
    .filter((fileName) => fileName.endsWith('.ts'))
    .map((fileName) => fs.readFileSync(path.join(contractsRoot, fileName), 'utf8'))
    .join('\n');
  assert.doesNotMatch(contents, /directus|deployPlan|projectConfigId|issueId/i);
});
