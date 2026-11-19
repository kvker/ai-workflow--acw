const GIT_IDENTITY_KEYS = [
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
] as const;

/**
 * 校验 Git 提交署名配置：四项必须齐全，否则提交会静默回退到机器 git 配置，
 * 导致自动化提交无法稳定归属到固定操作人。
 */
function assertGitIdentityConfig(env: NodeJS.ProcessEnv = process.env): void {
  const missing = GIT_IDENTITY_KEYS.filter((key) => !String(env[key] || '').trim());
  if (missing.length > 0) {
    throw new Error(`缺少必需配置：${missing.join('、')}（Git 提交署名）。`);
  }
}

export { assertGitIdentityConfig, GIT_IDENTITY_KEYS };
