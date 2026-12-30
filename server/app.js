const express = require('express');
const path = require('path');

const { asyncHandler, apiErrorMiddleware, httpError } = require('./http');
const connectionStatePayload = require('./connection-state');
const { normalizeConnectionConfig } = require('./ctp/connection-config');
const { isAllowedOrigin } = require('./origin');
const createRoutingRouter = require('./routes/routing');
const createStatusRouter = require('./routes/status');
const createSystemRouter = require('./routes/system');
const createNetworkRouter = require('./routes/network');

// Builds the Express app from injected dependencies so the API can be
// exercised in tests with fake connection/queue/capabilities services.
function createApp({ connection, commandQueue, deviceCapabilities, allowedOrigins = [] }) {
  const app = express();

  app.use('/api', (req, res, next) => {
    if (isAllowedOrigin(req, allowedOrigins)) return next();
    next(httpError(403, `Requests from ${req.headers.origin} are not allowed. If this app is opened through that address, add it to ALLOWED_ORIGINS.`));
  });
  app.use(express.json());
  // Serve only the three browser assets, including on isolated AV networks.
  app.get('/vendor/xterm.js', (req, res) => res.sendFile(require.resolve('@xterm/xterm')));
  app.get('/vendor/xterm.css', (req, res) => res.sendFile(require.resolve('@xterm/xterm/css/xterm.css')));
  app.get('/vendor/addon-fit.js', (req, res) => res.sendFile(require.resolve('@xterm/addon-fit')));
  app.use(express.static(path.join(__dirname, '..', 'client')));

  app.use('/api', createRoutingRouter(commandQueue, deviceCapabilities));
  app.use('/api', createStatusRouter(commandQueue, deviceCapabilities));
  app.use('/api', createSystemRouter(commandQueue));
  app.use('/api', createNetworkRouter(commandQueue));

  app.get('/api/capabilities', asyncHandler(async (req, res) => {
    res.json(await deviceCapabilities.get());
  }));

  app.get('/api/connection', (req, res) => {
    res.json(connectionStatePayload(connection));
  });

  // Connect to a different switcher
  app.post('/api/connection', asyncHandler(async (req, res) => {
    const { host, transport, port, password } = req.body || {};
    if (typeof host !== 'string' || !host.trim()) throw httpError(400, 'host required');
    if (transport !== undefined && (typeof transport !== 'string' || !['ssh', 'ctp'].includes(transport.toLowerCase()))) {
      throw httpError(400, 'transport must be ssh or ctp');
    }
    if (port != null && port !== '' && (!['number', 'string'].includes(typeof port) || !/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)) {
      throw httpError(400, 'port must be an integer between 1 and 65535');
    }
    if (password !== undefined && (typeof password !== 'string' || /[\r\n]/.test(password))) {
      throw httpError(400, 'password must be a single line');
    }
    const nextConfig = normalizeConnectionConfig(req.body, {
      host: connection.host,
      transport: connection.transport,
      port: connection.port,
      username: connection.username,
      password: connection.password,
    });

    if (nextConfig.transport === 'ssh' && !nextConfig.username) {
      throw httpError(400, 'username required for SSH');
    }

    console.log(`[Server] Reconnecting via ${nextConfig.transport.toUpperCase()} to ${nextConfig.host}:${nextConfig.port}`);
    deviceCapabilities.invalidate();
    connection.reconnectTo(nextConfig);
    res.json({
      success: true,
      configured: true,
      host: nextConfig.host,
      port: nextConfig.port,
      transport: nextConfig.transport,
      username: nextConfig.username || '',
      hasPassword: Boolean(nextConfig.password),
    });
  }));

  // Accept a switcher's new SSH host key after it was replaced or reset
  app.post('/api/connection/trust-host-key', (req, res) => {
    const { fingerprint } = req.body || {};
    if (!fingerprint) throw httpError(400, 'fingerprint required');
    if (!connection.trustHostKey(fingerprint)) {
      throw httpError(409, 'The switcher no longer waits for this key to be accepted. Check the current one.');
    }
    res.json(connectionStatePayload(connection));
  });

  // Raw command endpoint for the active console transport
  app.post('/api/command', asyncHandler(async (req, res) => {
    const { command, timeout } = req.body || {};
    if (!command) throw httpError(400, 'command required');
    const parsedTimeout = Number(timeout) > 0 ? Number(timeout) : 10000;
    res.json(await commandQueue.executeDetailed(command, parsedTimeout));
  }));

  app.use(apiErrorMiddleware);
  return app;
}

module.exports = createApp;
