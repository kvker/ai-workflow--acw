const PUBLIC_ERROR_FIELDS = [
  'message',
  'code',
  'codeZh',
  'reason',
  'suggestion',
  'details',
  'policyPlan',
  'retryAfterSeconds',
];
const PUBLIC_PATH_PATTERN = /(?:\/Users\/|\/home\/|\/opt\/|\/var\/|\/tmp\/|[A-Za-z]:[\\/])(?:[^\s"'<>)]*)/g;
import { isRecord, type OpaqueMetadata, type ServiceError } from '../types.js';
import { resolvePublicErrorCodeZh } from './publicErrorCode.js';

function setPublicErrorCode(error: ServiceError, code: string): ServiceError {
  error.code = code;
  const codeZh = resolvePublicErrorCodeZh(code);
  if (codeZh) error.codeZh = codeZh;
  return error;
}

function serializePublicError(error: unknown): OpaqueMetadata {
  const source = isRecord(error) ? error : {};
  const result: OpaqueMetadata = {};

  for (const field of PUBLIC_ERROR_FIELDS) {
    if (source[field] !== undefined) {
      result[field] = sanitizePublicValue(source[field]);
    }
  }

  if (!result.codeZh) {
    const codeZh = resolvePublicErrorCodeZh(result.code);
    if (codeZh) result.codeZh = codeZh;
  }

  if (!result.message) {
    result.message = '服务异常，请稍后重试。';
  }

  return result;
}

function sanitizePublicValue(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === 'string') {
    return sanitizePublicString(value);
  }

  if (!value || typeof value !== 'object') {
    return value;
  }

  if (seen.has(value)) {
    return '[circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizePublicValue(item, seen));
  }

  return Object.fromEntries(Object.entries(value)
    .map(([key, item]) => [key, sanitizePublicValue(item, seen)]));
}

function sanitizePublicString(value: unknown): string {
  return String(value || '').replace(PUBLIC_PATH_PATTERN, '[redacted-path]');
}

export {
  resolvePublicErrorCodeZh,
  setPublicErrorCode,
  sanitizePublicString,
  serializePublicError,
};
