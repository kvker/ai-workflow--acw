import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getAgentDataRoot, getAgentStorageRoots } from '../../config/agentDataConfig.js';
import { isNodeError, isRecord, type AgentEvent, type AgentSession, type OpaqueMetadata } from '../../types.js';
import { projectAgentEvent } from './agentEventContract.js';
import {
  PERSISTED_COMPATIBILITY_FIELD,
  PERSISTED_COMPATIBILITY_METADATA_FIELD,
  PERSISTED_COMPATIBILITY_METADATA_KEYS_FIELD,
  projectAgentSession,
} from './agentSessionSchema.js';
import { normalizePersistedSession } from './legacySessionCompatibility.js';

const defaultDataRoot = getAgentDataRoot();
const sessionsRoot = getAgentStorageRoots().sessionsRoot;
const trashRoot = path.join(defaultDataRoot, 'agent', 'trash');
const sessionWriteQueues = new Map<string, Promise<unknown>>();

interface StorageOptions {
  dataRoot?: string;
}

async function readPersistedSessions(options: StorageOptions = {}): Promise<AgentSession[]> {
  const dataRoot = options.dataRoot || defaultDataRoot;
  return readFileStorageSessions(path.join(dataRoot, 'agent', 'sessions'));
}

async function readFileStorageSessions(root = sessionsRoot): Promise<AgentSession[]> {
  const sessionDirs = await listSessionDirectories(root);
  const sessions: AgentSession[] = [];

  for (const sessionDir of sessionDirs) {
    const sessionPath = path.join(root, sessionDir);
    try {
      const meta = projectAgentSession(normalizePersistedSession(await readSessionMeta(sessionPath)));
      if (!meta?.id) {
        console.warn(`跳过缺少 id 的 Agent 会话：${sessionPath}`);
        continue;
      }
      sessions.push({ ...meta, activeTurnId: undefined, status: 'idle', events: [] });
    } catch (error) {
      console.warn(`跳过损坏的 Agent 会话：${sessionPath}`, error);
    }
  }
  return sessions;
}

async function writeSessionMeta(session: AgentSession): Promise<unknown> {
  const meta = sanitizeSessionMeta(session);
  const sessionId = String(meta.id || '');
  return enqueueSessionWrite(sessionId, () => writeJsonAtomic(path.join(sessionsRoot, sessionId, 'meta.json'), meta));
}

async function appendSessionEvents(sessionId: string, events: AgentEvent[]): Promise<unknown> {
  const normalizedEvents = events.map(projectAgentEvent)
    .filter((event): event is AgentEvent => event !== null);
  if (!normalizedEvents.length) {
    return;
  }
  const payload = `${normalizedEvents.map((event) => JSON.stringify(event)).join('\n')}\n`;
  return enqueueSessionWrite(sessionId, async () => {
    const eventsPath = path.join(sessionsRoot, sessionId, 'events.ndjson');
    await fs.mkdir(path.dirname(eventsPath), { recursive: true });
    await fs.appendFile(eventsPath, payload, 'utf8');
  });
}

async function readSessionEvents(sessionId: string): Promise<AgentEvent[]> {
  const eventsPath = path.join(sessionsRoot, sessionId, 'events.ndjson');
  let content: string;
  try {
    content = await fs.readFile(eventsPath, 'utf8');
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }

  const events: AgentEvent[] = [];
  content.split(/\r?\n/).forEach((line: string, index: number) => {
    const trimmedLine = line.trim();
    if (!trimmedLine) {
      return;
    }
    try {
      const event = projectAgentEvent(JSON.parse(trimmedLine));
      if (event) events.push(event);
    } catch (error) {
      console.warn(`跳过损坏的 Agent 事件：session=${sessionId} line=${index + 1}`, error);
    }
  });
  return events;
}

