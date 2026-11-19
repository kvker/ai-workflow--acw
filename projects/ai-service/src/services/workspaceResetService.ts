import fs from 'node:fs/promises';
import path from 'node:path';
import { getWorkspacesRoot } from '../config/workspaceConfig.js';
import type { OpaqueMetadata, WorkspaceDescriptor } from '../types.js';
import { isNodeError, isRecord } from '../types.js';
import { setPublicErrorCode } from '../utils/publicError.js';
import { isPathInside } from './localPathService.js';
import { terminateWorkspaceProcesses } from './workspaceProcessService.js';

interface WorkspaceLocation {
  isBound: boolean;
  workspaceFolder: string;
  workspacePath: string;
}

interface WorkspaceResetReceipt {
  branchName: string;
  resetToken: string;
}

interface WorkspaceResetDependencies {
  assertGitWorkspace(workspacePath: string): Promise<void>;
  getCurrentBranch(workspacePath: string): Promise<string>;
  beforeDestructiveReset(workspaceId: string): Promise<void>;
  createDefaultBranchName(workspaceId: string): string;
  ensureWorkspaceUnlocked(workspace: WorkspaceDescriptor & { requirementKey?: string }): Promise<WorkspaceDescriptor>;
  normalizeWorkspaceId(value: unknown, message: string): string;
  resolveWorkspaceLocation(input: OpaqueMetadata): Promise<WorkspaceLocation>;
  withWorkspaceLock<T>(workspacePath: string, action: () => Promise<T>): Promise<T>;
  withWorkspaceReset<T>(workspaceId: string, action: () => Promise<T>): Promise<T>;
}

export async function resetWorkspace(
  input: { workspaceId: unknown; branchName?: unknown; requirementKey?: unknown; resetToken?: unknown },
  dependencies: WorkspaceResetDependencies,
): Promise<WorkspaceDescriptor> {
  const workspaceId = dependencies.normalizeWorkspaceId(input.workspaceId, 'workspaceId is required.');
  const branchName = normalizeText(input.branchName) || dependencies.createDefaultBranchName(workspaceId);
  const resetToken = normalizeText(input.resetToken);
  if (!resetToken) throw resetError('resetToken is required.', 400, 'WORKSPACE_RESET_TOKEN_REQUIRED');

  const location = await dependencies.resolveWorkspaceLocation({ workspaceId, branchName });
  if (location.isBound) {
    throw resetError('Bound workspace cannot be reset.', 409, 'WORKSPACE_RESET_BOUND');
  }

  const workspaceRoot = path.resolve(getWorkspacesRoot());
  const workspacePath = path.resolve(location.workspacePath);
  if (workspacePath === workspaceRoot || !isPathInside(workspaceRoot, workspacePath)) {
    throw resetError('Workspace reset path is outside the task workspace root.', 500, 'WORKSPACE_RESET_PATH_INVALID');
  }

  return dependencies.withWorkspaceReset(workspaceId, () => dependencies.withWorkspaceReset(workspacePath, () => (
    dependencies.withWorkspaceLock(workspacePath, async () => {
    const existing = await readWorkspaceResetReceipt(workspacePath);
    if (existing?.resetToken === resetToken) {
      if (existing.branchName !== branchName) {
        throw resetError(
          'Reset token is already bound to another workspace target.',
          409,
          'WORKSPACE_RESET_IDENTITY_MISMATCH',
        );
      }
      await dependencies.assertGitWorkspace(workspacePath);
      if (await dependencies.getCurrentBranch(workspacePath) !== branchName) {
        throw resetError(
          'Workspace branch no longer matches the reset receipt.',
          409,
          'WORKSPACE_RESET_IDENTITY_MISMATCH',
        );
      }
      return { branchName, workspaceFolder: location.workspaceFolder, workspaceId, workspacePath };
    }

    await dependencies.beforeDestructiveReset(workspaceId);
    await terminateWorkspaceProcesses(workspacePath);
    await fs.rm(workspacePath, { recursive: true, force: true });
    const workspace = await dependencies.ensureWorkspaceUnlocked({
      branchName,
      requirementKey: normalizeText(input.requirementKey),
      workspaceFolder: location.workspaceFolder,
      workspaceId,
      workspacePath,
    });
    await writeWorkspaceResetReceipt(workspacePath, { branchName, resetToken });
    return workspace;
    })
  )));
}

async function readWorkspaceResetReceipt(workspacePath: string): Promise<WorkspaceResetReceipt | null> {
  const receiptPath = workspaceResetReceiptPath(workspacePath);
  try {
    const value: unknown = JSON.parse(await fs.readFile(receiptPath, 'utf8'));
    if (!isWorkspaceResetReceipt(value)) {
      throw resetError(
        'Workspace reset receipt is invalid.',
        409,
        'WORKSPACE_RESET_RECEIPT_INVALID',
      );
    }
    return { branchName: value.branchName, resetToken: value.resetToken };
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return null;
    if (error instanceof SyntaxError) {
      throw resetError(
        'Workspace reset receipt is invalid.',
        409,
        'WORKSPACE_RESET_RECEIPT_INVALID',
      );
    }
    throw error;
  }
}

async function writeWorkspaceResetReceipt(
  workspacePath: string,
  receipt: WorkspaceResetReceipt,
): Promise<void> {
  const receiptPath = workspaceResetReceiptPath(workspacePath);
  const temporaryPath = `${receiptPath}.tmp`;
  try {
    await fs.writeFile(temporaryPath, JSON.stringify(receipt), 'utf8');
    await fs.rename(temporaryPath, receiptPath);
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

function workspaceResetReceiptPath(workspacePath: string): string {
  return path.join(workspacePath, '.git', 'workspace-reset-receipt.json');
}

function isWorkspaceResetReceipt(value: unknown): value is WorkspaceResetReceipt {
  return isRecord(value)
    && Object.keys(value).length === 2
    && typeof value.branchName === 'string'
    && Boolean(value.branchName.trim())
    && typeof value.resetToken === 'string'
    && Boolean(value.resetToken.trim());
}

function normalizeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function resetError(message: string, statusCode: number, code: string): Error {
  const error = new Error(message);
  error.statusCode = statusCode;
  return setPublicErrorCode(error, code);
}
