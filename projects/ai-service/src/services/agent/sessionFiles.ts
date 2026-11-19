const fs = require('node:fs/promises');
const path = require('node:path');
const { resolveWorkspaceVisiblePath, toWorkspaceRelativePath } = require('./pathVisibility');
import type { AgentSession, OpaqueMetadata } from '../../types.js';

interface ClipboardFileInput extends OpaqueMetadata {
  buffer?: Buffer;
  name?: unknown;
  relativePath?: unknown;
  batchId?: unknown;
  overwrite?: boolean;
  type?: unknown;
}

interface SessionFileInput extends OpaqueMetadata {
  path?: unknown;
}

async function saveClipboardFile(session: AgentSession, input: ClipboardFileInput = {}) {
  const buffer = Buffer.isBuffer(input.buffer) ? input.buffer : Buffer.from([]);

  if (buffer.length === 0) {
    const error = new Error('上传文件不能为空。');
    error.statusCode = 400;
    throw error;
  }

  const safePath = createSafeUploadPath(input.name, input.relativePath, input.batchId);
  const targetPath = path.join(session.cwd, 'tmp', safePath);

  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, buffer, { flag: input.overwrite ? 'w' : 'wx' });

  return {
    name: safePath,
    path: toWorkspaceRelativePath(session, targetPath),
    size: buffer.length,
    type: input.type ? String(input.type) : '',
  };
}

async function readSessionFile(session: AgentSession, input: SessionFileInput = {}) {
  const requestedPath = normalizeRequestedFilePath(input.path);
  const targetPath = resolveWorkspaceVisiblePath(session, requestedPath);

  let stat;

  try {
    stat = await fs.stat(targetPath);
  } catch (error) {
    if (error instanceof Error && error.code === 'ENOENT') {
      const notFoundError = new Error('文件不存在。');
      notFoundError.statusCode = 404;
      throw notFoundError;
    }

    throw error;
  }

  if (!stat.isFile()) {
    const error = new Error('该路径不是文件。');
    error.statusCode = 400;
    throw error;
  }

  return {
    path: targetPath,
    name: path.basename(targetPath),
    size: stat.size,
    type: getContentType(targetPath),
    content: await fs.readFile(targetPath),
  };
}

function normalizeRequestedFilePath(value: unknown): string {
  const requestedPath = String(value || '').trim();

  if (!requestedPath) {
    const error = new Error('缺少文件路径。');
    error.statusCode = 400;
    throw error;
  }

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(requestedPath)) {
    const error = new Error('文件路径必须位于当前会话工作区内。');
    error.statusCode = 400;
    throw error;
  }

  return requestedPath;
}

function createSafeUploadPath(name: unknown, relativePath: unknown, batchId: unknown): string {
  const relativeSegments = String(relativePath || '')
    .replace(/\\/g, '/')
    .split('/')
    .map(createSafePathSegment)
    .filter(Boolean);

  if (relativeSegments.length > 0) {
    const safeBatchId = createSafePathSegment(batchId || createUploadStamp());

    return path.join(safeBatchId, ...relativeSegments);
  }

  return createSafeUploadName(name);
}

function createSafeUploadName(name: unknown): string {
  const extension = path.extname(String(name || '')).replace(/[^.\w-]/g, '');
  const basename = path.basename(String(name || 'clipboard-file'), extension)
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'clipboard-file';
  const stamp = createUploadStamp();
  const random = Math.random().toString(36).slice(2, 8);

  return `${stamp}-${random}-${basename}${extension}`;
}

function createUploadStamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function createSafePathSegment(segment: unknown): string {
  const safeSegment = String(segment || '')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 120);

  return !safeSegment || safeSegment === '.' || safeSegment === '..' ? '' : safeSegment;
}

function getContentType(filePath: string): string {
  const contentTypes: Record<string, string> = {
    '.7z': 'application/x-7z-compressed',
    '.csv': 'text/csv; charset=utf-8',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.gif': 'image/gif',
    '.htm': 'text/html; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.json': 'application/json; charset=utf-8',
    '.md': 'text/plain; charset=utf-8',
    '.pdf': 'application/pdf',
    '.png': 'image/png',
    '.ppt': 'application/vnd.ms-powerpoint',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.rar': 'application/vnd.rar',
    '.svg': 'image/svg+xml; charset=utf-8',
    '.tsv': 'text/tab-separated-values; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.webp': 'image/webp',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.zip': 'application/zip',
  };

  return contentTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

export {
  createSafeUploadPath,
  getContentType,
  normalizeRequestedFilePath,
  readSessionFile,
  saveClipboardFile,
};
