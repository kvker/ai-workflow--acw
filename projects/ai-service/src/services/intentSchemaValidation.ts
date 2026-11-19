import { createPublicError } from '../business/publicError';
import { isRecord } from '../types';

/** 物料压缩产物的 JSON Schema 子集校验；只做通用结构校验，不解释业务语义。 */
export function validateSchema(value: unknown, schema: Record<string, unknown>, path: string): void {
  if (schema.$ref !== undefined || schema.oneOf !== undefined || schema.allOf !== undefined) {
    throw createPublicError('preprocess.format.schema 使用了暂不支持的 JSON Schema 关键字。', 400, 'PREPROCESS_CONFIG_INVALID');
  }
  if (Array.isArray(schema.anyOf)) {
    const errors: unknown[] = [];
    for (const candidate of schema.anyOf) {
      if (!isRecord(candidate)) continue;
      try {
        validateSchema(value, candidate, path);
        return;
      } catch (error) {
        errors.push(error);
      }
    }
    throw createPublicError(`预处理输出不匹配 ${path} 的 anyOf。`, 502, 'PREPROCESS_OUTPUT_INVALID');
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((item) => Object.is(item, value))) {
    throw createPublicError(`预处理输出 ${path} 不在枚举范围内。`, 502, 'PREPROCESS_OUTPUT_INVALID');
  }
  if (schema.type !== undefined && !matchesType(value, schema.type)) {
    throw createPublicError(`预处理输出 ${path} 类型不匹配。`, 502, 'PREPROCESS_OUTPUT_INVALID');
  }
  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      throw createPublicError(`预处理输出 ${path} 长度不足。`, 502, 'PREPROCESS_OUTPUT_INVALID');
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      throw createPublicError(`预处理输出 ${path} 长度超限。`, 502, 'PREPROCESS_OUTPUT_INVALID');
    }
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      throw createPublicError(`预处理输出 ${path} 数组项不足。`, 502, 'PREPROCESS_OUTPUT_INVALID');
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      throw createPublicError(`预处理输出 ${path} 数组项超限。`, 502, 'PREPROCESS_OUTPUT_INVALID');
    }
    if (isRecord(schema.items)) {
      value.forEach((item, index) => validateSchema(item, schema.items as Record<string, unknown>, `${path}[${index}]`));
    }
    return;
  }
  if (isRecord(value)) {
    const required = Array.isArray(schema.required) ? schema.required : [];
    for (const key of required) {
      if (typeof key === 'string' && !Object.hasOwn(value, key)) {
        throw createPublicError(`预处理输出缺少字段 ${path}.${key}。`, 502, 'PREPROCESS_OUTPUT_INVALID');
      }
    }
    const properties = isRecord(schema.properties) ? schema.properties : {};
    for (const [key, property] of Object.entries(properties)) {
      if (!Object.hasOwn(value, key)) continue;
      if (isRecord(property)) validateSchema(value[key], property, `${path}.${key}`);
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(properties, key)) {
          throw createPublicError(`预处理输出包含未声明字段 ${path}.${key}。`, 502, 'PREPROCESS_OUTPUT_INVALID');
        }
      }
    }
  }
}

export function normalizePreservePaths(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw createPublicError('preprocess.preserve 必须是字符串数组。', 400, 'PREPROCESS_CONFIG_INVALID');
  }
  return value.map((item) => {
    if (typeof item !== 'string' || !item.trim()) {
      throw createPublicError('preprocess.preserve 必须是字符串数组。', 400, 'PREPROCESS_CONFIG_INVALID');
    }
    return item.trim();
  });
}

export function readPointer(root: unknown, pointer: string): unknown {
  if (pointer === '' || pointer === '/') {
    throw createPublicError('preprocess.preserve 不允许指向根节点。', 400, 'PREPROCESS_CONFIG_INVALID');
  }
  if (!pointer.startsWith('/')) {
    throw createPublicError(`preprocess.preserve 必须是 JSON Pointer：${pointer}`, 400, 'PREPROCESS_CONFIG_INVALID');
  }
  let current = root;
  for (const raw of pointer.slice(1).split('/')) {
    const key = raw.replaceAll('~1', '/').replaceAll('~0', '~');
    if (Array.isArray(current)) {
      const index = Number(key);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
      current = current[index];
    } else if (isRecord(current)) {
      if (!Object.hasOwn(current, key)) return undefined;
      current = current[key];
    } else {
      return undefined;
    }
  }
  return current;
}

export function writePointer(root: Record<string, unknown>, pointer: string, value: unknown): void {
  if (pointer === '' || pointer === '/') {
    throw createPublicError('preprocess.preserve 不允许指向根节点。', 400, 'PREPROCESS_CONFIG_INVALID');
  }
  if (!pointer.startsWith('/')) {
    throw createPublicError(`preprocess.preserve 必须是 JSON Pointer：${pointer}`, 400, 'PREPROCESS_CONFIG_INVALID');
  }
  const parts = pointer.slice(1).split('/').map((raw) => raw.replaceAll('~1', '/').replaceAll('~0', '~'));
  let current: unknown = root;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const key = parts[index];
    if (Array.isArray(current)) {
      const arrayIndex = Number(key);
      if (!Number.isInteger(arrayIndex) || arrayIndex < 0 || arrayIndex >= current.length) {
        throw createPublicError(`preprocess.preserve 路径无效：${pointer}`, 400, 'PREPROCESS_PRESERVE_INVALID');
      }
      current = current[arrayIndex];
    } else if (isRecord(current)) {
      const next = current[key];
      if (next === undefined) {
        current[key] = {};
        current = current[key];
      } else if (isRecord(next) || Array.isArray(next)) {
        current = next;
      } else {
        throw createPublicError(`preprocess.preserve 路径无效：${pointer}`, 400, 'PREPROCESS_PRESERVE_INVALID');
      }
    } else {
      throw createPublicError(`preprocess.preserve 路径无效：${pointer}`, 400, 'PREPROCESS_PRESERVE_INVALID');
    }
  }
  const last = parts[parts.length - 1];
  if (Array.isArray(current)) {
    const arrayIndex = Number(last);
    if (!Number.isInteger(arrayIndex) || arrayIndex < 0) {
      throw createPublicError(`preprocess.preserve 路径无效：${pointer}`, 400, 'PREPROCESS_PRESERVE_INVALID');
    }
    current[arrayIndex] = value;
    return;
  }
  if (!isRecord(current)) {
    throw createPublicError(`preprocess.preserve 路径无效：${pointer}`, 400, 'PREPROCESS_PRESERVE_INVALID');
  }
  current[last] = value;
}

function matchesType(value: unknown, type: unknown): boolean {
  const expected = Array.isArray(type) ? type : [type];
  return expected.some((item) => {
    if (item === 'object') return isRecord(value);
    if (item === 'array') return Array.isArray(value);
    if (item === 'string') return typeof value === 'string';
    if (item === 'number') return typeof value === 'number' && Number.isFinite(value);
    if (item === 'integer') return typeof value === 'number' && Number.isSafeInteger(value);
    if (item === 'boolean') return typeof value === 'boolean';
    if (item === 'null') return value === null;
    return true;
  });
}
