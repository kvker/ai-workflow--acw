import type { Server } from 'node:http';
import type { AppError, Logger } from './types';
import { formatServiceListeningMessage } from '../utils/serviceListeningUrls';

export interface StartedService {
  server: Server;
  close(): Promise<void>;
}

export interface ListenApplication {
  listen(port: number, host: string, callback: () => void): Server;
}

export async function startService(options: {
  app: ListenApplication;
  hydrate: () => Promise<unknown>;
  dispose: () => Promise<unknown>;
  port?: number;
  host?: string;
  logger?: Pick<Logger, 'info'>;
}): Promise<StartedService> {
  const port = options.port ?? 3200;
  const host = options.host || '127.0.0.1';
  const logger = options.logger || console;
  let server: Server | undefined;
  let closePromise: Promise<void> | undefined;

  try {
    await options.hydrate();
    server = await listen(options.app, port, host);
    const address = server.address();
    const boundPort = typeof address === 'object' && address ? address.port : port;
    logger.info?.(formatServiceListeningMessage(boundPort, host));
    return { server, close: closeOnce };
  } catch (error: unknown) {
    await closeOnce().catch((cleanupError: unknown) => {
      if (error instanceof Error) (error as AppError).cleanupErrors = [cleanupError];
    });
    throw error;
  }

  function closeOnce(): Promise<void> {
    if (!closePromise) closePromise = closeResources();
    return closePromise;
  }

  async function closeResources(): Promise<void> {
    const errors: unknown[] = [];
    if (server) {
      try { await closeServer(server); } catch (error) { errors.push(error); }
    }
    try { await options.dispose(); } catch (error) { errors.push(error); }
    if (errors.length > 0) {
      const [first, ...rest] = errors;
      if (rest.length > 0 && first instanceof Error) (first as AppError).cleanupErrors = rest;
      throw first;
    }
  }
}

function listen(app: ListenApplication, port: number, host: string): Promise<Server> {
  return new Promise<Server>((resolve, reject) => {
    let server: Server;
    try {
      server = app.listen(port, host, () => {
        server.removeListener('error', onError);
        resolve(server);
      });
      server.once('error', onError);
    } catch (error) {
      reject(error);
    }
    function onError(error: Error) { reject(error); }
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.close((error) => (
      (error as NodeJS.ErrnoException | undefined)?.code === 'ERR_SERVER_NOT_RUNNING'
        ? resolve()
        : error ? reject(error) : resolve()
    ));
    server.closeAllConnections?.();
  });
}
