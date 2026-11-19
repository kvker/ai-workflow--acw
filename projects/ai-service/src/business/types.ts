export type UnknownRecord = Record<string, unknown>;

export interface AppError extends Error {
  statusCode?: number;
  code?: string;
  codeZh?: string;
  details?: unknown;
  cleanupErrors?: unknown[];
}

export interface Logger {
  info(event: string, fields?: UnknownRecord): unknown;
  warn(event: string, fields?: UnknownRecord): unknown;
  error(event: string, fields?: UnknownRecord): unknown;
}
