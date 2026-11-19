const express = require('express') as typeof import('express');
const chatRouter = require('../routes/chat');
const intentRouter = require('../routes/intent');
const knowledgeRepositoryRouter = require('../routes/knowledgeRepository');
const { createWorkspacesRouter } = require('../routes/workspaces') as typeof import('../routes/workspaces');
const { serializePublicError } = require('../utils/publicError');
import type {
  ErrorRequestHandler,
  Express,
  NextFunction,
  Request,
  RequestHandler,
  Response,
  Router,
} from 'express';
import type { OpaqueMetadata, WorkspaceDeleteResult, WorkspaceDescriptor } from '../types.js';

interface AppLogger {
  error(error: unknown): void;
  log(message: string): void;
}

interface ErrorHooks {
  logError?: (error: unknown, req: Request, res: Response) => unknown;
  serializeError?: (error: unknown) => unknown;
}

interface CreateAppOptions {
  config?: NodeJS.ProcessEnv;
  errorHooks?: ErrorHooks;
  logError?: ErrorHooks['logError'];
  logger?: AppLogger;
  requestLogger?: RequestHandler;
  routers?: Partial<Record<'agent' | 'chat' | 'intent' | 'knowledgeRepository' | 'workspaces', Router>>;
  serializeError?: ErrorHooks['serializeError'];
  workspaceDelete?: (input: OpaqueMetadata) => Promise<WorkspaceDeleteResult>;
  workspaceCaptureStart?: (input: { workspaceId: string; workspacePath?: string }) => Promise<{ capture: 'started' | 'running' | 'stopped' | 'skipped'; workspaceId: string }>;
  workspaceCaptureStop?: (input: { workspaceId: string; workspacePath?: string }) => Promise<{ capture: 'started' | 'running' | 'stopped' | 'skipped'; workspaceId: string }>;
  workspaceReset?: (input: OpaqueMetadata) => Promise<WorkspaceDescriptor>;
  workspaceActivity?: <T>(workspaceId: string, operation: () => T | Promise<T>) => Promise<T>;
}

const defaultRouters = {
  chat: chatRouter,
  intent: intentRouter,
  knowledgeRepository: knowledgeRepositoryRouter,
};

const accessLogIgnoredGetPaths: ReadonlyArray<RegExp> = [
  /^\/api\/agent\/sessions\/[^/]+\/events$/,
  /^\/api\/agent\/sessions\/[^/]+\/stream$/,
];

function shouldLogAccess(req: Request, enabled: boolean): boolean {
  if (!enabled || req.method === 'OPTIONS') return false;
  if (req.method !== 'GET') return true;
  return !accessLogIgnoredGetPaths.some((pattern) => pattern.test(req.path));
}

function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const routers = {
    ...defaultRouters,
    ...(options.routers || {}),
    workspaces: options.routers?.workspaces || createWorkspacesRouter({
      deleteWorkspace: options.workspaceDelete,
      startWorkspaceCapture: options.workspaceCaptureStart,
      stopWorkspaceCapture: options.workspaceCaptureStop,
      resetWorkspace: options.workspaceReset,
      workspaceActivity: options.workspaceActivity,
    }),
  };
  const config = options.config || process.env;
  const logger = options.logger || console;
  const requestLogger = options.requestLogger;
  const errorHooks = options.errorHooks || {};
  const logError = errorHooks.logError || options.logError;
  const serializeError = errorHooks.serializeError || options.serializeError || serializePublicError;
  const jsonBodyLimit = config.AI_SERVICE_JSON_BODY_LIMIT || config.JSON_BODY_LIMIT || '2mb';
  const accessLogEnabled = config.AI_EFFICIENCY_ACCESS_LOG !== 'false';
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (shouldLogAccess(req, accessLogEnabled)) {
      logger.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl}`);
    }
    next();
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length, Content-Type');
    next();
  });
  app.get(['/favicon.ico'], (_req: Request, res: Response) => res.status(204).end());
  if (requestLogger) app.use(requestLogger);
  app.use(express.json({ limit: jsonBodyLimit }));
  app.options('/{*path}', (_req: Request, res: Response) => res.sendStatus(204));
  app.get('/', (_req: Request, res: Response) => res.json({ status: 'ok', service: 'ai-efficiency-service' }));
  if (routers.agent) app.use('/api/agent', routers.agent);
  if (routers.chat) app.use('/api/chat', routers.chat);
  if (routers.intent) app.use('/api/intent', routers.intent);
  app.use('/api/knowledge-repository', routers.knowledgeRepository);
  app.use('/api/workspaces', routers.workspaces);
  const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
    logger.error(error);
    if (logError) logError(error, req, res);
    const statusCode = error instanceof Error ? error.statusCode : undefined;
    res.status(statusCode ?? 500).json(serializeError(error));
  };
  app.use(errorHandler);
  return app;
}

export { createApp };
