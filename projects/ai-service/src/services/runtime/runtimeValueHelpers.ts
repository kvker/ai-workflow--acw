import { isRecord } from '../../types.js';
import type { RuntimeEvent, RuntimeProperties } from './agentEventMapper.js';

function normalizeRuntimeEvent(event: unknown): RuntimeEvent {
  if (!isRecord(event) || event.properties) {
    return isRecord(event) ? event : {};
  }

  if (isRecord(event.payload)) {
    return normalizeRuntimeEvent(event.payload);
  }

  if (!isRecord(event.data)) {
    return event;
  }

  const properties: RuntimeProperties = { ...event.data };
  if (isRecord(properties.info) && !properties.info.sessionID && properties.sessionID) {
    properties.info = { ...properties.info, sessionID: properties.sessionID };
  }
  if (isRecord(properties.part) && !properties.part.sessionID && properties.sessionID) {
    properties.part = { ...properties.part, sessionID: properties.sessionID };
  }

  return { ...event, properties };
}

function readRuntimeStatus(error: unknown): number {
  const source = isRecord(error) ? error : {};
  const cause = isRecord(source.cause) ? source.cause : {};
  const data = isRecord(source.data) ? source.data : {};
  const response = isRecord(source.response) ? source.response : {};
  return Number(source.statusCode || source.status || cause.status || data.statusCode || response.status || 0);
}

function makeRuntimeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export { makeRuntimeId, normalizeRuntimeEvent, readRuntimeStatus };
