const { createAgentRouter } = require('../routes/agent');
const { createSessionStore } = require('../services/agent/sessionStore');
const { createAgentService } = require('../services/agent/service');
const { createAgentRuntimeGateway } = require('../services/runtime/agentRuntimeGateway');
const { createAgentWorkspaceResetLifecycle } = require('../services/agent/workspaceResetLifecycle');
const { createSessionAdmin, createSessionRetention } = require('../services/agent/sessionRetention');
const { createWorkspaceOperationCoordinator } = require('../services/workspaceOperationCoordinator');
const {
  deleteWorkspace: deleteWorkspaceService,
  resetWorkspace: resetWorkspaceService,
} = require('../services/workspaceService');
import type {
  AgentModule,
  AgentRuntimeGateway,
  AgentService,
  OpaqueMetadata,
  SessionStore,
  WorkspaceDescriptor,
} from '../types.js';
import type { WorkspaceOperationCoordinator } from '../services/workspaceOperationCoordinator.js';
import { toServiceError } from '../types.js';
import type { Router } from 'express';
import type { SessionAdmin } from '../services/agent/sessionRetention.js';

interface AgentModuleOptions {
  createRuntimeGateway?: (options: OpaqueMetadata & { storage: SessionStore }) => AgentRuntimeGateway;
  createService?: (options: {
    runtimeGateway: AgentRuntimeGateway;
    sessionStore: SessionStore;
    workspaceOperations: WorkspaceOperationCoordinator;
  }) => AgentService;
  createRouter?: (service: AgentService, admin?: SessionAdmin) => Router;
  createSessionStore?: () => SessionStore;
  sessionStore?: SessionStore;
  runtimeGateway?: AgentRuntimeGateway;
  runtimeOptions?: OpaqueMetadata;
  agentService?: AgentService;
  router?: Router;
  workspaceOperations?: WorkspaceOperationCoordinator;
}

function createAgentModule(options: AgentModuleOptions = {}): AgentModule {
  const createRuntimeGateway = options.createRuntimeGateway || createAgentRuntimeGateway;
  const createService = options.createService || createAgentService;
  const createRouter = options.createRouter || createAgentRouter;
  const createStore = options.createSessionStore || createSessionStore;
  const workspaceOperations = options.workspaceOperations || createWorkspaceOperationCoordinator();
  const sessionStore = options.sessionStore || createStore();
  const runtimeGateway = options.runtimeGateway || createRuntimeGateway({
    ...(options.runtimeOptions || {}),
    storage: sessionStore,
  });
  const agentService = options.agentService || createService({
    runtimeGateway,
    sessionStore,
    workspaceOperations,
  });
  const workspaceResetLifecycle = createAgentWorkspaceResetLifecycle({ runtimeGateway, sessionStore });
  const sessionRetention = createSessionRetention({ store: sessionStore, logger: console });
  const sessionAdmin = createSessionAdmin(sessionStore);
  const router = options.router || createRouter(agentService, sessionAdmin);

  return {
    agentService,
    dispose,
    hydrateSessions: async (hydrateOptions) => {
      const count = await sessionStore.hydrateSessions(hydrateOptions);
      sessionRetention.start();
      return count;
    },
    router,
    runtimeGateway,
    sessionStore,
    deleteWorkspace: (input: OpaqueMetadata) => deleteWorkspaceService(input, {
      beforeDestructiveDelete: workspaceResetLifecycle.invalidateIdleSessions,
      withWorkspaceDelete: workspaceOperations.runRemoval,
    }),
    resetWorkspace: (input: OpaqueMetadata): Promise<WorkspaceDescriptor> => resetWorkspaceService(input, {
      beforeDestructiveReset: workspaceResetLifecycle.invalidateIdleSessions,
      withWorkspaceReset: workspaceOperations.runReset,
    }),
    workspaceActivity: workspaceOperations.runActivity,
  };

  async function dispose() {
    sessionRetention.stop();
    const errors = [];
    for (const resource of [() => runtimeGateway.dispose(), () => sessionStore.dispose()]) {
      try { await resource(); } catch (error) { errors.push(error); }
    }
    if (errors.length) {
      const [firstError, ...cleanupErrors] = errors.map(toServiceError);
      if (cleanupErrors.length) firstError.cleanupErrors = cleanupErrors;
      throw firstError;
    }
  }
}

export { createAgentModule };
