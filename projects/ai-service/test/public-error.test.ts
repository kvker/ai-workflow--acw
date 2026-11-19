const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { resolvePublicErrorCodeZh, sanitizePublicString, serializePublicError } = require('../src/utils/publicError');

const SERVICE_ROOT = path.resolve(__dirname, '..');

test('公共错误只序列化白名单字段', () => {
  const error = new Error('查询被拒绝');
  Object.assign(error, {
    code: 'DB_POLICY_REJECTED',
    reason: '超出范围',
    suggestion: '缩小范围',
    details: { rule: 'row_limit' },
    policyPlan: { limit: 100 },
    retryAfterSeconds: 30,
    secret: '不得返回',
    statusCode: 400,
  });

  assert.deepEqual(serializePublicError(error), {
    message: '查询被拒绝',
    code: 'DB_POLICY_REJECTED',
    reason: '超出范围',
    suggestion: '缩小范围',
    details: { rule: 'row_limit' },
    policyPlan: { limit: 100 },
    retryAfterSeconds: 30,
  });
});

test('公共错误递归清洗路径且不修改原对象', () => {
  const details = {
    files: ['/Users/alice/private.sql next', { path: 'C:\\workspace\\secret.txt next' }],
  };
  const serialized = serializePublicError({
    message: '读取 /tmp/query.sql failed',
    details,
  });

  assert.equal(serialized.message, '读取 [redacted-path] failed');
  assert.deepEqual(serialized.details, {
    files: ['[redacted-path] next', { path: '[redacted-path] next' }],
  });
  assert.equal(details.files[0], '/Users/alice/private.sql next');
  assert.equal(sanitizePublicString('/opt/app/config.json failed'), '[redacted-path] failed');
});

test('公共错误缺少消息时使用固定兜底', () => {
  assert.deepEqual(serializePublicError(null), { message: '服务异常，请稍后重试。' });
});

test('自定义错误码输出中文字段，外部错误码不伪造中文映射', () => {
  assert.deepEqual(serializePublicError({
    message: '会话所属工作区已重建。',
    code: 'AGENT_SESSION_WORKSPACE_INVALIDATED',
  }), {
    message: '会话所属工作区已重建。',
    code: 'AGENT_SESSION_WORKSPACE_INVALIDATED',
    codeZh: '会话所属工作区已重建',
  });
  assert.deepEqual(serializePublicError({
    message: '会话已归档。',
    code: 'AGENT_SESSION_ARCHIVED',
  }), {
    message: '会话已归档。',
    code: 'AGENT_SESSION_ARCHIVED',
    codeZh: '会话已归档',
  });
  assert.deepEqual(serializePublicError({
    message: 'Bound workspace cannot be reset.',
    code: 'WORKSPACE_RESET_BOUND',
  }), {
    message: 'Bound workspace cannot be reset.',
    code: 'WORKSPACE_RESET_BOUND',
    codeZh: '绑定工作区不允许重建',
  });
  assert.deepEqual(serializePublicError({
    message: 'Workspace reset receipt is invalid.',
    code: 'WORKSPACE_RESET_RECEIPT_INVALID',
  }), {
    message: 'Workspace reset receipt is invalid.',
    code: 'WORKSPACE_RESET_RECEIPT_INVALID',
    codeZh: '工作区重建回执无效',
  });
  assert.deepEqual(serializePublicError({
    message: '文件不存在。',
    code: 'ENOENT',
  }), {
    message: '文件不存在。',
    code: 'ENOENT',
  });
  assert.equal(resolvePublicErrorCodeZh('toString'), undefined);
  assert.equal(resolvePublicErrorCodeZh('INTENT_CONTEXT_EXCEEDED'), '意图判断输入超过模型上下文上限');
  assert.equal(resolvePublicErrorCodeZh('INTENT_JUDGE_STRATEGY_INVALID'), '意图判断策略无效');
  assert.equal(resolvePublicErrorCodeZh('INTENT_BUDGET_INVALID'), '意图判断预算配置无效');
});

test('createApp 全局错误中间件统一使用公共 serializer', () => {
  const appSource = fs.readFileSync(path.join(SERVICE_ROOT, 'src', 'app', 'createApp.ts'), 'utf8');

  assert.ok(appSource.includes("require('../utils/publicError')"));
  assert.match(appSource, /\.json\(serializeError\(error\)\)/);
  assert.doesNotMatch(appSource, /message:\s*error\.message|\.\.\.error/);
});
