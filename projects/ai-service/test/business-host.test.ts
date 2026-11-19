import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { createApp, createBusinessHost, type BusinessPlugin } from '../src/index';

function plugin(name: string, events: string[], overrides: Partial<BusinessPlugin> = {}): BusinessPlugin {
  return {
    name,
    router: express.Router(),
    async hydrate() { events.push(`hydrate:${name}`); },
    async dispose() { events.push(`dispose:${name}`); },
    ...overrides,
  };
}

test('plugins initialize in registration order and dispose in reverse order', async () => {
  const events: string[] = [];
  const host = createBusinessHost({ plugins: [plugin('first', events), plugin('second', events)] });

  await host.hydrate();
  await host.dispose();
  await host.dispose();

  assert.deepEqual(events, [
    'hydrate:first',
    'hydrate:second',
    'dispose:second',
    'dispose:first',
  ]);
});

test('Business 宿主向浏览器暴露弃用响应头', async (t) => {
  const app = createApp({ router: express.Router(), logger: { error() {} } });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  const response = await fetch(`http://127.0.0.1:${port}/health`, {
    headers: { Origin: 'http://example.test' },
  });

  assert.equal(response.status, 200);
  const exposed = response.headers.get('access-control-expose-headers') || '';
  assert.match(exposed, /Deprecation/);
  assert.match(exposed, /Link/);
});

test('initialization failure disposes initialized plugins', async () => {
  const events: string[] = [];
  const failure = new Error('hydrate failed');
  const host = createBusinessHost({
    plugins: [
      plugin('first', events),
      plugin('second', events, { async hydrate() { throw failure; } }),
    ],
  });

  await assert.rejects(host.hydrate(), failure);
  assert.deepEqual(events, ['hydrate:first', 'dispose:first']);
});

test('dispose waits for in-flight hydration before releasing plugins', async () => {
  const events: string[] = [];
  let finishHydration: (() => void) | undefined;
  const hydrationGate = new Promise<void>((resolve) => { finishHydration = resolve; });
  const host = createBusinessHost({
    plugins: [plugin('slow', events, {
      async hydrate() {
        events.push('hydrate:start');
        await hydrationGate;
        events.push('hydrate:end');
      },
    })],
  });

  const hydration = host.hydrate();
  const disposal = host.dispose();
  finishHydration?.();
  await Promise.all([hydration, disposal]);

  assert.deepEqual(events, ['hydrate:start', 'hydrate:end', 'dispose:slow']);
  await assert.rejects(host.hydrate(), /disposed business host/);
});

test('plugin names must be present and unique', () => {
  assert.throws(() => createBusinessHost({ plugins: [plugin('', [])] }), /name is required/);
  assert.throws(() => createBusinessHost({
    plugins: [plugin('same', []), plugin('same', [])],
  }), /Duplicate business plugin/);
});
