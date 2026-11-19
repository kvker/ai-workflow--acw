import { isRecord, type AgentEvent, type EventPage } from '../../types.js';

interface PageOptions {
  after?: unknown;
  before?: unknown;
  limit?: unknown;
}

interface HistoryPageEntry {
  cursor: string;
  endIndex: number;
  eventIds: Set<string>;
  index: number;
  role?: string;
  turnId: string;
}

interface HistoryRange {
  start: number;
  end: number;
}

function paginateHistoryEvents(events: AgentEvent[], options: PageOptions = {}): EventPage {
  const normalizedEvents = Array.isArray(events) ? events : [];
  const after = String(options.after || '').trim();
  if (after) return paginateEventsAfter(normalizedEvents, after, options.limit);

  const pageEntries = getHistoryPageEntries(normalizedEvents);
  const limit = normalizePageLimit(options.limit);
  const before = String(options.before || '').trim();
  const beforeIndex = before
    ? findPageEntryBeforeIndex(pageEntries, normalizedEvents, before)
    : pageEntries.length;
  const endIndex = before && beforeIndex < 0 ? 0 : beforeIndex;
  const startIndex = Math.max(0, endIndex - limit);
  const pageEntryItems = pageEntries.slice(startIndex, endIndex);

  return {
    events: collectHistoryPageEvents(normalizedEvents, pageEntryItems),
    pagination: {
      limit,
      before: pageEntryItems.length ? pageEntryItems[0].cursor : '',
      hasMore: startIndex > 0,
    },
  };
}

function paginateEventsAfter(events: AgentEvent[], after: string, limitValue: unknown): EventPage {
  const limit = normalizePageLimit(limitValue);
  const cursorIndex = findEventCursorIndex(events, after);
  const startIndex = cursorIndex < 0 ? 0 : cursorIndex + 1;
  const pageEvents = events.slice(startIndex, startIndex + limit);
  const lastIndex = startIndex + pageEvents.length - 1;
  const nextAfter = pageEvents.length ? getEventCursor(pageEvents[pageEvents.length - 1], lastIndex) : after;

  return {
    events: pageEvents,
    pagination: {
      after,
      nextAfter: nextAfter || after,
      hasMore: startIndex + pageEvents.length < events.length,
      limit,
    },
  };
}

function findEventCursorIndex(events: AgentEvent[], cursor: string): number {
  const composed = parseAfterCursor(cursor);
  if (composed && composed.index < events.length && getRawEventCursor(events[composed.index]) === composed.base) {
    return composed.index;
  }
  const idIndex = findLastEventIndex(events, (event) => String(event?.id || '').trim() === cursor);
  if (idIndex >= 0) return idIndex;
  return findLastEventIndex(events, (event) => String(event?.createdAt || '').trim() === cursor);
}

function findLastEventIndex(events: AgentEvent[], predicate: (event: AgentEvent) => boolean): number {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (predicate(events[index])) return index;
  }
  return -1;
}

function getEventCursor(event: AgentEvent, index?: number): string {
  const raw = getRawEventCursor(event);
  if (index === undefined) return raw;
  return `after:${index}:${encodeURIComponent(raw)}`;
}

function getRawEventCursor(event: AgentEvent): string {
  return String(event?.id || event?.createdAt || '').trim();
}

function parseAfterCursor(cursor: string): { base: string; index: number } | null {
  const match = /^after:(\d+):(.*)$/.exec(cursor);
  if (!match) return null;
  try {
    return { index: Number(match[1]), base: decodeURIComponent(match[2]) };
  } catch {
    return null;
  }
}

function filterHistoryEvents(events: AgentEvent[]): AgentEvent[] {
  return (Array.isArray(events) ? events : []).filter(isPageCountEvent);
}

function getHistoryPageEntries(events: AgentEvent[]): HistoryPageEntry[] {
  const entries: HistoryPageEntry[] = [];
  const assistantEntriesByTurnId = new Map<string, HistoryPageEntry>();

  (Array.isArray(events) ? events : []).forEach((event, index) => {
    if (!isPageCountEvent(event)) {
      return;
    }

    if (event.role === 'assistant' && event.turnId) {
      const existingEntry = assistantEntriesByTurnId.get(event.turnId);

      if (existingEntry) {
        existingEntry.eventIds.add(getEventCursor(event));
        existingEntry.endIndex = index;
        return;
      }

      const entry = createHistoryPageEntry(event, index);
      assistantEntriesByTurnId.set(event.turnId, entry);
      entries.push(entry);
      return;
    }

    entries.push(createHistoryPageEntry(event, index));
  });

  return entries;
}

function createHistoryPageEntry(event: AgentEvent, index: number): HistoryPageEntry {
  const cursor = getEventCursor(event);

  return {
    cursor,
    endIndex: index,
    eventIds: new Set(cursor ? [cursor] : []),
    index,
    role: event.role,
    turnId: event.turnId || '',
  };
}

