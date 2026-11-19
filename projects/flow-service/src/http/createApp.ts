import express, { type NextFunction, type Request, type Response } from 'express';
import type { WorkflowEngine } from '../engine/workflowEngine';
import type { WorkflowDefinition } from '../domain/types';

export interface AppDependencies {
  engine: WorkflowEngine;
  definition: WorkflowDefinition;
}

export function createApp({ engine, definition }: AppDependencies) {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', workflowId: definition.id });
  });

  app.get('/api/workflow', (_req: Request, res: Response) => {
    res.json(definition);
  });

  app.post('/api/tasks', asyncHandler(async (req, res) => {
    const task = await engine.createTask({
      title: String(req.body?.title || ''),
      description: String(req.body?.description || ''),
    });
    res.status(201).json(task);
  }));

  app.get('/api/tasks', asyncHandler(async (_req, res) => {
    res.json({ tasks: await engine.listTasks() });
  }));

  app.get('/api/tasks/:taskId', asyncHandler(async (req, res) => {
    res.json(await engine.getTask(String(req.params.taskId)));
  }));

  app.post('/api/tasks/:taskId/start', asyncHandler(async (req, res) => {
    res.json(await engine.start(String(req.params.taskId)));
  }));

  app.post('/api/tasks/:taskId/run', asyncHandler(async (req, res) => {
    res.json(await engine.run(String(req.params.taskId)));
  }));

  app.post('/api/tasks/:taskId/handoff', asyncHandler(async (req, res) => {
    res.json(await engine.submitHandoff(String(req.params.taskId), {
      nodeId: typeof req.body?.nodeId === 'string' ? req.body.nodeId : undefined,
      action: req.body?.action === 'in' || req.body?.action === 'do' || req.body?.action === 'out'
        ? req.body.action
        : undefined,
      result: req.body?.result,
      summary: String(req.body?.summary || ''),
      outputs: isRecord(req.body?.outputs) ? req.body.outputs : {},
      evidence: Array.isArray(req.body?.evidence)
        ? req.body.evidence.filter((item: unknown): item is string => typeof item === 'string')
        : [],
    }));
  }));

  app.post('/api/tasks/:taskId/complete', asyncHandler(async (req, res) => {
    res.json(await engine.completeManual(String(req.params.taskId)));
  }));

  app.post('/api/tasks/:taskId/resume', asyncHandler(async (req, res) => {
    res.json(await engine.resume(String(req.params.taskId)));
  }));

  app.get('/api/tasks/:taskId/handoffs', asyncHandler(async (req, res) => {
    res.json({ handoffs: await engine.listHandoffs(String(req.params.taskId)) });
  }));

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const statusCode = isRecord(error) && typeof error.statusCode === 'number'
      ? error.statusCode
      : 500;
    const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'INTERNAL_ERROR';
    const message = error instanceof Error ? error.message : 'internal error';
    res.status(statusCode).json({ error: { code, message } });
  });

  return app;
}

function asyncHandler(
  handler: (req: Request, res: Response) => Promise<void>,
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
