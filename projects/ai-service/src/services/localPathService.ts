const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const MAX_PATH_SEGMENT_BYTES = 200;

interface PathNormalizationOptions {
  allowRoot?: boolean;
  label?: string;
}

function encodeOpaquePathSegment(value: unknown, { fallback = 'workspace' }: { fallback?: string } = {}): string {
  const text = String(value ?? '');
  if (!text) return fallback;
  if (isLegacySafePathSegment(text) && Buffer.byteLength(text, 'utf8') <= MAX_PATH_SEGMENT_BYTES) {
    return text;
  }
  const encoded = isWellFormedUnicode(text)
    ? `~${Buffer.from(text, 'utf8').toString('hex')}`
    : `~u-${encodeUtf16CodeUnits(text)}`;
  return Buffer.byteLength(encoded, 'utf8') <= MAX_PATH_SEGMENT_BYTES
    ? encoded
    : `~h-${crypto.createHash('sha256').update(Buffer.from(text, 'utf16le')).digest('hex')}`;
}

function isLegacySafePathSegment(text: string): boolean {
  return /^[a-z0-9._-]+$/.test(text)
    && text !== '.'
    && text !== '..'
    && !text.includes('..')
    && !text.endsWith('.')
    && !text.endsWith('.lock');
}

function isWellFormedUnicode(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const codeUnit = text.charCodeAt(index);
    if (codeUnit >= 0xD800 && codeUnit <= 0xDBFF) {
      const nextCodeUnit = text.charCodeAt(index + 1);
      if (!(nextCodeUnit >= 0xDC00 && nextCodeUnit <= 0xDFFF)) return false;
      index += 1;
    } else if (codeUnit >= 0xDC00 && codeUnit <= 0xDFFF) {
      return false;
    }
  }
  return true;
}

function encodeUtf16CodeUnits(text: string): string {
  return Array.from({ length: text.length }, (_, index) => text.charCodeAt(index).toString(16).padStart(4, '0')).join('');
}

function normalizeRelativePath(value: unknown, { allowRoot = false, label = 'path' }: PathNormalizationOptions = {}): string {
  const rawPath = String(value ?? '').trim().replace(/\\/g, '/');
  if ((!rawPath && !allowRoot) || rawPath.includes('\0') || isAbsolutePath(rawPath)) {
    throwPathError(`${label} must be a relative path.`);
  }

  const normalizedPath = path.posix.normalize(rawPath || '.').replace(/^\.\//, '');
  if (normalizedPath === '.') {
    if (allowRoot) return '';
    throwPathError(`${label} must not point to the root directory.`);
  }
  if (normalizedPath === '..' || normalizedPath.startsWith('../')) {
    throwPathError(`${label} exceeds its root directory.`);
  }
  return normalizedPath;
}

function resolveRelativePath(rootPath: string, relativePath: unknown, options: PathNormalizationOptions = {}) {
  const normalizedPath = normalizeRelativePath(relativePath, options);
  return {
    relativePath: normalizedPath,
    resolvedPath: normalizedPath
      ? path.resolve(rootPath, ...normalizedPath.split('/'))
      : path.resolve(rootPath),
  };
}

async function assertExistingPathInsideRoot(rootPath: string, targetPath: string, label = 'path'): Promise<string> {
  const [realRoot, realTarget] = await Promise.all([
    fs.realpath(rootPath),
    fs.realpath(targetPath),
  ]);
  if (!isPathInside(realRoot, realTarget)) throwPathError(`${label} resolves outside its root directory.`);
  return realTarget;
}

async function assertWritablePathInsideRoot(rootPath: string, targetPath: string, label = 'path'): Promise<string> {
  const realRoot = await fs.realpath(rootPath);
  let existingAncestor = path.resolve(targetPath);

  while (!await pathExists(existingAncestor)) {
    const parentPath = path.dirname(existingAncestor);
    if (parentPath === existingAncestor) throwPathError(`${label} has no valid parent directory.`);
    existingAncestor = parentPath;
  }

  const realAncestor = await fs.realpath(existingAncestor);
  if (!isPathInside(realRoot, realAncestor)) throwPathError(`${label} resolves outside its root directory.`);
  return path.resolve(targetPath);
}

function isPathInside(rootPath: string, targetPath: string): boolean {
  const relativePath = path.relative(path.resolve(rootPath), path.resolve(targetPath));
  const escapesRoot = relativePath === '..' || relativePath.startsWith(`..${path.sep}`);
  return relativePath === '' || (!escapesRoot && !path.isAbsolute(relativePath));
}

function isAbsolutePath(value: string): boolean {
  return path.posix.isAbsolute(value)
    || path.win32.isAbsolute(value)
    || /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.lstat(targetPath);
    return true;
  } catch (error) {
    if (error instanceof Error && error.code === 'ENOENT') return false;
    throw error;
  }
}

function throwPathError(message: string): never {
  const error = new Error(message);
  error.statusCode = 400;
  throw error;
}

export {
  assertExistingPathInsideRoot,
  assertWritablePathInsideRoot,
  encodeOpaquePathSegment,
  isPathInside,
  normalizeRelativePath,
  pathExists,
  resolveRelativePath,
  throwPathError,
};
