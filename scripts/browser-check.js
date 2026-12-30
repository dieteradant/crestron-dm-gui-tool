// Real browser, HTTP, WebSocket and console transports. Both switchers are local.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const startCtp = require('../test/helpers/fake-switcher');
const startSsh = require('../test/helpers/fake-ssh-switcher');

async function launchApp(t, directory, options) {
  const child = spawn(process.execPath, [path.resolve(__dirname, '../server/index.js')], {
    cwd: directory,
    env: {
      ...process.env,
      SERVER_HOST: '127.0.0.1',
      SERVER_PORT: '0',
      SWITCHER_HOST: '127.0.0.1',
      SWITCHER_CTP_PASSWORD: '',
      SWITCHER_PASSWORD: '',
      KNOWN_HOSTS_FILE: path.join(directory, 'keys.json'),
      ...options,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode) return;
    const stopped = once(child, 'exit');
    child.kill('SIGINT');
    await stopped;
  };
  t.after(stop);
  return new Promise((resolve, reject) => {
    child.once('exit', () => reject(new Error('Server exited before it started listening')));
    child.stdout.on('data', chunk => {
      const port = chunk.toString().match(/localhost:(\d+)/)?.[1];
      if (port) resolve({ url: `http://127.0.0.1:${port}`, stop });
    });
  });
}

test('switching consoles ignores stale routes and remembers SSH after restart', { timeout: 30000 }, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-browser-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const ctp = await startCtp({ replies: {
    DUMPDMROUTEInfo: 'Routing Information for Output Card at Slot 18\r\nVideo Routed From Input Card at slot 1',
  } });
  t.after(() => ctp.close());
  const ssh = await startSsh({ size: 16 });
  t.after(() => ssh.close());
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  const app = await launchApp(t, directory, { SWITCHER_TRANSPORT: 'ctp', SWITCHER_PORT: String(ctp.port) });
  await page.goto(app.url);
  await page.waitForSelector('.matrix-cell.active[data-out="2"]');
  assert.equal(await page.locator('.matrix-cell').count(), 64);

  // The fake replies OK without changing its routes. The UI must check.
  await page.click('.matrix-cell[data-in="1"][data-out="1"]');
  await page.getByText('Could not verify', { exact: false }).waitFor();
  await page.click('#conn-settings-btn');
  await page.selectOption('#conn-transport', 'ssh');
  await page.waitForResponse(response => response.url().endsWith('/api/connection'));
  assert.equal(await page.inputValue('#conn-transport'), 'ssh');
  assert.equal(await page.inputValue('#conn-port'), '');
  const password = randomUUID();
  await page.fill('#conn-port', String(ssh.port));
  await page.fill('#conn-username', 'tester');
  await page.fill('#conn-password', password);

  // Hold a complete 8x8 response in transit until the 16x16 is visible.
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  let ready;
  const fetched = new Promise(resolve => { ready = resolve; });
  await page.route('**/api/routes', async route => {
    const response = await route.fetch();
    ready();
    await delayed;
    await route.fulfill({ response });
  }, { times: 1 });
  await page.click('#route-refresh');
  await fetched;
  await page.click('#conn-go');
  await page.waitForSelector('.matrix-cell.active[data-out="1"]');
  const stale = page.waitForResponse(response => response.url().endsWith('/api/routes'));
  release();
  await (await stale).finished();
  await page.waitForTimeout(100);
  assert.equal(await page.locator('.matrix-cell').count(), 256);
  assert.equal(await page.locator('.matrix-cell.active').getAttribute('data-out'), '1');
  assert.equal(await page.inputValue('#conn-password'), '');

  await page.click('#tab-terminal');
  await page.locator('.xterm textarea').focus();
  await page.keyboard.type('UPTIME');
  await page.keyboard.press('Enter');
  await page.locator('.xterm-rows').getByText('DM-MD16x16>', { exact: false }).first().waitFor();
  const keys = fs.readFileSync(path.join(directory, 'keys.json'), 'utf8');
  await page.goto('about:blank');
  await app.stop();
  const restarted = await launchApp(t, directory, {
    SWITCHER_TRANSPORT: 'ssh', SWITCHER_PORT: String(ssh.port), SWITCHER_USERNAME: 'tester', SWITCHER_PASSWORD: password,
  });
  await page.goto(restarted.url);
  await page.waitForSelector('.matrix-cell.active');
  assert.equal(await page.isVisible('#host-key-alert'), false);
  assert.equal(ssh.logins.length, 2);
  assert.equal(fs.readFileSync(path.join(directory, 'keys.json'), 'utf8'), keys);
  assert.deepEqual(errors, []);
});
