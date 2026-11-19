import fs from 'node:fs/promises';
import path from 'node:path';
import { getWorkspacesRoot } from '../config/workspaceConfig.js';
import type { OpaqueMetadata, WorkspaceDeleteResult } from '../types.js';
import { isNodeError } from '../types.js';
import { setPublicErrorCode } from '../utils/publicError.js';
import { isPathInside } from './localPathService.js';
import { terminateWorkspaceProcesses } from './workspaceProcessService.js';

interface WorkspaceLocation {
  isBound: boolean;
  workspaceFolder: string;
  workspacePath: string;
}

export interface WorkspaceDeleteLifecycle {
  beforeDestructiveDelete?: (workspaceId: string) => Promise<void>;
  withWorkspaceDelete?: <T>(workspaceId: string, action: () => Promise<T>) => Promise<T>;
}

interface WorkspaceDeleteDependencies {
  assertGitWorkspace(workspacePath: string): Promise<void>;
  beforeDestructiveDelete(workspaceId: string): Promise<void>;
  normalizeWorkspaceId(value: unknown, message: string): string;
  resolveWorkspaceLocation(input: OpaqueMetadata): Promise<WorkspaceLocation>;
  withWorkspaceLock<T>(workspacePath: string, action: () => Promise<T>): Promise<T>;
  withWorkspaceDelete<T>(workspaceId: string, action: () => Promise<T>): Promise<T>;
}

/**
 * 删除任务工作区目录。
 *
 * 只删除 WORKSPACES_ROOT_DIR 下的任务工作区：绑定工作区、根目录本身、越界路径和非 Git 目录都拒绝。
 * 目录不存在时按幂等成功返回，调用方不需要区分「已删过」和「从未创建」。
 */
export async function deleteWorkspace(
  input: { workspaceId: unknown },
  dependencies: WorkspaceDeleteDependencies,
): Promise<WorkspaceDeleteResult> {
  const workspaceId = dependencies.normalizeWorkspaceId(input.workspaceId, 'workspaceId is required.');
  const location = await dependencies.resolveWorkspaceLocation({ workspaceId });
  if (location.isBound) {
    throw deleteError('Bound workspace cannot be deleted.', 409, 'WORKSPACE_DELETE_BOUND');
  }

  const workspaceRoot = path.resolve(getWorkspacesRoot());
  const workspacePath = path.resolve(location.workspacePath);
  if (workspacePath === workspaceRoot || !isPathInside(workspaceRoot, workspacePath)) {
    throw deleteError(
      'Workspace delete path is outside the task workspace root.',
      500,
      'WORKSPACE_DELETE_PATH_INVALID',
    );
  }

  return dependencies.withWorkspaceDelete(workspaceId, () => (
    dependencies.withWorkspaceDelete(workspacePath, () => dependencies.withWorkspaceLock(workspacePath, async () => {
      if (!await pathExists(workspacePath)) {
        return { deleted: false, workspaceId, workspacePath };
      }
      // 只允许删除已经初始化成 Git 工作区的目录，避免误删人工放到工作区根下的普通目录。
      await dependencies.assertGitWorkspace(workspacePath).catch((error: unknown) => {
        throw deleteError(
          error instanceof Error ? error.message : 'Workspace folder is not a Git repository.',
          409,
          'WORKSPACE_DELETE_NOT_GIT',
        );
      });
      await dependencies.beforeDestructiveDelete(workspaceId);
      await terminateWorkspaceProcesses(workspacePath);
      await fs.rm(workspacePath, { recursive: true, force: true });
      return { deleted: true, workspaceId, workspacePath };
    }))
  ));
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

function deleteError(message: string, statusCode: number, code: string): Error {
  const error = new Error(message);
  error.statusCode = statusCode;
  return setPublicErrorCode(error, code);
}
