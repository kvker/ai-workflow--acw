import {
  extractRuntimeError,
  mapRuntimePartEvent,
  mapRuntimePermission,
  mapRuntimeReasoningDeltaEvent,
  mapRuntimeSessionDiff,
  mapRuntimeTextDeltaEvent,
  type RuntimeEvent,
  type RuntimeMessageInfo,
} from './agentEventMapper.js';
import type { AgentEvent, AgentSession } from '../../types.js';
import type {
  AgentRuntime,
  RuntimeMessage,
  RuntimeSessionStatus,
  RuntimeStorage,
  TurnLifecycleDependencies,
} from './runtimeTypes.js';

function createAgentTurnLifecycle({ appendEvent, isCurrentRuntime, unwrapSdkResult }: TurnLifecycleDependencies) {
async function handleRuntimeEvent(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage, event: RuntimeEvent): Promise<void> {
  if (event?.type === 'session.error' && !getEventSessionId(event)) {
    void resolveUnscopedSessionError(runtime, session, storage, event.properties?.error);
    return;
  }

  if (!isRuntimeEvent(runtime, event)) {
    return;
  }

  if (event.type === 'message.updated') {
    const info = event.properties?.info;
    if (info?.role === 'user' && info.id) {
      if (info.id === runtime.currentUserMessageId || shouldBindRuntimeUserMessage(runtime, info)) {
        const previousMessageId = runtime.turnId ? runtime.messageIdByTurnId.get(runtime.turnId) : undefined;
        runtime.currentUserMessageId = info.id;
        runtime.messageRoleById.set(info.id, info.role);
        if (runtime.turnId) {
          runtime.messageIdByTurnId.set(runtime.turnId, info.id);
          if (previousMessageId && previousMessageId !== info.id) {
            appendEvent(storage, session, {
              type: 'message.completed',
              turnId: runtime.turnId,
              itemId: info.id,
              role: 'user',
              isModelVisibleTurn: false,
            });
          }
        }
      }
      return;
    }
    if (info?.role === 'assistant' && info.id && info.parentID === runtime.currentUserMessageId) {
      runtime.messageRoleById.set(info.id, info.role);
      runtime.currentAssistantMessageIds.add(info.id);
      for (const pendingEvent of runtime.pendingPartEventsByMessageId.get(info.id) || []) {
        await handleCurrentAssistantEvent(runtime, session, storage, pendingEvent);
      }
      runtime.pendingPartEventsByMessageId.delete(info.id);
      if (info.error && runtime.turnId) {
        completeTurnWithError(runtime, session, storage, info.error);
      }
    }
    return;
  }

  if (event.type === 'message.part.updated' && runtime.turnId) {
    const messageId = event.properties?.part?.messageID;
    if (shouldSkipLegacyTextPart(runtime, event)) {
      return;
    }
    if (messageId && runtime.currentAssistantMessageIds.has(messageId)) {
      await handleCurrentPart(runtime, session, storage, event);
    } else if (messageId) {
      const pendingEvents = runtime.pendingPartEventsByMessageId.get(messageId) || [];
      pendingEvents.push(event);
      runtime.pendingPartEventsByMessageId.set(messageId, pendingEvents);
    }
    return;
  }

  if ((event.type === 'session.next.text.delta' || event.type === 'message.part.delta') && runtime.turnId) {
    const messageId = event.properties?.assistantMessageID || event.properties?.messageID;
    if (messageId && runtime.currentAssistantMessageIds.has(messageId)) {
      handleCurrentTextDelta(runtime, session, storage, event);
    } else if (messageId) {
      const pendingEvents = runtime.pendingPartEventsByMessageId.get(messageId) || [];
      pendingEvents.push(event);
      runtime.pendingPartEventsByMessageId.set(messageId, pendingEvents);
    }
    return;
  }

  if (event.type === 'session.next.reasoning.delta' && runtime.turnId) {
    const messageId = event.properties?.assistantMessageID;
    if (messageId && runtime.currentAssistantMessageIds.has(messageId)) {
      handleCurrentReasoningDelta(runtime, session, storage, event);
    } else if (messageId) {
      const pendingEvents = runtime.pendingPartEventsByMessageId.get(messageId) || [];
      pendingEvents.push(event);
      runtime.pendingPartEventsByMessageId.set(messageId, pendingEvents);
    }
    return;
  }

  if (event.type === 'session.diff') {
    if (runtime.currentAssistantMessageIds.size > 0) {
      mapRuntimeSessionDiff(event, runtime.turnId).forEach((mappedEvent: AgentEvent) => appendEvent(storage, session, mappedEvent));
    }
    return;
  }

  if (event.type === 'permission.updated' || event.type === 'permission.replied') {
    mapRuntimePermission(event, runtime.turnId).forEach((mappedEvent: AgentEvent) => appendEvent(storage, session, mappedEvent));
    return;
  }

  if (event.type === 'session.status' && runtime.turnId) {
    runtime.sessionStatus = event.properties?.status?.type || '';
    if (runtime.sessionStatus === 'idle') {
      await completeSuccessfulTurn(runtime, session, storage);
    }
    return;
  }

  if (event.type === 'session.idle' && runtime.turnId) {
    if (runtime.sessionStatus !== 'busy' && runtime.sessionStatus !== 'retry') {
      await completeSuccessfulTurn(runtime, session, storage);
    }
    return;
  }

  if (event.type === 'session.error' && runtime.turnId) {
    completeTurnWithError(runtime, session, storage, event.properties?.error);
  }
}

async function handleCurrentPart(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage, event: RuntimeEvent): Promise<void> {
  const part = event.properties?.part;
  const previousText = part?.type === 'reasoning' && part.id
    ? runtime.reasoningTextByPartId.get(part.id)
    : part?.id
      ? runtime.assistantTextByPartId.get(part.id)
      : undefined;
  const mapped = mapRuntimePartEvent(event, {
    previousText,
    role: part?.messageID ? runtime.messageRoleById.get(part.messageID) : undefined,
    turnId: runtime.turnId,
  });

  if (part?.type === 'reasoning' && part.id) {
    runtime.reasoningTextByPartId.set(part.id, mapped.nextText);
  } else if (part?.type === 'text' && part.id) {
    runtime.assistantTextByPartId.set(part.id, mapped.nextText);
  }
  mapped.events.forEach((mappedEvent: AgentEvent) => appendEvent(storage, session, mappedEvent));
}

async function handleCurrentAssistantEvent(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage, event: RuntimeEvent): Promise<void> {
  if (event.type === 'session.next.text.delta' || event.type === 'message.part.delta') {
    handleCurrentTextDelta(runtime, session, storage, event);
    return;
  }

  if (event.type === 'session.next.reasoning.delta') {
    handleCurrentReasoningDelta(runtime, session, storage, event);
    return;
  }

  await handleCurrentPart(runtime, session, storage, event);
}

function handleCurrentTextDelta(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage, event: RuntimeEvent): void {
  const textId = event.properties?.textID || event.properties?.partID;
  if (textId && runtime.suppressedLegacyTextPartIds.has(textId)) {
    return;
  }

  const previousText = textId ? runtime.assistantTextByPartId.get(textId) : undefined;
  const mapped = mapRuntimeTextDeltaEvent(event, {
    previousText,
    turnId: runtime.turnId,
  });

  if (mapped.textId) {
    runtime.assistantTextByPartId.set(mapped.textId, mapped.nextText);
    markStreamedTextPart(runtime, mapped.messageId, mapped.textId);
  }
  mapped.events.forEach((mappedEvent: AgentEvent) => appendEvent(storage, session, mappedEvent));
}

function handleCurrentReasoningDelta(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage, event: RuntimeEvent): void {
  const reasoningId = event.properties?.reasoningID || event.properties?.partID;
  const previousText = reasoningId ? runtime.reasoningTextByPartId.get(reasoningId) : undefined;
  const mapped = mapRuntimeReasoningDeltaEvent(event, {
    previousText,
    turnId: runtime.turnId,
  });

  if (mapped.reasoningId) {
    runtime.reasoningTextByPartId.set(mapped.reasoningId, mapped.nextText);
  }
  mapped.events.forEach((mappedEvent: AgentEvent) => appendEvent(storage, session, mappedEvent));
}

async function completeSuccessfulTurn(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage): Promise<void> {
  if (runtime.terminal || !runtime.turnId) {
    return;
  }

  const completingTurnId = runtime.turnId;
  let text = [...runtime.assistantTextByPartId.values()].join('\n\n').trim();
  try {
    const finalAssistant = await loadFinalAssistantMessage(runtime, completingTurnId);
    if (finalAssistant && finalAssistant.parentID === runtime.currentUserMessageId) {
      runtime.currentAssistantMessageIds.add(finalAssistant.id);
      text = finalAssistant.text || text;
    }
  } catch (error) {
    if (!text) {
      completeTurnWithError(runtime, session, storage, error);
      return;
    }
  }

  if (runtime.terminal || runtime.turnId !== completingTurnId) {
    return;
  }

  if (runtime.currentAssistantMessageIds.size === 0) {
    return;
  }

  if (!text) {
    completeTurnWithError(runtime, session, storage, new Error('Agent 已结束处理，但没有返回可显示的 AI 回复。'));
    return;
  }

  runtime.terminal = true;
  appendEvent(storage, session, {
    type: 'message.completed',
    turnId: runtime.turnId,
    itemId: `assistant_${runtime.turnId}`,
    role: 'assistant',
    text,
  });
  appendEvent(storage, session, { type: 'turn.completed', turnId: runtime.turnId });
  storage.updateSession(session.id, { activeTurnId: null, status: 'idle' });
}

async function loadFinalAssistantMessage(runtime: AgentRuntime, turnId: string): Promise<{ id: string; parentID?: string; text: string } | null> {
  const messages = await unwrapSdkResult<RuntimeMessage[]>(runtime.client.session.messages({
    path: { id: runtime.sdkSessionId },
    query: { directory: runtime.cwd },
  }));
  const currentUserMessageId = runtime.messageIdByTurnId.get(turnId);
  const currentUserMessageIndex = messages.findIndex((message: RuntimeMessage) => message?.info?.id === currentUserMessageId);

  if (currentUserMessageIndex < 0) {
    return null;
  }

  let matchedAssistantId = '';

  for (let index = messages.length - 1; index > currentUserMessageIndex; index -= 1) {
    const message = messages[index];
    if (message?.info?.role !== 'assistant' || !message.info.id || message.info.parentID !== currentUserMessageId) {
      continue;
    }
    matchedAssistantId ||= message.info.id;

    const text = (message.parts || [])
      .filter((part) => part?.type === 'text')
      .map((part) => String(part.text || '').trim())
      .filter(Boolean)
      .join('\n\n');
    if (text) {
      return { id: message.info.id, parentID: message.info.parentID, text };
    }
  }

  return matchedAssistantId ? { id: matchedAssistantId, parentID: currentUserMessageId, text: '' } : null;
}

function completeTurnWithError(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage, error: unknown): void {
  if (runtime.terminal || !runtime.turnId) {
    return;
  }

  runtime.terminal = true;
  appendEvent(storage, session, {
    type: 'error',
    turnId: runtime.turnId,
    message: extractRuntimeError(error),
  });
  storage.updateSession(session.id, { activeTurnId: null, status: 'idle' });
}

function completeInterruptedTurn(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage): void {
  if (runtime.terminal || !runtime.turnId) {
    return;
  }

  runtime.terminal = true;
  appendEvent(storage, session, { type: 'turn.interrupted', turnId: runtime.turnId });
  storage.updateSession(session.id, { activeTurnId: null, status: 'idle' });
}

function shouldBindRuntimeUserMessage(runtime: AgentRuntime, info: RuntimeMessageInfo): boolean {
  return Boolean(runtime.turnId && !runtime.terminal && info?.id && runtime.currentAssistantMessageIds.size === 0);
}

function resetTurnRuntime(runtime: AgentRuntime, turnId: string, messageId: string): void {
  runtime.turnId = turnId;
  runtime.currentUserMessageId = messageId;
  runtime.sessionStatus = '';
  runtime.terminal = false;
  runtime.assistantTextByPartId.clear();
  runtime.reasoningTextByPartId.clear();
  runtime.messageRoleById.clear();
  runtime.currentAssistantMessageIds.clear();
  runtime.pendingPartEventsByMessageId.clear();
  runtime.suppressedLegacyTextPartIds.clear();
  runtime.streamedTextPartIdsByMessageId.clear();
  runtime.messageIdByTurnId.set(turnId, messageId);
  runtime.messageRoleById.set(messageId, 'user');
}

function markStreamedTextPart(runtime: AgentRuntime, messageId?: string, textId?: string): void {
  if (!messageId || !textId) {
    return;
  }

  const textIds = runtime.streamedTextPartIdsByMessageId.get(messageId) || new Set<string>();
  textIds.add(textId);
  runtime.streamedTextPartIdsByMessageId.set(messageId, textIds);
}

function shouldSkipLegacyTextPart(runtime: AgentRuntime, event: RuntimeEvent): boolean {
  const part = event.properties?.part;

  if (part?.type !== 'text' || !part.messageID || !part.id) {
    return false;
  }

  const shouldSkip = runtime.streamedTextPartIdsByMessageId.get(part.messageID)?.has(part.id) === true;
  if (!shouldSkip) {
    runtime.suppressedLegacyTextPartIds.add(part.id);
  }
  return shouldSkip;
}

function isRuntimeEvent(runtime: AgentRuntime, event: RuntimeEvent): boolean {
  const eventSessionId = getEventSessionId(event);
  return Boolean(eventSessionId && eventSessionId === runtime.sdkSessionId);
}

function getEventSessionId(event: RuntimeEvent): string | undefined {
  return event?.properties?.sessionID
    || event?.properties?.part?.sessionID
    || event?.properties?.info?.sessionID
    || event?.properties?.info?.id;
}

async function resolveUnscopedSessionError(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage, error: unknown): Promise<void> {
  if (!runtime.turnId || runtime.terminal || runtime.currentAssistantMessageIds.size === 0
    || !isCurrentRuntime(session.id, runtime)) {
    return;
  }

  try {
    const statuses = await unwrapSdkResult<Record<string, RuntimeSessionStatus>>(runtime.client.session.status({ query: { directory: session.cwd } }));
    const currentStatus = statuses?.[runtime.sdkSessionId];

    if (!currentStatus || currentStatus.type === 'idle') {
      completeTurnWithError(runtime, session, storage, error);
    }
  } catch {
    // 无法确认归属时不关闭任何平台 turn，等待后续 scoped event 或轮询恢复。
  }
}

  return {
    completeInterruptedTurn,
    completeSuccessfulTurn,
    completeTurnWithError,
    handleRuntimeEvent,
    resetTurnRuntime,
  };
}

export { createAgentTurnLifecycle };
