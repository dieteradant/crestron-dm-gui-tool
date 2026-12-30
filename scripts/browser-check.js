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

async function checkGridFits(page) {
  for (const selector of ['html', '#nav-tabs', '.matrix-wrapper']) {
    const overflow = await page.locator(selector).evaluate(el => el.scrollWidth - el.clientWidth);
    assert.ok(overflow <= 1, selector + ' should fit horizontally');
  }
  const clipped = await page.locator('.matrix-wrapper').evaluate(el => el.scrollHeight - el.clientHeight);
  assert.ok(clipped <= 1, 'last input should be fully visible');
}

test('first connection, phone layout, keyboard routing and cancelling reboot', { timeout: 30000 }, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-ui-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const ctp = await startCtp({ replies: {
    DUMPDMROUTEInfo: 'Routing Information for Output Card at Slot 18\r\nVideo Routed From Input Card at slot 1',
  } });
  t.after(() => ctp.close());
  const app = await launchApp(t, directory, { SWITCHER_HOST: '', SWITCHER_TRANSPORT: 'ctp' });
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.goto(app.url);
  await page.waitForSelector('#conn-host:focus');
  assert.equal(await page.isVisible('#nav-tabs'), false);
  await page.click('#conn-go');
  assert.equal(await page.isVisible('#conn-error'), true);
  await page.fill('#conn-host', '127.0.0.1');
  await page.keyboard.press('Tab');
  assert.equal(await page.isVisible('#conn-transport:focus'), true);
  await page.fill('#conn-port', String(ctp.port));
  await page.click('#conn-go');
  await page.waitForSelector('.matrix-cell.active');
  await checkGridFits(page);
  assert.equal(await page.locator('.output-summary tbody tr').count(), 8);
  assert.equal(await page.textContent('.output-summary [data-out="2"] .selected'), 'IN 1');
  await page.click('[data-mode="av"]');
  assert.equal(await page.locator('.output-summary [data-out="2"] .selected').count(), 2);
  assert.equal(await page.locator('.matrix-cell.active').count(), 0);
  await page.click('[data-mode="video"]');
  await page.click('#route-density');
  assert.equal(await page.getAttribute('#route-density', 'aria-pressed'), 'true');
  await page.click('#route-raw-toggle');
  assert.match(await page.textContent('#route-raw'), /Slot 18/);
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#route-raw'), false);

  await page.focus('.matrix-cell[tabindex="0"]');
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('.output-summary .is-highlight[data-out="2"]');
  await page.keyboard.press('Enter');
  const confirmation = page.getByText('Routed IN 1', { exact: false });
  await confirmation.waitFor();
  assert.equal(await page.getAttribute('.matrix-cell:focus', 'data-out'), '2');
  assert.equal(await page.locator('.matrix-cell[tabindex="0"]').count(), 1);
  await confirmation.click();
  await page.click('#tab-system');
  await page.click('#reboot-btn');
  await page.waitForSelector('#reboot-cancel:focus');
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog', { state: 'detached' });
  assert.ok(!ctp.received.some(command => /reboot/i.test(command)));
  assert.deepEqual(errors, []);
  await page.close();
  await app.stop();
});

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
  await page.fill('#conn-host', 'discard.invalid');
  await page.keyboard.press('Escape');
  await page.click('#conn-settings-btn');
  assert.equal(await page.inputValue('#conn-host'), '127.0.0.1');
  await page.click('#conn-settings-btn');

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
  await page.click('#conn-settings-btn');
  await page.selectOption('#conn-transport', 'ssh');
  await page.waitForResponse(response => response.url().endsWith('/api/connection'));
  assert.equal(await page.inputValue('#conn-transport'), 'ssh');
  assert.equal(await page.inputValue('#conn-port'), '');
  const password = randomUUID();
  await page.fill('#conn-port', String(ssh.port));
  await page.fill('#conn-username', 'tester');
  await page.fill('#conn-password', password);

  await page.click('#conn-go');
  await page.waitForSelector('.matrix-cell.active[data-out="1"]');
  const stale = page.waitForResponse(response => response.url().endsWith('/api/routes'));
  release();
  await (await stale).finished();
  await page.waitForTimeout(100);
  assert.equal(await page.locator('.matrix-cell').count(), 256);
  await page.setViewportSize({ width: 1024, height: 768 });
  await checkGridFits(page);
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
  await page.close();
  await restarted.stop();
  assert.equal(ssh.logins.length, 2);
  assert.equal(fs.readFileSync(path.join(directory, 'keys.json'), 'utf8'), keys);
  assert.deepEqual(errors, []);
});
