const { execFile } = require('node:child_process');
const { constants: fsConstants } = require('node:fs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { assertWritablePathInsideRoot } = require('./localPathService');
import { isNodeError } from '../types.js';

const execFileAsync = promisify(execFile);
const RAW_INPUT_OVERWRITE_FILES: string[] = [];

function sanitizeZipFileName(fileName: unknown): string {
  const rawName = Array.isArray(fileName) ? fileName[0] : fileName;
  if (!rawName) {
    return '';
  }
  const baseName = path.basename(String(rawName).trim());
  return baseName.toLowerCase().endsWith('.zip') ? baseName : '';
}

function parseOverwriteFiles(overwriteFiles: unknown = RAW_INPUT_OVERWRITE_FILES): string[] {
  const rawFiles = Array.isArray(overwriteFiles) ? overwriteFiles : String(overwriteFiles || '').split(',');
  return rawFiles.map((fileName) => sanitizeRelativeFilePath(fileName)).filter(Boolean);
}

function sanitizeRelativeFilePath(fileName: unknown): string {
  const normalizedPath = String(fileName || '').trim().replace(/\\/g, '/');
  if (!normalizedPath || normalizedPath.startsWith('/') || normalizedPath.split('/').includes('..')) {
    return '';
  }
  return normalizedPath;
}

function isZipBuffer(file: Buffer): boolean {
  return (
    file.length >= 4 &&
    file[0] === 0x50 &&
    file[1] === 0x4b &&
    [0x03, 0x05, 0x07].includes(file[2]) &&
    [0x04, 0x06, 0x08].includes(file[3])
  );
}

async function extractZipToRawInput({ rawInputDir, tmpZipPath, overwriteFiles }: {
  rawInputDir: string;
  tmpZipPath: string;
  overwriteFiles: string[];
}) {
  const tempExtractDir = await fs.mkdtemp(path.join(os.tmpdir(), 'raw-input-zip-'));
  try {
    await execFileAsync('unzip', ['-qq', tmpZipPath, '-d', tempExtractDir], {
      timeout: 30_000,
      maxBuffer: 1024 * 1024 * 10,
    });
    const extractedFiles = await listFiles(tempExtractDir);
    const uploaded: string[] = [];
    const skipped: string[] = [];
    const overwritten: string[] = [];
    for (const extractedPath of extractedFiles) {
      const relativePath = path.relative(tempExtractDir, extractedPath);
      const targetPath = resolveRawInputPath(rawInputDir, relativePath);
      await assertWritablePathInsideRoot(rawInputDir, targetPath, 'rawInputFile');
      const shouldOverwrite = overwriteFiles.includes(relativePath) || overwriteFiles.includes(path.basename(relativePath));
      const exists = await pathExists(targetPath);
      if (exists && !shouldOverwrite) {
        skipped.push(relativePath);
        continue;
      }
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      try {
        await fs.copyFile(extractedPath, targetPath, shouldOverwrite ? 0 : fsConstants.COPYFILE_EXCL);
      } catch (error) {
        if (!shouldOverwrite && isNodeError(error) && error.code === 'EEXIST') {
          skipped.push(relativePath);
          continue;
        }
        throw error;
      }
      if (exists) {
        overwritten.push(relativePath);
      } else {
        uploaded.push(relativePath);
      }
    }
    return { uploaded, skipped, overwritten };
  } finally {
    await fs.rm(tempExtractDir, { recursive: true, force: true });
  }
}

async function listFiles(rootDir: string): Promise<string[]> {
  const entries = await fs.readdir(rootDir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const entryPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listFiles(entryPath));
    } else if (entry.isFile()) {
      files.push(entryPath);
    }
  }
  return files;
}

function resolveRawInputPath(rawInputDir: string, relativePath: string): string {
  const targetPath = path.resolve(rawInputDir, relativePath);
  const rootPath = path.resolve(rawInputDir);
  if (targetPath !== rootPath && targetPath.startsWith(`${rootPath}${path.sep}`)) {
    return targetPath;
  }
  const error = new Error('zip 文件包含不安全路径。');
  error.statusCode = 400;
  throw error;
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

export {
  extractZipToRawInput,
  isZipBuffer,
  parseOverwriteFiles,
  sanitizeRelativeFilePath,
  sanitizeZipFileName,
};
