const {
  assertExistingPathInsideRoot,
  pathExists,
} = require('../localPathService');
const { assertGitWorkspace } = require('../workspaceService');
const {
  assertWorkspaceSessionCreateInput,
  isPathInsideRoot,
  resolveWorkspaceRoots,
} = require('./workspaceSessionPolicy');
import type { AgentSessionInput } from '../../types.js';

interface SessionCreationOptions {
  workspaceRoots?: string[];
}

async function prepareSessionCreateInput(input: unknown, options: SessionCreationOptions = {}): Promise<AgentSessionInput> {
  const normalized = assertWorkspaceSessionCreateInput(input, {
    workspaceRoots: options.workspaceRoots,
  });
  const workspaceRoot = resolveWorkspaceRoots({ workspaceRoots: options.workspaceRoots })
    .find((root: string) => isPathInsideRoot(normalized.workspacePath, root));
  if (!workspaceRoot) {
    throw new Error('workspacePath 不在允许的工作区根目录内。');
  }
  if (!await pathExists(normalized.workspacePath)) {
    const error = new Error('workspacePath 对应的正式工作区不存在，请先准备工作区。');
    error.statusCode = 400;
    throw error;
  }
  await assertExistingPathInsideRoot(workspaceRoot, normalized.workspacePath, 'workspacePath');
  try {
    await assertGitWorkspace(normalized.workspacePath);
  } catch {
    const error = new Error('workspacePath 必须指向已准备的正式 Git 工作区根目录。');
    error.statusCode = 400;
    throw error;
  }
  return normalized;
}

export {
  prepareSessionCreateInput,
};
