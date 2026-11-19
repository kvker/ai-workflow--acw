export type GitRunner = (args: string[], options?: { cwd: string }) => Promise<unknown>;

/**
 * 执行 pull --rebase；冲突或中断会留下 rebase 中间态，导致后续 status 检查永久 409。
 * 失败时回滚 rebase 态再抛出。
 */
export async function pullRebaseWithAbort(
  execGit: GitRunner,
  branchName: string,
  cwd: string,
): Promise<void> {
  try {
    await execGit(['pull', '--rebase', 'origin', branchName], { cwd });
  } catch (error) {
    await execGit(['rebase', '--abort'], { cwd }).catch(() => undefined);
    throw error;
  }
}
