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
  ['/api/route/video', { input: 1, output: 2 }, 'SETVIDEOROUTE 1 18'],
  ['/api/route/avu', { input: 1, output: 2 }, 'SETAVUROUTE 1 18'],
  ['/api/edid/copy-tx', { source: 2, destination: 1 }, 'COPYTXEDID 18 0 1 0 2'],
  ['/api/edid/force', { port: 1 }, 'FORCESENTEDId 1 0'],
  ['/api/edid/force-default', { port: 1 }, 'FORCEDEFAULTEDID 1 0 0'],
  ['/api/edid/lockout', { state: 'ON' }, 'SETEDIDLOCKOUT ON'],
  ['/api/errors/clear', {}, 'CLEARerr'],
  ['/api/fp-lockout', { state: 'ON' }, 'SETFPLOCKOUT ON'],
];

async function setup(t, switcherOptions) {
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  const switcher = await startFakeSwitcher(switcherOptions);
  const connection = new SwitcherConnection({ host: '127.0.0.1', port: switcher.port });
  const commandQueue = new CommandQueue(connection, { flushDelayMs: 10, maxTimeoutMs: 100, drainMs: 100 });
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
    switcher,
    get: (path) => fetch(base + path),
    post: (path, body) => fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  };
}

for (const [path, body, command] of CHANGES) {
  test(`${path} does not report success without a reply`, { timeout: 5000 }, async (t) => {
    const { post } = await setup(t, { silent: [command] });
    const res = await post(path, body);
    assert.equal(res.status, 504);
    assert.match((await res.json()).error, /did not confirm/);
  });
}

test('a change cut off by a dropped connection is not reported as done', { timeout: 15000 }, async (t) => {
  const { post } = await setup(t, { drops: ['SETVIDEOROUTE 1 18'] });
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
    silent: ['SETVIDEOROUTE 1 18'],
  });
  await commandQueue.execute('UPTIME');
  assert.equal((await commandQueue.executeDetailed('SLOW')).timedOut, true);
  const next = await commandQueue.executeDetailed('SETVIDEOROUTE 1 18');
  assert.equal(next.timedOut, true);
});

test('explicit refusals and usage replies are errors, including on reboot', async (t) => {
  const { post } = await setup(t, { replies: {
    'SETVIDEOROUTE 1 18': 'Bad or Incomplete Command (SETVIDEOROUTE)',
    'SETAVUROUTE 1 18': 'Invalid Number of paramaters',
    'SETEDIDLOCKOUT ON': 'SETEDIDLOCKOUT  inputSlotId ON | OFF',
    REBOOT: 'Access denied',
  } });
  for (const [path, body] of [CHANGES[0], CHANGES[1], CHANGES[5], ['/api/system/reboot', { confirm: true }]]) {
    const res = await post(path, body);
    assert.equal(res.status, 422, path);
    assert.match((await res.json()).error, /Switcher refused/);
  }
});

test('routes and EDID use the actual card slots even on a cold cache', async (t) => {
  const { post, get, switcher } = await setup(t);
  assert.equal((await post('/api/route/video', { input: 1, output: 2 })).status, 200);
  assert.equal((await get('/api/edid/output/2')).status, 200);
  assert.equal((await get('/api/edid/lockout?port=1')).status, 200);
  assert.equal((await post('/api/route/video', { input: 3, output: 2 })).status, 400);
  assert.equal((await get('/api/edid/output/3')).status, 400);
  assert.equal((await post('/api/system/reboot', { confirm: 'false' })).status, 400);
  assert.deepEqual(switcher.received, ['VER', 'CARDS', 'SETVIDEOROUTE 1 18', 'EDIDOUTPUTinfo 18 0', 'GETEDIDLOCKOUT 1']);
});

test('a partial card inventory cannot authorize a route', async t => {
  const { post, switcher } = await setup(t, { silent: ['CARDS'] });
  const result = await post('/api/route/video', { input: 1, output: 2 });
  assert.equal(result.status, 504);
  assert.deepEqual(switcher.received, ['VER', 'CARDS']);
});
