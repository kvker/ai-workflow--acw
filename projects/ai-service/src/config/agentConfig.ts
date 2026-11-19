function getAgentConfig() {
  const provider = String(process.env.CHAT_MODEL_PROVIDER || '').trim();
  const model = String(process.env.CHAT_MODEL || '').trim();
  return {
    defaultModel: provider && model ? `${provider}/${model}` : model,
    defaultVariant: String(process.env.CHAT_MODEL_VARIANT || 'medium').trim(),
    runtimeBaseUrl: String(process.env.OPENCODE_BASE_URL || '').trim(),
    runtimeProviderId: String(process.env.OPENCODE_PROVIDER_ID || '').trim(),
    runtimeHostname: process.env.OPENCODE_HOSTNAME || '127.0.0.1',
    runtimePort: Number(process.env.OPENCODE_PORT || 13106),
    runtimeStartTimeoutMs: Number(process.env.OPENCODE_START_TIMEOUT_MS || 10000),
  };
}

function getAgentServiceConfig() {
  return {
    globalSkillRoots: String(process.env.AGENT_GLOBAL_SKILL_ROOTS || '').trim(),
    runtimeLogEnabled: /^(1|true|yes|on)$/i.test(String(process.env.AI_EFFICIENCY_AGENT_RUNTIME_LOG || '').trim()),
    sessionEventsPageSize: normalizePositiveInteger(process.env.AGENT_SESSION_EVENTS_PAGE_SIZE, 20),
  };
}

interface AgentSessionRetentionConfig {
  enabled: boolean;
  retentionDays: number;
  keepPerWorkspace: number;
  intervalMs: number;
}

function getAgentSessionRetentionConfig(): AgentSessionRetentionConfig {
  return {
    enabled: !/^(0|false|no|off)$/i.test(String(process.env.AGENT_SESSION_CLEANUP_ENABLED ?? 'true').trim()),
    retentionDays: normalizePositiveInteger(process.env.AGENT_SESSION_RETENTION_DAYS, 60),
    keepPerWorkspace: normalizeNonNegativeInteger(process.env.AGENT_SESSION_KEEP_PER_WORKSPACE, 1),
    intervalMs: normalizePositiveInteger(process.env.AGENT_SESSION_CLEANUP_INTERVAL_MS, 3600000),
  };
}

function normalizeNonNegativeInteger(value: unknown, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function normalizePositiveInteger(value: unknown, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export type { AgentSessionRetentionConfig };

export {
  getAgentConfig,
  getAgentServiceConfig,
  getAgentSessionRetentionConfig,
};
