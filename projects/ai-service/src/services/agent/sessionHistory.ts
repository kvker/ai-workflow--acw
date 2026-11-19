const { isAgentEventType, projectAgentEvent } = require('./agentEventContract');
import { isRecord, type AgentEvent, type AgentSession, type OpaqueMetadata } from '../../types.js';

function normalizeSearchKeyword(value: unknown): string {
  return normalizeSearchText(value).slice(0, 120);
}

function sessionMatchesKeyword(session: AgentSession, events: AgentEvent[], normalizedKeyword: string): boolean {
  if (getSessionSearchText(session).includes(normalizedKeyword)) {
    return true;
  }

  return events
    .filter(isClientVisibleEvent)
    .some((event) => getEventSearchText(event).includes(normalizedKeyword));
}

function isClientVisibleEvent(event: unknown): event is AgentEvent {
  if (!isRecord(event)) {
    return false;
  }

  if (!isAgentEventType(event.type)) {
    return false;
  }

  if (event.type === 'message.completed' && event.isModelVisibleTurn === false) {
    return false;
  }

  if (event.type !== 'item.updated' && event.type !== 'item.completed') {
    return true;
  }

  return Boolean(String(event.text || event.title || event.status || '').trim())
    || Boolean(isRecord(event.item) && Object.keys(event.item).length > 0);
}

function findTargetUserMessageIndex(events: AgentEvent[], targetTurnId: string): number {
  return events.findIndex((event) => (
    event.type === 'message.completed'
    && event.role === 'user'
    && event.isModelVisibleTurn !== false
    && (
      event.turnId === targetTurnId
      || event.itemId === targetTurnId
      || event.id === targetTurnId
    )
  ));
}

function countUserTurnsFrom(events: AgentEvent[], startIndex: number): number {
  return events.slice(startIndex).filter((event) => (
    event.type === 'message.completed'
    && event.role === 'user'
    && event.isModelVisibleTurn !== false
  )).length;
}

function findForkHistoryEndIndex(events: AgentEvent[], targetIndex: number, targetTurnId: string): number {
  const targetUserEvent = events[targetIndex];
  const targetTurnIdText = String(targetUserEvent?.turnId || targetTurnId || '').trim();

  if (!targetTurnIdText) {
    return targetIndex + 1;
  }

  let endIndex = targetIndex;

  for (let index = targetIndex + 1; index < events.length; index += 1) {
    const event = events[index];

    if (
      event.type === 'message.completed'
      && event.role === 'user'
      && event.isModelVisibleTurn !== false
      && event.turnId !== targetTurnIdText
    ) {
      break;
    }

    endIndex = index;

    if (event.type === 'turn.completed' && event.turnId === targetTurnIdText) {
      break;
    }
  }

  return endIndex + 1;
}

function isForkHistoryEvent(event: unknown): event is AgentEvent {
  return isClientVisibleEvent(event)
    && !['session.started', 'session.forked'].includes(event.type);
}

function cloneEventForFork(event: AgentEvent): OpaqueMetadata {
  const { id, sessionId, ...clone } = projectAgentEvent(event) || {};

  return clone;
}

function getSessionSearchText(session: AgentSession): string {
  return normalizeSearchText([
    session.id,
    session.alias,
  ]);
}

function getEventSearchText(event: AgentEvent): string {
  return normalizeSearchText([
    event.text,
    event.message,
    event.title,
    event.status,
  ]);
}

function normalizeSearchText(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map(normalizeSearchText).filter(Boolean).join(' ');
  }

  return String(value ?? '').trim().toLowerCase();
}

export {
  cloneEventForFork,
  countUserTurnsFrom,
  findForkHistoryEndIndex,
  findTargetUserMessageIndex,
  isClientVisibleEvent,
  isForkHistoryEvent,
  normalizeSearchKeyword,
  sessionMatchesKeyword,
};
