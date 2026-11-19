const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { assertWritablePathInsideRoot } = require('./localPathService');
const {
  extractZipToRawInput,
  isZipBuffer,
  parseOverwriteFiles,
  sanitizeRelativeFilePath,
  sanitizeZipFileName,
} = require('./workspaceRawInputZip');
import type { Dirent, Stats } from 'node:fs';
import { isNodeError, type OpaqueMetadata } from '../types.js';

interface ArtifactReadInput extends OpaqueMetadata {
  path?: unknown;
  optional?: boolean;
}

interface ArtifactFile {
  title: string;
  path: string;
  content: string;
  size: number;
  updatedAt: string;
}

interface ArtifactEntry {
  path: string;
  relativePath: string;
  stats: Stats;
}

function resolveArtifactsRoot(workspacePath: string): string {
  return path.join(workspacePath, 'artifacts');
}

async function assertArtifactsRoot(artifactsRoot: string): Promise<void> {
  try {
    const stats = await fs.lstat(artifactsRoot);
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      throwWorkspaceArtifactError('产物根目录无效。');
    }
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return;
    throw error;
  }
}

async function listWorkspaceArtifacts(workspacePath: string) {
  const artifactsRoot = resolveArtifactsRoot(workspacePath);
  await assertArtifactsRoot(artifactsRoot);
  return { artifactsRoot, files: await listArtifactFiles(artifactsRoot) };
}

async function listArtifactInventory(workspacePath: string) {
  const artifactsRoot = resolveArtifactsRoot(workspacePath);
  await assertArtifactsRoot(artifactsRoot);
  const files = await collectArtifactInventoryEntries(artifactsRoot, artifactsRoot);
  return {
    artifactsRoot,
    files: files.sort((left, right) => (
      String(right.updatedAt).localeCompare(String(left.updatedAt))
      || left.path.localeCompare(right.path)
    )),
  };
}

async function readWorkspaceSnapshot(workspacePath: string): Promise<{ content: string }> {
  try {
    return { content: await fs.readFile(path.join(workspacePath, 'snapshot.json'), 'utf8') };
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      const notFoundError = new Error('Workspace snapshot.json does not exist.');
      notFoundError.statusCode = 404;
      throw notFoundError;
    }
    throw error;
  }
}


async function readWorkspaceArtifactPreview(workspacePath: string, targetPath: unknown): Promise<ArtifactFile> {
  const result = await readWorkspaceArtifactFile(workspacePath, { path: targetPath });
  if (!result.file) throwWorkspaceArtifactError('产物文件不存在。');
  return result.file;
}

async function readWorkspaceArtifactFile(workspacePath: string, input: ArtifactReadInput = {}): Promise<{ file?: ArtifactFile }> {
  const artifactsRoot = resolveArtifactsRoot(workspacePath);
  await assertArtifactsRoot(artifactsRoot);
  let artifactPath: string;
  try {
    artifactPath = await resolveArtifactPath(artifactsRoot, normalizeArtifactReadPath(input.path));
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      if (input.optional) return {};
      const notFoundError = new Error('产物文件不存在。');
      notFoundError.statusCode = 404;
      throw notFoundError;
    }
    throw error;
  }
  const stats = await fs.stat(artifactPath);
  if (!stats.isFile()) {
    throwWorkspaceArtifactError('产物路径必须是文件。');
  }
  return {
    file: {
      title: path.basename(artifactPath),
      path: artifactPath,
      content: await fs.readFile(artifactPath, 'utf8'),
      size: stats.size,
      updatedAt: stats.mtime.toISOString(),
    },
  };
}

function normalizeArtifactReadPath(targetPath: unknown): unknown {
  const rawPath = Array.isArray(targetPath) ? targetPath[0] : targetPath;
  if (typeof rawPath !== 'string' || path.isAbsolute(rawPath)) return rawPath;
  const normalized = path.posix.normalize(rawPath.replace(/\\/g, '/').replace(/^\.\//, ''));
  return normalized.startsWith('artifacts/') ? normalized.slice('artifacts/'.length) : normalized;
}

async function storeRawInputZip({ fileName, overwriteFiles, targetDirectory = 'raw-input', workspacePath, zipFile }: {
  fileName: string;

  overwriteFiles: string[];
  targetDirectory?: unknown;
  workspacePath: string;
  zipFile: Buffer | null;
}) {
  if (!fileName) {
    throwWorkspaceArtifactError('缺少 zip 文件名参数。');
  }
  if (!Buffer.isBuffer(zipFile) || zipFile.length === 0) {
    throwWorkspaceArtifactError('zip 文件内容不能为空。');
  }
  if (!isZipBuffer(zipFile)) {
    throwWorkspaceArtifactError('仅支持 zip 文件。');
  }

  const relativeTargetDirectory = sanitizeRelativeFilePath(targetDirectory);
  if (!relativeTargetDirectory) {
    throwWorkspaceArtifactError('目标目录必须是工作区 artifacts 下的相对路径。');
  }
  const artifactsRoot = resolveArtifactsRoot(workspacePath);
  await assertArtifactsRoot(artifactsRoot);
  await fs.mkdir(artifactsRoot, { recursive: true });
  await assertArtifactsRoot(artifactsRoot);
  const rawInputDir = path.join(artifactsRoot, relativeTargetDirectory);
  await assertWritablePathInsideRoot(artifactsRoot, rawInputDir, 'targetDirectory');
  await fs.mkdir(rawInputDir, { recursive: true });
  await assertWritablePathInsideRoot(artifactsRoot, rawInputDir, 'targetDirectory');
  const uploadTempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'raw-input-upload-'));
  const tmpZipPath = path.join(uploadTempDir, 'upload.zip');
  try {
    await fs.writeFile(tmpZipPath, zipFile, { flag: 'wx' });
    const extraction = await extractZipToRawInput({ rawInputDir, tmpZipPath, overwriteFiles });
    return {
      ...extraction,
      fileName,
      size: zipFile.length,
      targetDir: rawInputDir,
    };
  } finally {
    await fs.rm(uploadTempDir, { recursive: true, force: true });
  }
}

