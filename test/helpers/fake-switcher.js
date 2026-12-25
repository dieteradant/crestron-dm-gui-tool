const net = require('net');

// A stand-in switcher on loopback that speaks just enough of the CTP console:
// it prints a prompt, echoes each command, answers it and prompts again.
async function startFakeSwitcher({ size = 8, delays = {} } = {}) {
  const prompt = `DM-MD${size}x${size}>`;
  const answers = {
    VER: `DM-MD${size}x${size} Cntrl Eng [v4.102.352400074 (Sep 23 2019), #00FFC818]`,
    CARDS: '  1: DMC-4K-HD HDMI 4K Input Card [v1.2911.00108, #00EB3249] Stream:b0.0',
  };
  const received = [];
  const sockets = new Set();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    socket.write(`\r\n${prompt}`);
    socket.on('data', (data) => {
      const command = data.toString().trim();
      received.push(command);
      setTimeout(() => {
        if (!socket.destroyed) socket.write(`${command}\r\n${answers[command] ?? 'OK'}\r\n${prompt}`);
      }, delays[command] ?? 0);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    port: server.address().port,
    received,
    close() {
      for (const socket of sockets) socket.destroy();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

module.exports = startFakeSwitcher;
