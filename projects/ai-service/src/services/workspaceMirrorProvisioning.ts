const fs = require('node:fs/promises');
const path = require('node:path');
const {
  cloneFromMirror,
  ensureRepositoryMirror,
  mirrorBranchExists,
} = require('./repositoryMirrorService');
import { isNodeError } from '../types.js';

class WorkspaceExistsError extends Error {
  workspacePath: string;

  constructor(workspacePath: string) {
    super('Workspace already exists.');
    this.name = 'WorkspaceExistsError';
    this.statusCode = 409;
    this.workspacePath = workspacePath;
  }
}

/** 从 ALL_REPOS_ROOT_DIR 的 workspace-template 镜像本地克隆任务工作区。 */
async function cloneWorkspaceFromMirror({ branchName, templateUrl, workspacePath }: {
  branchName: string;
  templateUrl: string;
  workspacePath: string;
}): Promise<string> {
  await fs.mkdir(path.dirname(workspacePath), { recursive: true });
  await assertWorkspaceAvailable(workspacePath);

  const mirrorDir = await ensureRepositoryMirror(templateUrl, 'workspace-template');
  await cloneFromMirror({
    branchName,
    fromMain: !await mirrorBranchExists(mirrorDir, branchName),
    mirrorDir,
    repositoryUrl: templateUrl,
    workspacePath,
  });
  return workspacePath;
}

async function assertWorkspaceAvailable(workspacePath: string): Promise<void> {
  if (!await pathExists(workspacePath)) return;
  throw new WorkspaceExistsError(workspacePath);
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return false;
    throw error;
  }
}

export {
  WorkspaceExistsError,
  cloneWorkspaceFromMirror,
};
