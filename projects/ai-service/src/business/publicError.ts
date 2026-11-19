import type { AppError, UnknownRecord } from './types';
import { resolvePublicErrorCodeZh } from '../utils/publicErrorCode';

export function createPublicError(message: string, statusCode: number, code: string, details?: unknown): AppError {
  const error = new Error(message) as AppError;
  error.statusCode = statusCode;
  error.code = code;
  error.codeZh = resolvePublicErrorCodeZh(code);
  if (details !== undefined) error.details = details;
  return error;
}

export function serializePublicError(error: unknown): UnknownRecord {
  const publicError = error instanceof Error ? error as AppError : undefined;
  const codeZh = publicError?.codeZh || resolvePublicErrorCodeZh(publicError?.code);
  return {
    message: publicError?.message || 'Internal Server Error',
    ...(publicError?.code ? { code: publicError.code } : {}),
    ...(codeZh ? { codeZh } : {}),
    ...(publicError?.details !== undefined ? { details: publicError.details } : {}),
  };
}