async function prepareWorkspaceForOpen(workspacePath: string) {
  await fs.mkdir(workspacePath, { recursive: true });
  return { status: 'ready', path: workspacePath };
}

function resolveRepositoriesBaseDir(workspacePath: string): string {
  return path.join(workspacePath, 'repos');
}

function throwWorkspaceArtifactError(message: string): never {
  const error = new Error(message);
  error.statusCode = 400;
  throw error;
}

async function listArtifactFiles(artifactsRoot: string) {
  await assertArtifactsRoot(artifactsRoot);
  const entries = await collectMarkdownArtifactEntries(artifactsRoot, artifactsRoot);
  return entries.map((entry) => ({
    title: entry.relativePath,
    path: entry.path,
    node: path.dirname(entry.relativePath) === '.' ? 'artifacts' : path.dirname(entry.relativePath),
    size: entry.stats.size,
    updatedAt: entry.stats.mtime.toISOString(),
  })).sort((a, b) => {
    const byUpdatedAt = String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    return byUpdatedAt || a.path.localeCompare(b.path);
  });
}

async function collectMarkdownArtifactEntries(rootDir: string, currentDir: string): Promise<ArtifactEntry[]> {
  const entries = await readDirectoryEntries(currentDir);
  const files: ArtifactEntry[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    const entryPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectMarkdownArtifactEntries(rootDir, entryPath));
      continue;
    }
    if (!entry.isFile() || entry.name === 'AGENTS.md' || !entry.name.toLowerCase().endsWith('.md')) {
      continue;
    }
    files.push({
      path: entryPath,
      relativePath: path.relative(rootDir, entryPath),
      stats: await fs.stat(entryPath),
    });
  }
  return files;
}

async function collectArtifactInventoryEntries(rootDir: string, currentDir: string): Promise<Array<{
  path: string;
  size: number;
  updatedAt: string;
}>> {
  const entries = await readDirectoryEntries(currentDir);
  const files: Array<{ path: string; size: number; updatedAt: string }> = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const entryPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectArtifactInventoryEntries(rootDir, entryPath));
      continue;
    }
    if (!entry.isFile()) continue;
    const stats = await fs.stat(entryPath);
    files.push({
      path: path.relative(rootDir, entryPath),
      size: stats.size,
      updatedAt: stats.mtime.toISOString(),
    });
  }
  return files;
}

async function resolveArtifactPath(artifactsRoot: string, targetPath: unknown): Promise<string> {
  const rawPath = Array.isArray(targetPath) ? targetPath[0] : targetPath;
  const artifactPath = String(rawPath || '').trim();
  if (!artifactPath) {
    const error = new Error('缺少产物路径。');
    error.statusCode = 400;
    throw error;
  }
  const resolvedRoot = path.resolve(artifactsRoot);
  const rootStats = await fs.lstat(resolvedRoot);
  if (rootStats.isSymbolicLink() || !rootStats.isDirectory()) {
    throwWorkspaceArtifactError('产物根目录无效。');
  }
  const resolvedPath = path.isAbsolute(artifactPath)
    ? path.resolve(artifactPath)
    : path.resolve(resolvedRoot, artifactPath);
  const relativePath = path.relative(resolvedRoot, resolvedPath);
  if (escapesRoot(relativePath) || path.isAbsolute(relativePath)) {
    const error = new Error('产物路径超出当前产物目录。');
    error.statusCode = 400;
    throw error;
  }
  const realRoot = await fs.realpath(resolvedRoot);
  const realPath = await fs.realpath(resolvedPath);
  const realRelativePath = path.relative(realRoot, realPath);
  if (escapesRoot(realRelativePath) || path.isAbsolute(realRelativePath)) {
    const error = new Error('产物路径解析后超出当前产物目录。');
    error.statusCode = 400;
    throw error;
  }
  return realPath;
}

