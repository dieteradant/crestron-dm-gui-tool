const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('events');

const SwitcherConnection = require('../server/ctp/connection');
const CommandQueue = require('../server/ctp/command-queue');
const DeviceCapabilitiesService = require('../server/ctp/device-capabilities');
const startFakeSwitcher = require('./helpers/fake-switcher');

// Connects to a 16x16 that is slow to answer `slowCommand`, with an 8x8 ready
// to switch to.
async function setup(t, slowCommand) {
  t.mock.method(console, 'log', () => {});
  const large = await startFakeSwitcher({ size: 16, delays: { [slowCommand]: 1000 } });
  const small = await startFakeSwitcher({ size: 8 });
  const connection = new SwitcherConnection({ host: '127.0.0.1', port: large.port });
  const queue = new CommandQueue(connection, { flushDelayMs: 10 });
  const capabilities = new DeviceCapabilitiesService(queue, connection);
  t.after(async () => {
    connection.destroy();
    await Promise.all([large.close(), small.close()]);
  });

  const connected = once(connection, 'connected');
  connection.connect();
  await connected;

  return {
    large,
    small,
    connection,
    queue,
    capabilities,
    async switchToSmall() {
      const reconnected = once(connection, 'connected');
      connection.reconnectTo({ host: '127.0.0.1', port: small.port });
      await reconnected;
    },
  };
}

async function waitUntil(condition) {
  while (!condition()) await new Promise((resolve) => setTimeout(resolve, 5));
}

test('capabilities of the previous switcher never end up on the next one', { timeout: 10000 }, async (t) => {
  const { large, capabilities, switchToSmall } = await setup(t, 'CARDS');

  const stale = assert.rejects(capabilities.get(), (err) => err.status === 503);
  await waitUntil(() => large.received.includes('CARDS'));
  await switchToSmall();
  await stale;

  assert.equal(capabilities.getCached(), null);
  const current = await capabilities.get();
  assert.equal(current.model, 'DM-MD8x8');
  assert.equal(current.inputCount, 8);
});

test('commands meant for the previous switcher are refused, not sent to the next one', { timeout: 10000 }, async (t) => {
  const { large, small, queue, switchToSmall } = await setup(t, 'VER');

  const outcomes = Promise.allSettled([queue.execute('VER'), queue.execute('SETVIDEOROUTE 1 2')]);
  await waitUntil(() => large.received.includes('VER'));
  await switchToSmall();

  for (const outcome of await outcomes) {
    assert.equal(outcome.status, 'rejected');
    assert.equal(outcome.reason.status, 503);
  }
  await queue.execute('UPTIME');
  assert.deepEqual(small.received, ['UPTIME']);
});

test('switching devices reports the old connection as closed', { timeout: 10000 }, async (t) => {
  const { connection, switchToSmall } = await setup(t, 'VER');
  let disconnects = 0;
  connection.on('disconnected', () => { disconnects += 1; });
  await switchToSmall();
  assert.equal(disconnects, 1);
});
