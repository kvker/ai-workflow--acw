import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

export const execFileAsync = promisify(execFile);
export const GIT_IDENTITY_ARGS = ['-c', 'user.name=Test User', '-c', 'user.email=test@example.com'];

export async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

export async function commitAll(repoPath: string, message: string): Promise<void> {
  await git(repoPath, ['add', '.']);
  await git(repoPath, [...GIT_IDENTITY_ARGS, 'commit', '-m', message]);
}

export async function writeKnowledgeVersion(repoPath: string, version: string): Promise<void> {
  await fs.mkdir(path.join(repoPath, 'sources', 'base', 'nested'), { recursive: true });
  await fs.mkdir(path.join(repoPath, 'sources', 'override', 'nested'), { recursive: true });
  await fs.mkdir(path.join(repoPath, 'sources', 'files'), { recursive: true });
  await fs.mkdir(path.join(repoPath, 'releases', version), { recursive: true });
  await fs.writeFile(path.join(repoPath, 'sources', 'base', 'version.txt'), version);
  await fs.writeFile(path.join(repoPath, 'sources', 'base', 'shared.txt'), `base-${version}`);
  await fs.writeFile(path.join(repoPath, 'sources', 'base', 'nested', 'base.txt'), version);
  await fs.writeFile(path.join(repoPath, 'sources', 'override', 'shared.txt'), `override-${version}`);
  await fs.writeFile(path.join(repoPath, 'sources', 'override', 'nested', 'override.txt'), version);
  await fs.writeFile(path.join(repoPath, 'sources', 'files', 'primary.txt'), `primary-${version}`);
  await fs.writeFile(path.join(repoPath, 'releases', version, 'marker.txt'), version);
}

export interface RepositoryFixture {
  allReposRoot: string;
  localPath: string;
  remotePath: string;
  seedPath: string;
  tempRoot: string;
  workspacePath: string;
}

export async function createRepositoryFixture(): Promise<RepositoryFixture> {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'knowledge-repository-'));
  const remotePath = path.join(tempRoot, 'remote.git');
  const seedPath = path.join(tempRoot, 'seed');
  const allReposRoot = path.join(tempRoot, 'all-repos');
  const localPath = path.join(allReposRoot, 'knowledge');
  const workspacePath = path.join(tempRoot, 'workspace');

  await fs.mkdir(seedPath);
  await fs.mkdir(allReposRoot, { recursive: true });
  await fs.mkdir(workspacePath);
  await git(tempRoot, ['init', '--bare', '--initial-branch=main', remotePath]);
  await git(seedPath, ['init', '--initial-branch=main']);
  await git(workspacePath, ['init', '--initial-branch=main']);
  await writeKnowledgeVersion(seedPath, 'v1');
  await commitAll(seedPath, 'v1');
  await git(seedPath, ['remote', 'add', 'origin', remotePath]);
  await git(seedPath, ['push', '-u', 'origin', 'main']);
  await git(tempRoot, ['clone', remotePath, localPath]);

  return { allReposRoot, localPath, remotePath, seedPath, tempRoot, workspacePath };
}

export async function pushVersion(fixture: RepositoryFixture, version: string): Promise<void> {
  await writeKnowledgeVersion(fixture.seedPath, version);
  await commitAll(fixture.seedPath, version);
  await git(fixture.seedPath, ['push', 'origin', 'main']);
}

export async function withRepositoryFixture(
  run: (fixture: RepositoryFixture) => Promise<void>,
  repositoryBranch = 'main',
): Promise<void> {
  const previousAllRepos = process.env.ALL_REPOS_ROOT_DIR;
  const previousUrl = process.env.KNOWLEDGE_REPOSITORY_URL;
  const previousBranch = process.env.KNOWLEDGE_REPOSITORY_BRANCH;
  const fixture = await createRepositoryFixture();
  process.env.ALL_REPOS_ROOT_DIR = fixture.allReposRoot;
  process.env.KNOWLEDGE_REPOSITORY_URL = fixture.remotePath;
  process.env.KNOWLEDGE_REPOSITORY_BRANCH = repositoryBranch;
  try {
    await run(fixture);
  } finally {
    if (previousAllRepos === undefined) delete process.env.ALL_REPOS_ROOT_DIR;
    else process.env.ALL_REPOS_ROOT_DIR = previousAllRepos;
    if (previousUrl === undefined) delete process.env.KNOWLEDGE_REPOSITORY_URL;
    else process.env.KNOWLEDGE_REPOSITORY_URL = previousUrl;
    if (previousBranch === undefined) delete process.env.KNOWLEDGE_REPOSITORY_BRANCH;
    else process.env.KNOWLEDGE_REPOSITORY_BRANCH = previousBranch;
    await fs.rm(fixture.tempRoot, { force: true, recursive: true });
  }
}
