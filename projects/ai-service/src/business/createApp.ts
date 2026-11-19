import express, {
  type ErrorRequestHandler,
  type Express,
  type RequestHandler,
  type Router,
} from 'express';
import { serializePublicError } from './publicError';
import type { AppError, Logger } from './types';

export function createApp(options: {
  logger?: Pick<Logger, 'error'>;
  jsonBodyLimit?: string;
  router: Router;
}): Express {
  const app = express();
  const logger = options.logger || console;

  const cors: RequestHandler = (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader(
      'Access-Control-Allow-Headers',
      req.headers['access-control-request-headers'] || 'Content-Type, X-Request-Id',
    );
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Length, Content-Type, X-Request-Id, Deprecation, Link',
    );
    next();
  };
  app.use(cors);
  app.use(express.json({ limit: options.jsonBodyLimit || '2mb' }));
  app.options('/{*path}', (_req, res) => res.sendStatus(204));

  const health: RequestHandler = (_req, res) => res.json({ status: 'ok', service: 'business-service' });
  app.get('/', health);
  app.get('/health', health);
  app.use('/api', options.router);

  const handleError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const appError = error instanceof Error ? error as AppError & { status?: number } : undefined;
    const statusCode = appError?.statusCode || appError?.status || 500;
    logger.error?.('http.request_failed', {
      statusCode,
      errorCode: appError?.code || 'BUSINESS_SERVICE_ERROR',
    });
    res.status(statusCode).json(serializePublicError(error));
  };
  app.use(handleError);
  return app;
}
