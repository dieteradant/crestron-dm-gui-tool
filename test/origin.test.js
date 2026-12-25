const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const WebSocket = require('ws');

const startFakeSwitcher = require('./helpers/fake-switcher');

// Runs the real server against a stand-in switcher, so this also covers the
// wiring in server/index.js.
async function startServer(t, allowedOrigins = '') {
  const switcher = await startFakeSwitcher();
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    cwd: os.tmpdir(),
    env: {
      ...process.env,
      SERVER_PORT: '0',
      SWITCHER_HOST: '127.0.0.1',
      SWITCHER_PORT: String(switcher.port),
      SWITCHER_TRANSPORT: 'ctp',
      ALLOWED_ORIGINS: allowedOrigins,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    child.kill();
    await switcher.close();
  });

  const port = await new Promise((resolve, reject) => {
    let output = '';
    let found;
    child.on('exit', () => reject(new Error(`server stopped early: ${output}`)));
    child.stdout.on('data', (data) => {
      output += data;
      found ??= output.match(/localhost:(\d+)/)?.[1];
      if (found && output.includes('CTP connected')) resolve(found);
    });
  });
  return { host: `127.0.0.1:${port}`, switcher };
}

function clearErrors(host, origin) {
  return fetch(`http://${host}/api/errors/clear`, {
    method: 'POST',
    headers: origin ? { origin } : {},
  });
}

function openSocket(host, origin) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://${host}/ws`, origin ? { origin } : {});
    ws.on('open', () => { ws.close(); resolve('open'); });
    ws.on('unexpected-response', (_req, res) => { res.resume(); resolve(res.statusCode); });
    ws.on('error', () => {});
  });
}

test('pages of other websites cannot reach the API or the terminal', { timeout: 15000 }, async (t) => {
  const { host, switcher } = await startServer(t);

  for (const origin of ['https://evil.example', 'http://127.0.0.1:1', 'null']) {
    const res = await clearErrors(host, origin);
    assert.equal(res.status, 403, origin);
    assert.match((await res.json()).error, /ALLOWED_ORIGINS/);
    assert.equal(await openSocket(host, origin), 401, origin);
  }
  assert.deepEqual(switcher.received, []);
});

test('the own page and clients that are not browsers keep working', { timeout: 15000 }, async (t) => {
  const { host } = await startServer(t);

  for (const origin of [`http://${host}`, undefined]) {
    assert.equal((await clearErrors(host, origin)).status, 200);
    assert.equal(await openSocket(host, origin), 'open');
  }
});

test('ALLOWED_ORIGINS admits the listed addresses and nothing else', { timeout: 15000 }, async (t) => {
  const { host } = await startServer(t, 'https://av.example/, https://other.example');

  assert.equal((await clearErrors(host, 'https://av.example')).status, 200);
  assert.equal(await openSocket(host, 'https://other.example'), 'open');
  assert.equal((await clearErrors(host, 'https://evil.example')).status, 403);
});
