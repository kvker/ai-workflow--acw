const assert = require('node:assert/strict');
const test = require('node:test');

test('Agent runtime 的官方 client 与 CLI 版本保持一致', () => {
  const packageJson = require('../package.json');
  const clientVersion = packageJson.dependencies['@opencode/client'];
  const cliVersion = packageJson.dependencies['@opencode/cli'];

  assert.ok(cliVersion, '托管 Agent runtime 需要保留官方 CLI 包');
  assert.equal(clientVersion, cliVersion);
});
