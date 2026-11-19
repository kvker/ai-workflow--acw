import { loadEnv } from './src/config/loadEnv.js';
import { assertGitIdentityConfig } from './src/config/gitIdentityConfig.js';

loadEnv(process.env.AI_EFFICIENCY_ENV_PATH);

async function main() {
  assertGitIdentityConfig();
  const [
    { prepareAgentRuntimeEnvironment },
    { createAgentModule },
    { createApp },
    { startService },
  ] = await Promise.all([
    import('./src/config/prepareAgentRuntimeEnvironment.js'),
    import('./src/app/createAgentModule.js'),
    import('./src/app/createApp.js'),
    import('./src/app/startService.js'),
  ]);
  prepareAgentRuntimeEnvironment();
  const agentModule = createAgentModule();
  return startService({
    app: createApp({
      routers: { agent: agentModule.router },
      workspaceDelete: agentModule.deleteWorkspace,
      workspaceReset: agentModule.resetWorkspace,
      workspaceActivity: agentModule.workspaceActivity,
    }),
    disposeAgent: agentModule.dispose,
    hydrate: agentModule.hydrateSessions,
  });
}

interface ShutdownProcess {
  exitCode?: string | number | null;
  on(event: string, listener: () => void): unknown;
  removeListener(event: string, listener: () => void): unknown;
}

interface ShutdownLogger {
  error(message: string, error: unknown): void;
}

interface ShutdownOptions {
  close: () => unknown | Promise<unknown>;
  processTarget?: ShutdownProcess;
  logger?: ShutdownLogger;
}

function registerShutdownHandlers({ close, processTarget = process, logger = console }: ShutdownOptions) {
  let closePromise: Promise<void> | undefined;
  const handlers = new Map(['SIGTERM', 'SIGINT'].map((signal) => [signal, () => { void shutdown(); }]));
  const unregister = () => handlers.forEach((handler, signal) => processTarget.removeListener(signal, handler));
  const shutdown = () => {
    if (!closePromise) {
      closePromise = Promise.resolve().then(close).then(() => undefined).catch((error) => {
        logger.error('Failed to close AI Efficiency service.', error);
        processTarget.exitCode = 1;
      }).finally(unregister);
    }
    return closePromise;
  };
  handlers.forEach((handler, signal) => processTarget.on(signal, handler));
  return { shutdown, unregister };
}

if (require.main === module) {
  main().then(({ close }) => registerShutdownHandlers({ close })).catch((error) => {
    console.error('Failed to load Agent sessions.', error);
    process.exitCode = 1;
  });
}

export { main, registerShutdownHandlers };
