const { isWorkspaceSession } = require('./workspaceSessionPolicy');
import type { AgentSession, OpaqueMetadata } from '../../types.js';

function isSupportedSession(session: unknown, options: OpaqueMetadata = {}): session is AgentSession {
  return isWorkspaceSession(session, options);
}

export { isSupportedSession };
