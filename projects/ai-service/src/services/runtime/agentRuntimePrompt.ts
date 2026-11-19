const path = require('node:path');
const { pathToFileURL } = require('node:url');
import type { AgentSession, OpaqueMetadata } from '../../types.js';

interface PromptAttachment {
  type?: string;
  path?: string;
  name?: string;
}

interface PromptInput extends OpaqueMetadata {
  attachments?: PromptAttachment[];
}

type PromptPart = {
  type: 'text';
  text: string;
} | {
  type: 'file';
  mime: string;
  filename: string;
  url: string;
};

function createPromptParts(session: AgentSession, input: PromptInput, text: string): PromptPart[] {
  const parts: PromptPart[] = [{ type: 'text', text }];

  for (const attachment of input?.attachments || []) {
    if (attachment?.type !== 'localImage' || !attachment.path) {
      continue;
    }

    const absolutePath = path.resolve(session.cwd, attachment.path);
    parts.push({
      type: 'file',
      mime: guessMimeType(attachment.name || attachment.path),
      filename: attachment.name || path.basename(absolutePath),
      url: pathToFileURL(absolutePath).href,
    });
  }

  return parts;
}

function createModelInput(session: AgentSession, providerID?: string) {
  const model = String(session.model || '').trim();

  if (providerID && model) {
    return { model: { providerID, modelID: model.includes('/') ? model.split('/').slice(1).join('/') : model } };
  }

  if (model.includes('/')) {
    const [provider, ...modelParts] = model.split('/');
    return { model: { providerID: provider, modelID: modelParts.join('/') } };
  }

  return {};
}

function createSystemPrompt(_session: AgentSession, runtime: { historyContext?: string }): string {
  const instructions = [
    '除非用户明确要求使用其他语言，否则所有回复（包括第一条）必须使用中文，不得先用英文开场。',
    '请在当前工作区内完成任务，并遵守工作区中的 AGENTS.md 与 Skill 约束。',
    '节点完成后只回复结论、阻断原因和交接物路径，不超过 5 行；详细内容写入交接物文件，不要复述表格或全文。',
  ];

  if (runtime.historyContext) {
    instructions.push(runtime.historyContext);
  }

  return instructions.join('\n\n');
}

function detectSlashCommand(text: unknown): string | undefined {
  return String(text || '').match(/^\s*\/([\w.-]+)/)?.[1];
}

function guessMimeType(fileName: unknown): string {
  const extension = path.extname(String(fileName || '')).toLowerCase();
  const types: Record<string, string> = {
    '.gif': 'image/gif',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
  };
  return types[extension] || 'application/octet-stream';
}

export {
  createModelInput,
  createPromptParts,
  createSystemPrompt,
  detectSlashCommand,
  guessMimeType,
};
