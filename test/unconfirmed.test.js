const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { once } = require('events');

const createApp = require('../server/app');
const SwitcherConnection = require('../server/ctp/connection');
const CommandQueue = require('../server/ctp/command-queue');
const DeviceCapabilitiesService = require('../server/ctp/device-capabilities');
const startFakeSwitcher = require('./helpers/fake-switcher');

// Every request that changes something, with the command it sends.
const CHANGES = [
  ['/api/route/video', { input: 1, output: 2 }, 'SETVIDEOROUTE 1 2'],
  ['/api/route/avu', { input: 1, output: 2 }, 'SETAVUROUTE 1 2'],
  ['/api/edid/copy-tx', { source: 1, destination: 2 }, 'COPYTXEDID 1 2'],
  ['/api/edid/force', { port: 1 }, 'FORCESENTEDId 1'],
  ['/api/edid/force-default', { port: 1 }, 'FORCEDEFAULTEDID 1'],
  ['/api/edid/lockout', { state: 'ON' }, 'SETEDIDLOCKOUT ON'],
  ['/api/errors/clear', {}, 'CLEARerr'],
  ['/api/fp-lockout', { state: 'ON' }, 'SETFPLOCKOUT ON'],
];

async function setup(t, switcherOptions) {
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  const switcher = await startFakeSwitcher(switcherOptions);
  const connection = new SwitcherConnection({ host: '127.0.0.1', port: switcher.port });
  const commandQueue = new CommandQueue(connection, { flushDelayMs: 10, maxTimeoutMs: 100 });
  const deviceCapabilities = new DeviceCapabilitiesService(commandQueue, connection);
  const server = http.createServer(createApp({ connection, commandQueue, deviceCapabilities }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    connection.destroy();
    server.closeAllConnections?.();
    await Promise.all([switcher.close(), new Promise((resolve) => server.close(resolve))]);
  });

  const connected = once(connection, 'connected');
  connection.connect();
  await connected;

  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    commandQueue,
    get: (path) => fetch(base + path),
    post: (path, body) => fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  };
}

test('changes the switcher never answers are not reported as done', { timeout: 15000 }, async (t) => {
  const { post } = await setup(t, { silent: CHANGES.map(([, , command]) => command) });
  for (const [path, body] of CHANGES) {
    const res = await post(path, body);
    assert.equal(res.status, 504, path);
    assert.match((await res.json()).error, /did not confirm/, path);
  }
});

test('a change cut off by a dropped connection is not reported as done', { timeout: 15000 }, async (t) => {
  const { post } = await setup(t, { drops: ['SETVIDEOROUTE 1 2'] });
  const res = await post('/api/route/video', { input: 1, output: 2 });
  assert.equal(res.status, 504);
});

test('answered changes still succeed', { timeout: 15000 }, async (t) => {
  const { post } = await setup(t);
  for (const [path, body] of CHANGES) {
    const res = await post(path, body);
    assert.equal(res.status, 200, path);
    assert.deepEqual(await res.json(), { success: true, raw: 'OK' }, path);
  }
});

test('a reboot may cut the connection', { timeout: 15000 }, async (t) => {
  const { post } = await setup(t, { drops: ['REBOOT'] });
  const res = await post('/api/system/reboot', { confirm: true });
  assert.equal(res.status, 200);
});

test('no answer is not shown as a lockout state or an empty error log', { timeout: 15000 }, async (t) => {
  const { get } = await setup(t, { silent: ['GETFPLOCKOUT', 'GETEDIDLOCKOUT', 'ERRlog'] });
  assert.equal((await get('/api/fp-lockout')).status, 504);
  assert.equal((await get('/api/edid/lockout')).status, 504);
  assert.equal((await (await get('/api/errors')).json()).timedOut, true);
});

test('a late answer does not confirm the next command', { timeout: 15000 }, async (t) => {
  const { commandQueue } = await setup(t, {
    delays: { SLOW: 150 },
    silent: ['SETVIDEOROUTE 1 2'],
  });
  await commandQueue.execute('UPTIME');
  assert.equal((await commandQueue.executeDetailed('SLOW')).timedOut, true);
  const next = await commandQueue.executeDetailed('SETVIDEOROUTE 1 2');
  assert.equal(next.timedOut, true);
});
