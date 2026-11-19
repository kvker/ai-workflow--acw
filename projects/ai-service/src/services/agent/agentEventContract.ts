import { isRecord, type AgentEvent } from '../../types.js';

const AGENT_EVENT_TYPES = Object.freeze([
  'session.started',
  'session.forked',
  'turn.started',
  'turn.completed',
  'turn.interrupted',
  'message.delta',
  'message.completed',
  'reasoning.delta',
  'reasoning.completed',
  'item.updated',
  'item.completed',
  'diff.updated',
  'file.change',
  'approval.requested',
  'approval.resolved',
  'error',
] as const);

type AgentEventType = (typeof AGENT_EVENT_TYPES)[number];

const AGENT_EVENT_TYPE_SET = new Set<string>(AGENT_EVENT_TYPES);
const COMMON_EVENT_FIELDS = ['id', 'createdAt', 'type', 'sessionId', 'turnId', 'itemId'];
const EVENT_FIELDS: Record<AgentEventType, readonly string[]> = {
  'session.started': [],
  'session.forked': ['role', 'forkType', 'sourceSessionId', 'sourceTurnId'],
  'turn.started': [],
  'turn.completed': [],
  'turn.interrupted': [],
  'message.delta': ['role', 'text'],
  'message.completed': ['role', 'text', 'slashCommand', 'textElements', 'isModelVisibleTurn'],
  'reasoning.delta': ['text'],
  'reasoning.completed': ['text'],
  'item.updated': ['rawItemType', 'title', 'text', 'status', 'tool', 'callId'],
  'item.completed': ['rawItemType', 'title', 'text', 'status', 'tool', 'callId'],
  'diff.updated': ['title', 'text', 'status', 'rawItem'],
  'file.change': ['title', 'text', 'path', 'status'],
  'approval.requested': ['requestId', 'title', 'decision', 'status', 'metadata'],
  'approval.resolved': ['requestId', 'title', 'decision', 'status', 'metadata'],
  error: ['title', 'text', 'message'],
};

function isAgentEventType(value: unknown): value is AgentEventType {
  return typeof value === 'string' && AGENT_EVENT_TYPE_SET.has(value);
}

function projectAgentEvent(event: unknown): AgentEvent | null {
  if (!isRecord(event) || !isAgentEventType(event.type)) {
    return null;
  }

  return Object.fromEntries([...COMMON_EVENT_FIELDS, ...EVENT_FIELDS[event.type]]
    .filter((key) => event[key] !== undefined)
    .map((key) => [key, event[key]])) as AgentEvent;
}

export { AGENT_EVENT_TYPES, isAgentEventType, projectAgentEvent };
