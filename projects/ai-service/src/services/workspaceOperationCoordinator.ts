import { setPublicErrorCode } from '../utils/publicError.js';

interface WorkspaceOperationState {
  activeOperations: number;
  removing: boolean;
  resetting: boolean;
}

export interface WorkspaceOperationCoordinator {
  runActivity<T>(workspaceId: string, operation: () => T | Promise<T>): Promise<T>;
  runActivities<T>(workspaceIds: readonly string[], operation: () => T | Promise<T>): Promise<T>;
  runRemoval<T>(workspaceId: string, operation: () => T | Promise<T>): Promise<T>;
  runReset<T>(workspaceId: string, operation: () => T | Promise<T>): Promise<T>;
}

export function createWorkspaceOperationCoordinator(): WorkspaceOperationCoordinator {
  const states = new Map<string, WorkspaceOperationState>();

  async function runActivity<T>(workspaceId: string, operation: () => T | Promise<T>): Promise<T> {
    return runActivities([workspaceId], operation);
  }

  async function runActivities<T>(workspaceIds: readonly string[], operation: () => T | Promise<T>): Promise<T> {
    const uniqueWorkspaceIds = [...new Set(workspaceIds)];
    const entries = uniqueWorkspaceIds.map((workspaceId) => [workspaceId, getState(workspaceId)] as const);
    if (entries.some(([, state]) => state.resetting)) {
      for (const [workspaceId, state] of entries) cleanupState(workspaceId, state);
      throw operationConflict('Workspace reset is in progress.', 'WORKSPACE_RESET_IN_PROGRESS');
    }
    if (entries.some(([, state]) => state.removing)) {
      for (const [workspaceId, state] of entries) cleanupState(workspaceId, state);
      throw operationConflict('Workspace deletion is in progress.', 'WORKSPACE_DELETE_IN_PROGRESS');
    }
    for (const [, state] of entries) state.activeOperations += 1;
    try {
      return await operation();
    } finally {
      for (const [workspaceId, state] of entries) {
        state.activeOperations -= 1;
        cleanupState(workspaceId, state);
      }
    }
  }

  async function runReset<T>(workspaceId: string, operation: () => T | Promise<T>): Promise<T> {
    const state = getState(workspaceId);
    if (state.resetting) {
      throw operationConflict(
        'Workspace reset is already in progress.',
        'WORKSPACE_RESET_IN_PROGRESS',
      );
    }
    if (state.removing) {
      throw operationConflict(
        'Workspace deletion is in progress.',
        'WORKSPACE_DELETE_IN_PROGRESS',
      );
    }
    throwIfActiveOperations(state, 'WORKSPACE_RESET_ACTIVE_AGENT');
    state.resetting = true;
    try {
      return await operation();
    } finally {
      state.resetting = false;
      cleanupState(workspaceId, state);
    }
  }

  async function runRemoval<T>(workspaceId: string, operation: () => T | Promise<T>): Promise<T> {
    const state = getState(workspaceId);
    if (state.removing) {
      throw operationConflict(
        'Workspace deletion is already in progress.',
        'WORKSPACE_DELETE_IN_PROGRESS',
      );
    }
    if (state.resetting) {
      throw operationConflict(
        'Workspace reset is in progress.',
        'WORKSPACE_RESET_IN_PROGRESS',
      );
    }
    throwIfActiveOperations(state, 'WORKSPACE_DELETE_ACTIVE_AGENT');
    state.removing = true;
    try {
      return await operation();
    } finally {
      state.removing = false;
      cleanupState(workspaceId, state);
    }
  }

  function throwIfActiveOperations(state: WorkspaceOperationState, code: string): void {
    if (state.activeOperations > 0) {
      throw operationConflict(
        'Workspace still has active Agent operations.',
        code,
      );
    }
  }

  function getState(workspaceId: string): WorkspaceOperationState {
    const existing = states.get(workspaceId);
    if (existing) return existing;
    const state = { activeOperations: 0, removing: false, resetting: false };
    states.set(workspaceId, state);
    return state;
  }

  function cleanupState(workspaceId: string, state: WorkspaceOperationState): void {
    if (!state.resetting && !state.removing && state.activeOperations === 0 && states.get(workspaceId) === state) {
      states.delete(workspaceId);
    }
  }

  return { runActivities, runActivity, runRemoval, runReset };
}

function operationConflict(message: string, code: string): Error {
  const error = new Error(message);
  error.statusCode = 409;
  return setPublicErrorCode(error, code);
}
