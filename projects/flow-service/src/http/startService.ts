import path from 'node:path';
import { createApp } from './createApp';
import { WorkflowEngine } from '../engine/workflowEngine';
import { DEFAULT_WORKFLOW } from '../domain/defaultWorkflow';
import { FileTaskStore } from '../store/taskStore';
import { FileHandoffStore } from '../skills/handoffStore';
import { createPassingSkillRunner } from '../skills/skillRunner';
import { loadRootEnv } from '../config/loadEnv';

export interface ServiceConfig {
  host: string;
  port: number;
  dataDir: string;
}

export function resolveConfig(env: NodeJS.ProcessEnv = process.env): ServiceConfig {
  const port = Number(env.FLOW_SERVICE_PORT || env.PORT || 13104);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error('FLOW_SERVICE_PORT must be an integer between 0 and 65535.');
  }
  return {
    host: String(env.FLOW_SERVICE_HOST || env.HOST || '127.0.0.1').trim(),
    port,
    dataDir: path.resolve(String(env.FLOW_DATA_DIR || './data').trim()),
  };
}

export async function startService(config?: ServiceConfig) {
  loadRootEnv();
  const resolved = config || resolveConfig();
  const taskStore = new FileTaskStore(path.join(resolved.dataDir, 'tasks.json'));
  const handoffStore = new FileHandoffStore(path.join(resolved.dataDir, 'handoffs'));
  const engine = new WorkflowEngine({
    definition: DEFAULT_WORKFLOW,
    store: taskStore,
    skillRunner: createPassingSkillRunner(),
    handoffStore,
  });
  const app = createApp({ engine, definition: DEFAULT_WORKFLOW });
  const server = app.listen(resolved.port, resolved.host, () => {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : resolved.port;
    console.log(`flow-service listening on http://${resolved.host}:${port}`);
  });

  const shutdown = (signal: string) => {
    console.log(`flow-service shutting down on ${signal}`);
    server.close(() => process.exit(0));
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  return { app, engine, server };
}
