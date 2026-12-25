const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('events');

const DeviceCapabilitiesService = require('../server/ctp/device-capabilities');

const VERSION = 'DM-MD8x8 Cntrl Eng [v4.102.352400074 (Sep 23 2019), #00FFC818]';
const CARDS = [
  '  1: DMC-4K-HD HDMI 4K Input Card [v1.2911.00108, #00EB3249] Stream:b0.0',
  ' 17: DMC-4K-HD HDMI 4K Output Card [v1.2911.00108, #00EB3251] Stream:c0.0',
].join('\n');

function setup() {
  const connection = Object.assign(new EventEmitter(), {
    connected: true,
    transport: 'ctp',
    host: '10.0.0.8',
    port: 41795,
    promptPattern: 'DM-MD8x8>',
  });
  const batches = [];
  const queue = {
    executeBatch: async (commands) => {
      batches.push(commands);
      return [VERSION, CARDS];
    },
  };
  return { connection, batches, service: new DeviceCapabilitiesService(queue, connection) };
}

test('capabilities are read once and shared by simultaneous and later callers', async () => {
  const { batches, service } = setup();
  const [first, second] = await Promise.all([service.get(), service.get()]);
  assert.equal(first.model, 'DM-MD8x8');
  assert.equal(second, first);
  assert.equal(await service.get(), first);
  assert.deepEqual(batches, [['VER', 'CARDS']]);
});

test('a disconnect forgets the capabilities', async () => {
  const { connection, service } = setup();
  await service.get();
  connection.emit('disconnected');
  assert.equal(service.getCached(), null);
});

test('a read interrupted by a disconnect is refused and not kept', async () => {
  const { connection, service } = setup();
  const read = service.get();
  connection.emit('disconnected');
  await assert.rejects(read, (err) => err.status === 503);
  assert.equal(service.getCached(), null);
});
