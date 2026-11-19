import fs from 'node:fs/promises';
import { isPathInside } from './localPathService.js';

async function terminateWorkspaceProcesses(workspacePath: string): Promise<number> {
  const workspaceRoot = await fs.realpath(workspacePath).catch(() => workspacePath);
  const entries = await fs.readdir('/proc').catch((): string[] => []);
  let terminated = 0;
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    if (pid === process.pid) continue;
    const cwd = await readProcessCwd(pid);
    if (!cwd || !isPathInside(workspaceRoot, cwd)) continue;
    if (terminateProcess(pid)) terminated += 1;
  }
  return terminated;
}

async function readProcessCwd(pid: number): Promise<string | null> {
  try {
    return await fs.readlink(`/proc/${pid}/cwd`);
  } catch {
    return null;
  }
}

function terminateProcess(pid: number): boolean {
  try {
    process.kill(pid, 'SIGTERM');
    return true;
  } catch {
    return false;
  }
}

export { terminateWorkspaceProcesses };
