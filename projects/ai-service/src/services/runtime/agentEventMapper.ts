import { isRecord, type AgentEvent, type OpaqueMetadata } from '../../types.js';

export interface RuntimePart extends OpaqueMetadata {
  id?: string;
  type?: string;
  text?: unknown;
  messageID?: string;
  time?: OpaqueMetadata;
  state?: OpaqueMetadata;
  files?: unknown[];
  filename?: string;
  source?: OpaqueMetadata;
  description?: string;
  name?: string;
  prompt?: unknown;
  tool?: unknown;
  callID?: unknown;
  sessionID?: string;
}

export interface RuntimeMessageInfo extends OpaqueMetadata {
  error?: unknown;
  id?: string;
  parentID?: string;
  role?: string;
  sessionID?: string;
}

export interface RuntimeProperties extends OpaqueMetadata {
  part?: RuntimePart;
  delta?: unknown;
  textID?: string;
  partID?: string;
  assistantMessageID?: string;
  messageID?: string;
  reasoningID?: string;
  field?: string;
  diff?: Array<{ file?: unknown }>;
  permissionID?: string;
  response?: unknown;
  id?: string;
  callID?: unknown;
  title?: unknown;
  type?: unknown;
  metadata?: unknown;
  error?: unknown;
  info?: RuntimeMessageInfo;
  sessionID?: string;
  status?: { type?: string };
}

export interface RuntimeEvent extends OpaqueMetadata {
  type?: string;
  properties?: RuntimeProperties;
}

interface MapperContext {
  previousText?: string;
  role?: string;
  turnId?: string | null;
}

interface MapperResult {
  events: AgentEvent[];
  nextText: string;
  messageId?: string;
  textId?: string;
  reasoningId?: string;
}

function mapRuntimePartEvent(event: RuntimeEvent, context: MapperContext = {}): MapperResult {
  const part = event?.properties?.part;
  const properties = event.properties || {};

  if (!part || !context.turnId || context.role === 'user') {
    return { events: [], nextText: context.previousText || '' };
  }

  if (part.type === 'text') {
    const nextText = String(part.text || '');
    const delta = resolveTextDelta(context.previousText, nextText, properties.delta);

    return {
      events: delta ? [{
        type: 'message.delta',
        turnId: context.turnId,
        itemId: part.id,
        role: 'assistant',
        text: delta,
      }] : [],
      nextText,
    };
  }

  if (part.type === 'reasoning') {
    const nextText = String(part.text || '');
    const delta = resolveTextDelta(context.previousText, nextText, properties.delta);

    return {
      events: delta ? [{
        type: part.time?.end ? 'reasoning.completed' : 'reasoning.delta',
        turnId: context.turnId,
        itemId: part.id,
        text: delta,
      }] : [],
      nextText,
    };
  }

  if (part.type === 'tool') {
    const status = normalizeToolStatus(part.state?.status);
    const text = part.state?.status === 'completed'
      ? part.state.output
      : part.state?.status === 'error'
        ? part.state.error
        : undefined;

    return {
      events: [{
        type: status === 'completed' || status === 'failed' ? 'item.completed' : 'item.updated',
        turnId: context.turnId,
        itemId: part.id,
        rawItemType: 'tool',
        title: String(part.state?.title || part.tool || ''),
        text: text === undefined ? undefined : String(text),
        status,
        tool: part.tool,
        callId: part.callID,
      }],
      nextText: context.previousText || '',
    };
  }

  if (part.type === 'patch') {
    return {
      events: [{
        type: 'diff.updated',
        turnId: context.turnId,
        itemId: part.id,
        title: '文件变更',
        status: 'completed',
        rawItem: {
          changes: (part.files || []).map((file: unknown) => ({ path: file })),
        },
      }],
      nextText: context.previousText || '',
    };
  }

  if (part.type === 'file') {
    return {
      events: [{
        type: 'file.change',
        turnId: context.turnId,
        itemId: part.id,
        title: part.filename || '文件',
        path: String(part.source?.path || part.filename || ''),
        status: 'completed',
      }],
      nextText: context.previousText || '',
    };
  }

  if (part.type === 'subtask' || part.type === 'agent') {
    return {
      events: [{
        type: 'item.updated',
        turnId: context.turnId,
        itemId: part.id,
        rawItemType: part.type,
        title: part.description || part.name || '子任务',
        text: part.prompt === undefined ? undefined : String(part.prompt),
        status: 'running',
      }],
      nextText: context.previousText || '',
    };
  }

  return { events: [], nextText: context.previousText || '' };
}

