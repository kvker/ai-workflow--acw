import type { RuntimeTask } from './types';

export interface ArtifactSpec {
  path: string;
  format: 'markdown' | 'json';
  requiredSections?: string[];
  requiredKeys?: string[];
}

export interface ArtifactCheck {
  passed: boolean;
  reason?: string;
}

export function readArtifact(task: RuntimeTask, path: string): string | undefined {
  return task.artifacts[path];
}

export function writeArtifact(task: RuntimeTask, path: string, content: string): void {
  task.artifacts[path] = content;
}

/**
 * Hard gate: deterministic checks only. No model call.
 * - file exists and is non-empty
 * - markdown contains all required headings
 * - JSON parses and contains all required top-level keys
 */
export function hardCheckArtifact(task: RuntimeTask, spec: ArtifactSpec): ArtifactCheck {
  const content = readArtifact(task, spec.path);
  if (!content || !content.trim()) {
    return { passed: false, reason: `artifact missing or empty: ${spec.path}` };
  }

  if (spec.format === 'markdown') {
    const missing = (spec.requiredSections ?? []).filter((section) => !content.includes(section));
    if (missing.length > 0) {
      return { passed: false, reason: `artifact missing sections: ${missing.join(', ')}` };
    }
    return { passed: true };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { passed: false, reason: `artifact is not valid JSON: ${spec.path}` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { passed: false, reason: `artifact JSON must be an object: ${spec.path}` };
  }
  const record = parsed as Record<string, unknown>;
  const missing = (spec.requiredKeys ?? []).filter((key) => !(key in record));
  if (missing.length > 0) {
    return { passed: false, reason: `artifact missing keys: ${missing.join(', ')}` };
  }
  return { passed: true };
}
