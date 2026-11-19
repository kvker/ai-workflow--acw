import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
const { writeWorkspaceArtifactFile } = require('../src/services/workspaceArtifactService');

function hasStatusCode(error: unknown, statusCode: number): boolean {
  return Boolean(
    error
    && typeof error === 'object'
    && (error as { statusCode?: unknown }).statusCode === statusCode,
  );
}

test('产物写入只允许 artifacts 下的新文件，并拒绝覆盖与路径逃逸', async (t: TestContext) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'artifact-write-'));
  const outsidePath = await fs.mkdtemp(path.join(os.tmpdir(), 'artifact-write-outside-'));
  t.after(() => Promise.all([
    fs.rm(workspacePath, { recursive: true, force: true }),
    fs.rm(outsidePath, { recursive: true, force: true }),
  ]));

  const result = await writeWorkspaceArtifactFile(workspacePath, {
    content: Buffer.from('# 人工测试结果'),
    path: 'artifacts/qa/manual-feedback/20260101-test-result.md',
  });
  assert.equal(result.path, 'qa/manual-feedback/20260101-test-result.md');
  assert.equal(result.size, Buffer.byteLength('# 人工测试结果'));
  assert.equal(
    await fs.readFile(path.join(workspacePath, 'artifacts', 'qa', 'manual-feedback', '20260101-test-result.md'), 'utf8'),
    '# 人工测试结果',
  );

  await assert.rejects(
    writeWorkspaceArtifactFile(workspacePath, {
      content: Buffer.from('覆盖'),
      path: 'qa/manual-feedback/20260101-test-result.md',
    }),
    (error: unknown) => hasStatusCode(error, 409),
  );
  await assert.rejects(
    writeWorkspaceArtifactFile(workspacePath, {
      content: Buffer.from('逃逸'),
      path: '../escape.md',
    }),
    (error: unknown) => hasStatusCode(error, 400),
  );
  await assert.rejects(
    writeWorkspaceArtifactFile(workspacePath, {
      content: Buffer.from('绝对路径'),
      path: path.join(outsidePath, 'absolute.md'),
    }),
    (error: unknown) => hasStatusCode(error, 400),
  );
  await assert.rejects(
    writeWorkspaceArtifactFile(workspacePath, {
      content: Buffer.alloc(0),
      path: 'qa/empty.md',
    }),
    (error: unknown) => hasStatusCode(error, 400),
  );

  await fs.mkdir(path.join(workspacePath, 'artifacts'), { recursive: true });
  await fs.symlink(outsidePath, path.join(workspacePath, 'artifacts', 'linked-dir'));
  await assert.rejects(
    writeWorkspaceArtifactFile(workspacePath, {
      content: Buffer.from('越界'),
      path: 'linked-dir/escape.md',
    }),
    (error: unknown) => hasStatusCode(error, 400),
  );
});
