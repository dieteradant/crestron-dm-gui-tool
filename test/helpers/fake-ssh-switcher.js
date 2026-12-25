const crypto = require('crypto');
const { Server } = require('ssh2');

// A stand-in switcher that offers its console over SSH. `logins` lists the
// passwords it was sent.
async function startFakeSshSwitcher({ port = 0 } = {}) {
  const prompt = 'DM-MD8x8>';
  const logins = [];
  const clients = new Set();
  // Not ssh2's own generator: now and then it writes a key it cannot read back.
  const { privateKey: hostKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    privateKeyEncoding: { type: 'sec1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  const server = new Server({ hostKeys: [hostKey] }, (client) => {
    clients.add(client);
    client.on('error', () => {});
    client.on('close', () => clients.delete(client));
    client.on('authentication', (ctx) => {
      if (ctx.method !== 'password') return ctx.reject(['password']);
      logins.push(ctx.password);
      ctx.accept();
    });
    client.on('session', (accept) => {
      const session = accept();
      session.on('pty', (acceptPty) => acceptPty?.());
      session.on('shell', (acceptShell) => acceptShell().write(`\r\n${prompt}`));
    });
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

  return {
    port: server.address().port,
    logins,
    close() {
      for (const client of clients) client.end();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

module.exports = startFakeSshSwitcher;
