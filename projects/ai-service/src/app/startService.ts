import type { AddressInfo } from 'node:net';
import { toServiceError } from '../types.js';
import { formatServiceListeningMessage } from '../utils/serviceListeningUrls.js';

export interface ServiceServer {
  address?(): AddressInfo | string | null;
  close(callback: (error?: Error) => void): unknown;
  closeAllConnections?(): void;
  once?(event: string, listener: (error: Error) => void): unknown;
  removeListener?(event: string, listener: (error: Error) => void): unknown;
}

export interface ServiceApp {
  listen(port: number, callback: () => void): ServiceServer;
  listen(port: number, host: string, callback: () => void): ServiceServer;
}

interface ServiceLogger {
  log(message: string, details?: unknown): void;
}

interface StartServiceOptions {
  app?: ServiceApp;
  hydrate?: () => number | Promise<number>;
  disposeAgent?: () => unknown | Promise<unknown>;
  port?: number;
  host?: string;
  logger?: ServiceLogger;
}

async function startService({
  app,
  hydrate,
  disposeAgent,
  port = Number(process.env.AI_SERVICE_PORT || process.env.PORT || 3100),
  host = process.env.AI_SERVICE_HOST || process.env.HOST,
  logger = console,
}: StartServiceOptions = {}) {
  assertLifecycleDependency(hydrate, 'hydrate');
  assertLifecycleDependency(disposeAgent, 'disposeAgent');
  let server: ServiceServer | undefined;
  let closePromise: Promise<void> | undefined;
  try {
    await hydrate();
    server = await listen(app, port, host);
    logListening(logger, server, port, host);
    return { server, close: () => closeOnce() };
  } catch (error) {
    try { await closeOnce(); } catch (cleanupError) {
      const failure = toServiceError(error);
      const cleanupFailure = toServiceError(cleanupError);
      failure.cleanupErrors = [cleanupFailure, ...(cleanupFailure.cleanupErrors || [])];
      throw failure;
    }
    throw error;
  }
  async function closeOnce() {
    if (!closePromise) closePromise = closeResources();
    return closePromise;
  }
  async function closeResources() {
    const errors = [];
    let serverClose: Promise<void> | undefined;
    if (server) {
      try { serverClose = closeServer(server); } catch (error) { errors.push(error); }
      try { server.closeAllConnections?.(); } catch (error) { errors.push(error); }
    }
    // 首错顺序固定为连接终止、Agent、server close 完成。
    for (const resource of [() => disposeAgent?.(), () => serverClose]) {
      try { await resource(); } catch (error) { errors.push(error); }
    }
    if (errors.length) {
      const [firstError, ...cleanupErrors] = errors.map(toServiceError);
      if (cleanupErrors.length) firstError.cleanupErrors = cleanupErrors;
      throw firstError;
    }
  }
}

function assertLifecycleDependency(value: unknown, name: string): asserts value is () => unknown {
  if (typeof value !== 'function') {
    throw new TypeError(`startService 缺少 ${name} 生命周期依赖。`);
  }
}

function listen(app: ServiceApp | undefined, port: number, host: string | undefined): Promise<ServiceServer> {
  if (!app) throw new TypeError('startService 缺少 app。');
  return new Promise<ServiceServer>((resolve, reject) => {
    let server: ServiceServer;
    try {
      const onListening = () => {
        server.removeListener?.('error', onError);
        resolve(server);
      };
      server = host ? app.listen(port, host, onListening) : app.listen(port, onListening);
      server.once?.('error', onError);
    } catch (error) { reject(error); }
    function onError(error: Error) { reject(error); }
  });
}

function closeServer(server: ServiceServer): Promise<void> {
  return new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}

function logListening(logger: ServiceLogger, server: ServiceServer, port: number, host?: string): void {
  const boundPort = (() => {
    const address = server.address?.();
    return typeof address === 'object' && address ? address.port : port;
  })();
  logger.log(formatServiceListeningMessage(boundPort, host));
}

export { startService };