async function readDirectoryEntries(targetPath: string): Promise<Dirent[]> {
  try {
    return await fs.readdir(targetPath, { withFileTypes: true });
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

function escapesRoot(relativePath: string): boolean {
  return relativePath === '..' || relativePath.startsWith(`..${path.sep}`);
}

async function listDirectArtifactFiles(workspacePath: string) {
  const resolvedRoot = await fs.realpath(workspacePath);
  const artifactsRoot = resolveArtifactsRoot(resolvedRoot);
  await assertArtifactsRoot(artifactsRoot);
  const resolvedArtifacts = await fs.realpath(artifactsRoot);
  const relativePath = path.relative(resolvedRoot, resolvedArtifacts);
  if (escapesRoot(relativePath) || path.isAbsolute(relativePath)) {
    throwWorkspaceArtifactError('Forbidden');
  }
  const entries = await readDirectoryEntries(resolvedArtifacts);
  return {
    files: entries
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort(),
  };
}

async function writeWorkspaceArtifactFile(workspacePath: string, input: {
  content: Buffer;
  overwrite?: boolean;
  path?: unknown;
}): Promise<{ path: string; size: number; updatedAt: string }> {
  const artifactsRoot = resolveArtifactsRoot(workspacePath);
  await assertArtifactsRoot(artifactsRoot);
  await fs.mkdir(artifactsRoot, { recursive: true });
  await assertArtifactsRoot(artifactsRoot);
  const relativePath = normalizeArtifactWritePath(input.path);
  if (!Buffer.isBuffer(input.content) || input.content.length === 0) {
    throwWorkspaceArtifactError('产物文件内容不能为空。');
  }
  const targetPath = path.resolve(artifactsRoot, ...relativePath.split('/'));
  if (targetPath === path.resolve(artifactsRoot)) {
    throwWorkspaceArtifactError('产物路径必须是文件。');
  }
  await assertWritablePathInsideRoot(artifactsRoot, targetPath, 'artifactPath');
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  // mkdir 之后再次校验，避免并发创建出的父目录是逃逸符号链接。
  await assertWritablePathInsideRoot(artifactsRoot, targetPath, 'artifactPath');
  try {
    await fs.writeFile(targetPath, input.content, { flag: input.overwrite ? 'w' : 'wx' });
  } catch (error) {
    if (isNodeError(error) && error.code === 'EEXIST') {
      const conflictError = new Error('产物文件已存在，不能覆盖。');
      conflictError.statusCode = 409;
      throw conflictError;
    }
    throw error;
  }
  const stats = await fs.stat(targetPath);
  return { path: relativePath, size: stats.size, updatedAt: stats.mtime.toISOString() };
}

function normalizeArtifactWritePath(targetPath: unknown): string {
  const rawPath = Array.isArray(targetPath) ? targetPath[0] : targetPath;
  const normalized = String(rawPath || '').trim().replace(/\\/g, '/').replace(/^\.\/+/, '');
  if (!normalized || normalized.startsWith('/') || normalized.split('/').includes('..')) {
    throwWorkspaceArtifactError('产物路径必须是 artifacts 下的相对文件路径。');
  }
  const posixPath = path.posix.normalize(normalized);
  const withoutArtifactsPrefix = posixPath.startsWith('artifacts/')
    ? posixPath.slice('artifacts/'.length)
    : posixPath;
  if (!withoutArtifactsPrefix || withoutArtifactsPrefix.endsWith('/') || withoutArtifactsPrefix.split('/').includes('..')) {
    throwWorkspaceArtifactError('产物路径必须是 artifacts 下的相对文件路径。');
  }
  return withoutArtifactsPrefix;
}

async function readWorkspaceFile(workspacePath: string, filePath: string): Promise<{ content: string }> {
  const resolvedRoot = path.resolve(workspacePath);
  const resolvedPath = path.resolve(resolvedRoot, filePath);
  const relativePath = path.relative(resolvedRoot, resolvedPath);
  if (escapesRoot(relativePath) || path.isAbsolute(relativePath)) {
    throwWorkspaceArtifactError("Forbidden");
  }
  const realRoot = await fs.realpath(resolvedRoot);
  const realPath = await fs.realpath(resolvedPath);
  const realRelativePath = path.relative(realRoot, realPath);
  if (escapesRoot(realRelativePath) || path.isAbsolute(realRelativePath)) {
    throwWorkspaceArtifactError("Forbidden");
  }
  const content = await fs.readFile(realPath, "utf8");
  return { content };
}


export {


  extractZipToRawInput,
  isZipBuffer,
  listArtifactFiles,
  listArtifactInventory,
  listDirectArtifactFiles,
  listWorkspaceArtifacts,
  readWorkspaceSnapshot,
  parseOverwriteFiles,
  prepareWorkspaceForOpen,
  readWorkspaceArtifactFile,
  readWorkspaceFile,
  readWorkspaceArtifactPreview,
  writeWorkspaceArtifactFile,
  resolveRepositoriesBaseDir,
  resolveArtifactPath,
  sanitizeRelativeFilePath,
  sanitizeZipFileName,
  storeRawInputZip,
};
