import type { ServiceContractMetadata } from './common.js';
import type { WorkspaceResponse } from './workspace.js';

export type RepositoryPrepareMode = 'prepare' | 'reuse' | 'reconcile';
export type RepositoryPrepareStatus = 'cloned' | 'updated' | 'reused' | 'migrated' | 'skipped' | 'failed';
export type RepositoriesPrepareStatus = 'completed' | 'partial' | 'skipped';
export type RepositoryPublishStatus = 'published' | 'synchronized' | 'failed';
export type RepositoriesPublishStatus = 'completed' | 'partial' | 'skipped';

export interface RepositoryPrepareSpec {
  id?: string;
  directoryName?: string;
  branchName?: string;
  repositoryUrl?: string;
  /** 迁移前使用的旧分支；仅 reconcile 模式使用。 */
  sourceBranchName?: string;
  metadata?: ServiceContractMetadata;
}

export interface RepositoryPrepareResult {
  id?: string;
  directoryName?: string;
  branchName: string;
  repositoryUrl: string;
  metadata?: ServiceContractMetadata;
  localPath?: string;
  status: RepositoryPrepareStatus;
  reason?: string;
  beforeRevision?: string;
  afterRevision?: string;
  changedFiles?: string[];
  /** reconcile 模式下实际迁移的旧分支。 */
  sourceBranchName?: string;
  /** reconcile 模式是否把旧分支改动带到了目标分支。 */
  carriedChanges?: boolean;
  /** reconcile 模式下旧分支有改动但全部被舍弃。 */
  abandonedChanges?: boolean;
  /** reconcile 模式下因与目标分支冲突而被舍弃的文件。 */
  discardedPaths?: string[];
  /** 当前分支相对默认基线（origin/main）已有的改动文件；用于任务变更清单回填。 */
  branchChangedFiles?: string[];
}

export interface PrepareRepositoriesRequest {
  mode?: RepositoryPrepareMode;
  repositories: RepositoryPrepareSpec[];
}

export interface PrepareRepositoriesResponse {
  status: RepositoriesPrepareStatus;
  baseDir: string;
  repositories: RepositoryPrepareResult[];
  workspace: WorkspaceResponse;
}

export interface RepositoryPublishResult {
  id?: string;
  directoryName?: string;
  branchName: string;
  repositoryUrl: string;
  metadata?: ServiceContractMetadata;
  localPath?: string;
  commitSha?: string;
  changed: boolean;
  changedFiles: string[];
  status: RepositoryPublishStatus;
  reason?: string;
}

export interface PublishRepositoriesRequest {
  commitMessage: string;
  repositories: RepositoryPrepareSpec[];
}

export interface PublishRepositoriesResponse {
  status: RepositoriesPublishStatus;
  baseDir: string;
  repositories: RepositoryPublishResult[];
  workspace: WorkspaceResponse;
}

export interface PublishWorkspaceResponse {
  branchName: string;
  commitSha?: string;
  changed: boolean;
  changedFiles: string[];
  status: RepositoryPublishStatus;
  reason?: string;
  workspace: WorkspaceResponse;
}