function mapRuntimeTextDeltaEvent(event: RuntimeEvent, context: MapperContext = {}): MapperResult {
  const properties = event?.properties || {};
  const textId = properties.textID || properties.partID;
  const messageId = properties.assistantMessageID || properties.messageID;
  const delta = String(properties.delta || '');

  if (properties.field && properties.field !== 'text') {
    return { events: [], nextText: context.previousText || '' };
  }

  if (!textId || !messageId || !delta || !context.turnId) {
    return { events: [], nextText: context.previousText || '' };
  }

  return {
    events: [{
      type: 'message.delta',
      turnId: context.turnId,
      itemId: textId,
      role: 'assistant',
      text: delta,
    }],
    messageId,
    nextText: `${context.previousText || ''}${delta}`,
    textId,
  };
}

function mapRuntimeReasoningDeltaEvent(event: RuntimeEvent, context: MapperContext = {}): MapperResult {
  const properties = event?.properties || {};
  const reasoningId = properties.reasoningID || properties.partID;
  const messageId = properties.assistantMessageID || properties.messageID;
  const delta = String(properties.delta || '');

  if (!reasoningId || !messageId || !delta || !context.turnId) {
    return { events: [], nextText: context.previousText || '' };
  }

  return {
    events: [{
      type: 'reasoning.delta',
      turnId: context.turnId,
      itemId: reasoningId,
      text: delta,
    }],
    messageId,
    nextText: `${context.previousText || ''}${delta}`,
    reasoningId,
  };
}

function mapRuntimeSessionDiff(event: RuntimeEvent, turnId?: string | null): AgentEvent[] {
  if (event?.type !== 'session.diff' || !turnId) {
    return [];
  }

  return [{
    type: 'diff.updated',
    turnId,
    itemId: `diff_${Date.now().toString(36)}`,
    title: '文件变更',
    status: 'completed',
    rawItem: {
      changes: (event.properties?.diff || []).map((item) => ({ path: item.file })),
    },
  }];
}

function mapRuntimePermission(event: RuntimeEvent, turnId?: string | null): AgentEvent[] {
  if (!turnId) {
    return [];
  }

  if (event?.type === 'permission.replied') {
    return [{
      type: 'approval.resolved',
      turnId,
      itemId: event.properties?.permissionID,
      requestId: event.properties?.permissionID,
      decision: event.properties?.response,
      status: 'completed',
    }];
  }

  if (event?.type !== 'permission.updated') {
    return [];
  }

  const permission = event.properties || {};
  return [{
    type: 'approval.requested',
    turnId,
    itemId: permission.id,
    callId: permission.callID,
    requestId: permission.id,
    title: String(permission.title || permission.type || '需要确认'),
    status: 'pending',
    metadata: permission.metadata,
  }];
}

function extractRuntimeError(error: unknown): string {
  const source = isRecord(error) ? error : {};
  const data = isRecord(source.data) ? source.data : {};
  const message = data.message
    || source.message
    || data.responseBody
    || 'Agent 运行异常。';
  return String(message);
}

function resolveTextDelta(previousText: unknown, nextText: unknown, explicitDelta: unknown): string {
  const previous = String(previousText || '');
  const next = String(nextText || '');

  if (typeof explicitDelta === 'string' && explicitDelta) {
    return explicitDelta;
  }

  return next.startsWith(previous) ? next.slice(previous.length) : next;
}

function normalizeToolStatus(status: unknown): 'completed' | 'failed' | 'running' {
  if (status === 'completed') {
    return 'completed';
  }

  if (status === 'error') {
    return 'failed';
  }

  return 'running';
}

export {
  extractRuntimeError,
  mapRuntimePartEvent,
  mapRuntimePermission,
  mapRuntimeReasoningDeltaEvent,
  mapRuntimeSessionDiff,
  mapRuntimeTextDeltaEvent,
  normalizeToolStatus,
  resolveTextDelta,
};
