const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const SwitcherConnection = require('../server/ctp/connection');
const CommandQueue = require('../server/ctp/command-queue');
const connectionState = require('../server/connection-state');

async function login(t, { password = '', reject = false } = {}) {
  const submitted = [];
  const server = net.createServer(socket => {
    socket.on('error', () => {});
    socket.write('Pass');
    setTimeout(() => socket.write('word? \r\nPassword? \r\nWarning:  another CTP port is open\r\n'), 10);
    socket.on('data', data => {
      submitted.push(data.toString().trim());
      // Include an echo to check that login data stays out of console events.
      socket.write(data);
      socket.write(reject ? '\r\nPassword? ' : '\r\nDM-MD8x8>');
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const connection = new SwitcherConnection({ host: '127.0.0.1', port: server.address().port, password });
  const queue = new CommandQueue(connection);
  const output = [];
  connection.on('data', chunk => output.push(chunk));
  t.after(() => {
    connection.destroy();
    server.close();
  });
  const event = once(connection, password && !reject ? 'connected' : 'auth-problem');
  connection.connect();
  await event;
  return { connection, queue, submitted, output };
}

test('split and repeated CTP prompts get one answer and no login traffic reaches the terminal', { timeout: 5000 }, async t => {
  const password = randomUUID();
  const { connection, submitted, output } = await login(t, { password });
  assert.equal(connection.connected, true);
  assert.deepEqual(submitted, [password]);
  assert.deepEqual(output, []);
  assert.equal(JSON.stringify(connectionState(connection)).includes(password), false);
});

test('a password prompt without credentials pauses reconnects', { timeout: 5000 }, async t => {
  const { connection, queue, submitted } = await login(t);
  assert.deepEqual(submitted, []);
  assert.match(connectionState(connection).authProblem, /password required/);
  await assert.rejects(queue.execute('VER'), { status: 503 });
});

test('a refused CTP password pauses reconnects until the user intervenes', { timeout: 5000 }, async t => {
  const { connection, submitted, output } = await login(t, { password: randomUUID(), reject: true });
  assert.equal(connection.connected, false);
  assert.equal(connection._shouldReconnect, false);
  assert.equal(submitted.length, 1);
  assert.deepEqual(output, []);
  assert.match(connectionState(connection).authProblem, /login failed/);
});
