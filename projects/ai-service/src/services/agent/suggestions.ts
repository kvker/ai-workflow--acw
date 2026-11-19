const fs = require('node:fs/promises');
const path = require('node:path');
const { getGlobalSkillRoots } = require('./skillRoots');
import { isNodeError } from '../../types.js';

interface Suggestion {
  value: string;
  label: string;
  description: string;
  insertText?: string;
}

interface SuggestionOptions {
  cwd?: string;
  globalSkillRoots?: unknown;
}

interface SkillMetadata {
  description: string;
  displayName: string;
  name: string;
}

const SLASH_COMMANDS = [
  ['help', '查看可用命令'],
  ['clear', '清空当前上下文'],
  ['compact', '压缩当前上下文'],
  ['review', '请求代码或产物审查'],
  ['status', '查看当前状态'],
].map(([value, description]) => ({
  value,
  label: `/${value}`,
  description,
}));

async function listSuggestions({ cwd, globalSkillRoots }: SuggestionOptions = {}) {
  return {
    slash: SLASH_COMMANDS,
    skills: await listSkillSuggestions(cwd, globalSkillRoots),
  };
}

async function listSkillSuggestions(cwd?: string, globalSkillRoots?: unknown): Promise<Suggestion[]> {
  const roots = [
    cwd && path.join(cwd, '.opencode', 'skills'),
    cwd && path.join(cwd, '.agents', 'skills'),
    ...getGlobalSkillRoots(globalSkillRoots),
  ].filter((root): root is string => Boolean(root));
  const skills = new Map<string, Suggestion>();

  for (const root of roots) {
    for (const skill of await listSkillsInRoot(root)) {
      skills.set(skill.value, skill);
    }
  }

  return Array.from(skills.values()).sort((a, b) => a.value.localeCompare(b.value));
}

async function listSkillsInRoot(root: string): Promise<Suggestion[]> {
  try {
    const entries = await fs.readdir(root, { withFileTypes: true });
    const skills: Suggestion[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) {
        continue;
      }

      const skillFile = path.join(root, entry.name, 'SKILL.md');

      if (!(await pathExists(skillFile))) {
        continue;
      }

      const metadata = await readSkillMetadata(skillFile);

      skills.push({
        value: entry.name,
        label: `$${metadata.displayName || metadata.name || entry.name}`,
        description: truncate(metadata.description || metadata.name || entry.name, 80),
        insertText: metadata.displayName || metadata.name || entry.name,
      });
    }

    return skills;
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return [];
    }

    throw error;
  }
}

async function readSkillMetadata(skillFile: string): Promise<SkillMetadata> {
  const content = await fs.readFile(skillFile, 'utf8');
  const nameMatch = /^name:\s*"?([^"\n]+)"?/m.exec(content);
  const displayNameMatch = /^displayName:\s*"?([^"\n]+)"?/m.exec(content);
  const descriptionMatch = /^description:\s*"?([^"\n]+)"?/m.exec(content);

  return {
    description: stripYamlValue(descriptionMatch?.[1]),
    displayName: stripYamlValue(displayNameMatch?.[1]),
    name: stripYamlValue(nameMatch?.[1]),
  };
}

function stripYamlValue(value: string | undefined): string {
  return String(value || '')
    .trim()
    .replace(/^['"]|['"]$/g, '');
}

function truncate(text: string, maxLength: number): string {
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return false;
    }

    throw error;
  }
}

export { listSuggestions };
