const crypto = require('crypto');
const { Server } = require('ssh2');

// A stand-in switcher that offers its console over SSH. `logins` lists the
// passwords it was sent.
async function startFakeSshSwitcher({ port = 0, rejectLogin = false, size = 8 } = {}) {
  const prompt = `DM-MD${size}x${size}>`;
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
      if (rejectLogin) return ctx.reject(['password']);
      ctx.accept();
    });
    client.on('session', (accept) => {
      const session = accept();
      session.on('pty', (acceptPty) => acceptPty?.());
      session.on('shell', (acceptShell) => {
        const stream = acceptShell();
        stream.write(`\r\n${prompt}`);
        let buffer = '';
        stream.on('data', data => {
          const lines = (buffer + data).split(/[\r\n]+/);
          buffer = lines.pop();
          for (const command of lines.filter(Boolean)) {
            const replies = {
              VER: `DM-MD${size}x${size} Cntrl Eng [v1.603, #01234567]`,
              CARDS: '1: DMC-HD Input Card Stream:b0.0\r\n17: DMC-HD Output Card Stream:c0.0',
              DUMPDMROUTEInfo: 'Routing Information for Output Card at Slot 17\r\nVideo Routed From Input Card at slot 1',
            };
            stream.write(`${command}\r\n${replies[command] || 'OK'}\r\n${prompt}`);
          }
        });
      });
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
