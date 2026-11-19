export interface PrepareWorkspaceInput {
  workspaceId: string;
  branchName?: string;
  /** 调用方的不透明任务键；Service 不解析其业务含义。 */
  requirementKey?: string;
  workspacePath?: string;
}

export interface WorkspaceResponse {
  id: string;
  branchName: string;
  workspaceFolder: string;
  workspacePath: string;
}

export interface WorkspaceSyncSummary {
  beforeRevision: string;
  afterRevision: string;
  updated: boolean;
  changedFiles: string[];
}

export interface WorkspaceSyncResponse {
  workspace: WorkspaceResponse;
  sync: WorkspaceSyncSummary;
}

export interface WorkspaceInspectionResponse {
  workspace: WorkspaceResponse;
  repository: {
    repositoryUrl: string;
    branchName: string;
  };
  snapshot: {
    content: string;
  };
}
