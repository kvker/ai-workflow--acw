const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const fs: typeof import('node:fs') = require('node:fs');
const os: typeof import('node:os') = require('node:os');
const path: typeof import('node:path') = require('node:path');
const test: typeof import('node:test') = require('node:test');
const { readEnvFile, resolveLogDirectory } = require('../../../scripts/load-env.cjs') as {
  readEnvFile(envPath: string): NodeJS.ProcessEnv;
  resolveLogDirectory(processEnv?: NodeJS.ProcessEnv, fileEnv?: NodeJS.ProcessEnv): string;
};

const configPath = path.resolve(__dirname, '../ecosystem.config.cjs');

test('AI Service PM2 配置使用约定的日志文件', () => {
  const previous = process.env.AI_EFFICIENCY_LOG_DIR;
  process.env.AI_EFFICIENCY_LOG_DIR = '/tmp/ai-efficiency-logs';
  delete require.cache[require.resolve(configPath)];

  try {
    const config = require(configPath);
    const app = config.apps[0];
    assert.equal(app.name, 'ai-efficiency-service');
    assert.equal(app.script, 'dist/app.js');
    assert.equal(app.exec_mode, 'fork');
    assert.equal(app.watch, false);
    assert.equal(app.out_file, '/tmp/ai-efficiency-logs/ai-service.log');
    assert.equal(app.error_file, '/tmp/ai-efficiency-logs/ai-service-error.log');
    assert.equal(app.env.NODE_ENV, 'production');
  } finally {
    if (previous === undefined) delete process.env.AI_EFFICIENCY_LOG_DIR;
    else process.env.AI_EFFICIENCY_LOG_DIR = previous;
    delete require.cache[require.resolve(configPath)];
  }
});

test('PM2 日志目录按进程环境、根环境文件和默认值依次解析', (t) => {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'pm2-env-'));
  t.after(() => fs.rmSync(tempDirectory, { recursive: true, force: true }));
  const envPath = path.join(tempDirectory, '.env');
  fs.writeFileSync(envPath, [
    'AI_EFFICIENCY_LOG_DIR=/from-file',
    '',
  ].join('\n'));

  const fileEnv = readEnvFile(envPath);

  assert.equal(resolveLogDirectory({ AI_EFFICIENCY_LOG_DIR: '/from-process' }, fileEnv), '/from-process');
  assert.equal(resolveLogDirectory({}, fileEnv), '/from-file');
  assert.equal(resolveLogDirectory({}, {}), '/opt/ai-efficiency');
});

test('PM2 配置读取日志目录时不污染服务进程环境', () => {
  const previousLogDirectory = process.env.AI_EFFICIENCY_LOG_DIR;
  const previousServicePort = process.env.AI_SERVICE_PORT;
  const previousAiEnvPath = process.env.AI_EFFICIENCY_ENV_PATH;
  const previousBusinessEnvPath = process.env.BUSINESS_ENV_PATH;
  delete process.env.AI_EFFICIENCY_LOG_DIR;
  process.env.AI_EFFICIENCY_ENV_PATH = '/tmp/ai-service.env';
  process.env.BUSINESS_ENV_PATH = '/tmp/business-service.env';
  delete require.cache[require.resolve(configPath)];

  try {
    require(configPath);
    assert.equal(process.env.AI_SERVICE_PORT, previousServicePort);
    assert.equal(process.env.AI_EFFICIENCY_LOG_DIR, undefined);
    assert.equal(process.env.AI_EFFICIENCY_ENV_PATH, '/tmp/ai-service.env');
    assert.equal(process.env.BUSINESS_ENV_PATH, '/tmp/business-service.env');
  } finally {
    if (previousLogDirectory === undefined) delete process.env.AI_EFFICIENCY_LOG_DIR;
    else process.env.AI_EFFICIENCY_LOG_DIR = previousLogDirectory;
    if (previousAiEnvPath === undefined) delete process.env.AI_EFFICIENCY_ENV_PATH;
    else process.env.AI_EFFICIENCY_ENV_PATH = previousAiEnvPath;
    if (previousBusinessEnvPath === undefined) delete process.env.BUSINESS_ENV_PATH;
    else process.env.BUSINESS_ENV_PATH = previousBusinessEnvPath;
    delete require.cache[require.resolve(configPath)];
  }
});
