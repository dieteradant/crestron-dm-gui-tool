const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');

const SwitcherConnection = require('../server/ctp/connection');
const { HostKeyStore } = require('../server/ctp/host-keys');
const startFakeSshSwitcher = require('./helpers/fake-ssh-switcher');

function temporaryFile(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'host-keys-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return path.join(directory, 'known.json');
}

function connectionTo(t, port, file) {
  const connection = new SwitcherConnection(
    { host: '127.0.0.1', port, transport: 'ssh', username: 'admin', password: 'test-only' },
    undefined,
    { hostKeys: new HostKeyStore(file) },
  );
  t.after(() => connection.destroy());
  return connection;
}

async function connect(connection) {
  const connected = once(connection, 'connected');
  connection.connect();
  await connected;
}

function quiet(t) {
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
}

// A known switcher whose address is now answered by a device with another key.
async function setupImpostor(t) {
  quiet(t);
  const file = temporaryFile(t);
  const original = await startFakeSshSwitcher();
  const first = connectionTo(t, original.port, file);
  await connect(first);
  first.destroy();
  await original.close();

  const impostor = await startFakeSshSwitcher({ port: original.port });
  t.after(() => impostor.close());
  const connection = connectionTo(t, original.port, file);
  const refused = once(connection, 'host-key-changed');
  connection.connect();
  await refused;
  return { file, impostor, connection };
}

test('a switcher is trusted on first contact and recognised after a restart', { timeout: 10000 }, async (t) => {
  quiet(t);
  const file = temporaryFile(t);
  const switcher = await startFakeSshSwitcher();
  t.after(() => switcher.close());

  const first = connectionTo(t, switcher.port, file);
  await connect(first);
  first.destroy();
  assert.match(new HostKeyStore(file).get('127.0.0.1', switcher.port), /^SHA256:/);

  const second = connectionTo(t, switcher.port, file);
  await connect(second);
  assert.equal(second.hostKeyProblem, null);
  assert.equal(switcher.logins.length, 2);
});

test('a changed key is refused before the password is sent, and not retried', { timeout: 10000 }, async (t) => {
  const { impostor, connection } = await setupImpostor(t);

  // Longer than the first reconnect delay.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(connection.connected, false);
  assert.equal(connection._reconnectTimer, null);
  assert.deepEqual(impostor.logins, []);
  assert.notEqual(connection.hostKeyProblem.expected, connection.hostKeyProblem.received);
});

test('only the key that was shown can be accepted, and it is remembered', { timeout: 10000 }, async (t) => {
  const { file, impostor, connection } = await setupImpostor(t);
  const { expected, received } = connection.hostKeyProblem;

  assert.equal(connection.trustHostKey(expected), false);
  assert.deepEqual(impostor.logins, []);

  const connected = once(connection, 'connected');
  assert.equal(connection.trustHostKey(received), true);
  await connected;
  assert.equal(connection.hostKeyProblem, null);
  assert.equal(connection.trustHostKey(received), false);
  assert.equal(new HostKeyStore(file).get('127.0.0.1', impostor.port), received);
});

test('a damaged key file is reported instead of trusting everyone again', (t) => {
  const file = temporaryFile(t);
  for (const content of ['{"a:22": "SHA', '[]', '{"a:22": 5}', 'null']) {
    fs.writeFileSync(file, content);
    assert.throws(() => new HostKeyStore(file), /damaged/);
  }
});

test('keys are kept per address and port, whatever the case of the name', () => {
  const store = new HostKeyStore();
  store.set('Switcher.local', 22, 'SHA256:a');
  assert.equal(store.get('switcher.LOCAL', 22), 'SHA256:a');
  assert.equal(store.get('switcher.local', 2222), null);
});

test('SSH authentication refusal stops automatic login attempts', { timeout: 5000 }, async t => {
  quiet(t);
  const switcher = await startFakeSshSwitcher({ rejectLogin: true });
  t.after(() => switcher.close());
  const connection = connectionTo(t, switcher.port, temporaryFile(t));
  const failed = once(connection, 'auth-problem');
  connection.connect();
  await failed;
  assert.equal(connection.authProblem, 'SSH login failed');
  assert.equal(connection._shouldReconnect, false);
  assert.equal(switcher.logins.length, 1);
});
