const net = require('net');

// A stand-in switcher on loopback that speaks just enough of the CTP console:
// it prints a prompt, echoes each command, answers it and prompts again.
// `delays` holds back the answer to a command, `silent` lists commands it never
// answers and `drops` lists commands that make it close the connection.
async function startFakeSwitcher({ size = 8, delays = {}, silent = [], drops = [], replies = {} } = {}) {
  const prompt = `DM-MD${size}x${size}>`;
  const answers = {
    VER: `DM-MD${size}x${size} Cntrl Eng [v4.102.352400074 (Sep 23 2019), #00FFC818]`,
    CARDS: [
      '  1: DMC-4K-HD HDMI 4K Input Card [v1.2911.00108, #00EB3249] Stream:b0.0',
      ' 17: DMC-HDO HDMI Output Card Stream:c0.0',
      ' 18: DMC-HDO HDMI Output Card Stream:c0.1',
    ].join('\r\n'),
    ...replies,
  };
  const received = [];
  const sockets = new Set();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    socket.write(`\r\n${prompt}`);
    // One command at a time: the next one is echoed once the previous is done.
    let working = Promise.resolve();
    socket.on('data', (data) => {
      const command = data.toString().trim();
      received.push(command);
      working = working.then(async () => {
        if (socket.destroyed) return;
        if (drops.includes(command)) return void socket.destroy();
        socket.write(`${command}\r\n`);
        if (silent.includes(command)) return;
        if (delays[command]) await new Promise((resolve) => setTimeout(resolve, delays[command]));
        if (!socket.destroyed) socket.write(`${answers[command] ?? 'OK'}\r\n${prompt}`);
      });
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