function findPageEntryBeforeIndex(pageEntries: HistoryPageEntry[], events: AgentEvent[], before: string): number {
  const pageEntryIndex = pageEntries.findIndex((entry) => entry.cursor === before || entry.eventIds.has(before));

  if (pageEntryIndex >= 0) {
    return pageEntryIndex;
  }

  const eventIndex = events.findIndex((event) => getEventCursor(event) === before);

  if (eventIndex < 0) {
    return -1;
  }

  return pageEntries.filter((entry) => entry.index < eventIndex).length;
}

function collectHistoryPageEvents(events: AgentEvent[], pageEntries: HistoryPageEntry[]): AgentEvent[] {
  if (!pageEntries.length) {
    return [];
  }

  const pageCountEventIds = new Set(pageEntries.flatMap((entry) => Array.from(entry.eventIds)).filter(Boolean));
  const selectedAssistantRanges = getSelectedAssistantRanges(events, pageEntries);
  const selectedAssistantTurnIds = new Set(pageEntries
    .filter((entry) => entry.role === 'assistant')
    .map((entry) => entry.turnId)
    .filter(Boolean));
  const selectedTurnIds = new Set(pageEntries
    .map((entry) => entry.turnId)
    .filter(Boolean));

  return events
    .filter((event, index) => shouldIncludeHistoryPageEvent(event, index, pageCountEventIds, selectedTurnIds, selectedAssistantTurnIds, selectedAssistantRanges));
}

function getSelectedAssistantRanges(events: AgentEvent[], pageEntries: HistoryPageEntry[]): HistoryRange[] {
  const ranges: HistoryRange[] = [];
  const assistantEndIndexes = new Set(pageEntries
    .filter((entry) => entry.role === 'assistant')
    .map((entry) => entry.endIndex));
  let previousCountIndex = -1;

  events.forEach((event, index) => {
    if (!isPageCountEvent(event)) {
      return;
    }

    if (assistantEndIndexes.has(index)) {
      ranges.push({
        start: previousCountIndex + 1,
        end: index,
      });
    }

    previousCountIndex = index;
  });

  return ranges;
}

function shouldIncludeHistoryPageEvent(
  event: AgentEvent,
  index: number,
  pageCountEventIds: Set<string>,
  selectedTurnIds: Set<string>,
  selectedAssistantTurnIds: Set<string>,
  selectedAssistantRanges: HistoryRange[],
): boolean {
  if (!isRecord(event)) {
    return false;
  }

  if (pageCountEventIds.has(getEventCursor(event))) {
    return true;
  }

  if (typeof event.turnId === 'string' && selectedTurnIds.has(event.turnId) && isTurnHistoryEvent(event)) {
    return true;
  }

  return isAssistantHistoryEvent(event) && (
    (typeof event.turnId === 'string' && selectedAssistantTurnIds.has(event.turnId))
    || selectedAssistantRanges.some((range) => index >= range.start && index <= range.end)
  );
}

function isTurnHistoryEvent(event: AgentEvent): boolean {
  if (!isRecord(event)) {
    return false;
  }

  if (isAssistantHistoryEvent(event)) {
    return true;
  }

  if (event.type === 'turn.started' || event.type === 'turn.completed' || event.type === 'turn.interrupted' || event.type === 'error') {
    return Boolean(String(event.turnId || '').trim());
  }

  if (event.type === 'message.delta' || event.type === 'reasoning.delta') {
    return Boolean(String(event.text || '').trim());
  }

  return false;
}

function isPageCountEvent(event: AgentEvent): boolean {
  if (!isRecord(event)) {
    return false;
  }

  if (event.type === 'session.forked') {
    return true;
  }

  return event.type === 'message.completed'
    && (event.role === 'user' || event.role === 'assistant')
    && event.isModelVisibleTurn !== false
    && Boolean(String(event.text || '').trim());
}

function isAssistantHistoryEvent(event: AgentEvent): boolean {
  if (!isRecord(event)) {
    return false;
  }

  if (event.type === 'reasoning.completed') {
    return Boolean(String(event.text || '').trim());
  }

  if (event.type === 'turn.started' || event.type === 'turn.completed') {
    return Boolean(String(event.turnId || '').trim());
  }

  if (event.type === 'item.updated' || event.type === 'item.completed') {
    return Boolean(String(event.text || event.title || event.status || '').trim())
      || Boolean(event.item && typeof event.item === 'object' && Object.keys(event.item).length > 0);
  }

  if (event.type === 'file.change') {
    return Boolean(String(event.path || event.title || event.status || '').trim());
  }

  if (event.type === 'diff.updated') {
    return Boolean(String(event.text || event.title || event.status || '').trim())
      || Boolean(event.rawItem && typeof event.rawItem === 'object' && Object.keys(event.rawItem).length > 0);
  }

  if (event.type === 'approval.requested' || event.type === 'approval.resolved') {
    return Boolean(String(event.text || event.title || event.status || '').trim());
  }

  return false;
}

function normalizePageLimit(value: unknown): number {
  const limit = Number.parseInt(String(value ?? ''), 10);

  if (!Number.isFinite(limit) || limit <= 0) {
    return 20;
  }

  return Math.min(limit, 500);
}

export {
  filterHistoryEvents,
  getEventCursor,
  paginateHistoryEvents,
};