async function deleteSessionDirectory(sessionId: string): Promise<void> {
  const safeId = String(sessionId || '');
  if (!safeId || safeId.includes('/') || safeId.includes('\\') || safeId === '.' || safeId === '..') {
    throw new TypeError('无效的 Agent 会话 ID。');
  }
  await enqueueSessionWrite(safeId, async () => {
    const sessionPath = path.join(sessionsRoot, safeId);
    try {
      await fs.access(sessionPath);
    } catch (error) {
      if (isNodeError(error) && error.code === 'ENOENT') return;
      throw error;
    }
    await fs.mkdir(trashRoot, { recursive: true });
    const trashPath = path.join(trashRoot, `${safeId}.${Date.now()}.${crypto.randomUUID()}`);
    await fs.rename(sessionPath, trashPath);
    await fs.rm(trashPath, { force: true, recursive: true });
  });
}

async function cleanupSessionStorageLeftovers(): Promise<void> {
  await fs.rm(trashRoot, { force: true, recursive: true });
  for (const sessionDir of await listSessionDirectories(sessionsRoot)) {
    const dirPath = path.join(sessionsRoot, sessionDir);
    let entries: string[];
    try {
      entries = await fs.readdir(dirPath);
    } catch (error) {
      if (isNodeError(error) && error.code === 'ENOENT') continue;
      throw error;
    }
    await Promise.all(entries
      .filter((entry) => entry.endsWith('.tmp'))
      .map((entry) => fs.rm(path.join(dirPath, entry), { force: true })));
  }
}

async function listSessionDirectories(root: string): Promise<string[]> {
  try {
    return (await fs.readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((left, right) => left.localeCompare(right));
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function readSessionMeta(sessionPath: string): Promise<unknown> {
  return JSON.parse(await fs.readFile(path.join(sessionPath, 'meta.json'), 'utf8')) as unknown;
}

async function enqueueSessionWrite<T>(sessionId: string, task: () => T | Promise<T>): Promise<T> {
  const previousQueue = sessionWriteQueues.get(sessionId) || Promise.resolve();
  const nextQueue = previousQueue.catch(() => undefined).then(task).finally(() => {
    if (sessionWriteQueues.get(sessionId) === nextQueue) {
      sessionWriteQueues.delete(sessionId);
    }
  });
  sessionWriteQueues.set(sessionId, nextQueue);
  return nextQueue;
}

function sanitizeSessionMeta(session: AgentSession): OpaqueMetadata {
  const projected = projectAgentSession({ ...session, id: String(session.id || '') }, { includeEvents: false });
  if (!projected) throw new TypeError('Agent 会话无法序列化。');
  const {
    [PERSISTED_COMPATIBILITY_FIELD]: persistedCompatibility = {},
    ...currentMeta
  } = projected;
  const persistedCompatibilityRecord = isRecord(persistedCompatibility) ? persistedCompatibility : {};
  const {
    [PERSISTED_COMPATIBILITY_METADATA_FIELD]: persistedMetadataCompatibility = {},
    ...persistedTopLevelCompatibility
  } = persistedCompatibilityRecord;
  const persistedMetadataRecord = isRecord(persistedMetadataCompatibility)
    ? persistedMetadataCompatibility
    : {};
  return removeUndefinedDeep({
    ...persistedTopLevelCompatibility,
    ...currentMeta,
    ...(Object.keys(persistedMetadataRecord).length
      ? { [PERSISTED_COMPATIBILITY_METADATA_KEYS_FIELD]: Object.keys(persistedMetadataRecord) }
      : {}),
    metadata: {
      ...persistedMetadataRecord,
      ...currentMeta.metadata,
    },
  }) as OpaqueMetadata;
}

async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  await writeTextAtomic(filePath, `${JSON.stringify(removeUndefinedDeep(value), null, 2)}\n`);
}

async function writeTextAtomic(filePath: string, value: string): Promise<void> {
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomUUID()}.tmp`;
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(tempPath, value, 'utf8');
  await fs.rename(tempPath, filePath);
}

function removeUndefinedDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(removeUndefinedDeep);
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  return Object.fromEntries(Object.entries(value)
    .filter(([, entryValue]) => entryValue !== undefined)
    .map(([key, entryValue]) => [key, removeUndefinedDeep(entryValue)]));
}

export {
  appendSessionEvents,
  cleanupSessionStorageLeftovers,
  deleteSessionDirectory,
  readPersistedSessions,
  readSessionEvents,
  sanitizeSessionMeta,
  writeSessionMeta,
};
