import assert from 'node:assert/strict';
import test from 'node:test';
const { assertGitIdentityConfig, GIT_IDENTITY_KEYS } = require('../src/config/gitIdentityConfig') as typeof import('../src/config/gitIdentityConfig');

function completeEnv(): NodeJS.ProcessEnv {
  return {
    GIT_AUTHOR_NAME: 'test-user',
    GIT_AUTHOR_EMAIL: 'zweizhao@foxmail.com',
    GIT_COMMITTER_NAME: 'test-user',
    GIT_COMMITTER_EMAIL: 'zweizhao@foxmail.com',
  };
}

test('Git 提交署名四项齐全时校验通过', () => {
  assert.doesNotThrow(() => assertGitIdentityConfig(completeEnv()));
});

test('Git 提交署名缺失时按缺失项报错', () => {
  for (const key of GIT_IDENTITY_KEYS) {
    const env = completeEnv();
    delete env[key];
    assert.throws(() => assertGitIdentityConfig(env), new RegExp(key));
  }
  assert.throws(() => assertGitIdentityConfig({}), /GIT_AUTHOR_NAME、GIT_AUTHOR_EMAIL、GIT_COMMITTER_NAME、GIT_COMMITTER_EMAIL/);
  assert.throws(() => assertGitIdentityConfig({ ...completeEnv(), GIT_AUTHOR_NAME: '   ' }), /GIT_AUTHOR_NAME/);
});
