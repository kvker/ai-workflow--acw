import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveConfig } from '../src/http/startService';

test('默认端口与根环境示例、Web 默认值一致', () => {
  const config = resolveConfig({});
  assert.equal(config.port, 13104);
  assert.equal(config.host, '127.0.0.1');
});

test('环境变量可以覆盖监听配置和数据目录', () => {
  const config = resolveConfig({
    FLOW_SERVICE_HOST: '0.0.0.0',
    FLOW_SERVICE_PORT: '14000',
    FLOW_DATA_DIR: '/tmp/flow-data',
  });
  assert.equal(config.host, '0.0.0.0');
  assert.equal(config.port, 14000);
  assert.equal(config.dataDir, '/tmp/flow-data');
});

test('非法端口被拒绝', () => {
  assert.throws(() => resolveConfig({ FLOW_SERVICE_PORT: 'abc' }), /FLOW_SERVICE_PORT/);
});
