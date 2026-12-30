require('dotenv').config();

const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');

const SwitcherConnection = require('./ctp/connection');
const { normalizeConnectionConfig, normalizeTransport } = require('./ctp/connection-config');
const { HostKeyStore } = require('./ctp/host-keys');
const CommandQueue = require('./ctp/command-queue');
const DeviceCapabilitiesService = require('./ctp/device-capabilities');
const WSHandler = require('./ws/handler');
const createApp = require('./app');
const { parseAllowedOrigins, isAllowedOrigin } = require('./origin');

const DEFAULT_SERVER_PORT = 3000;

function parsePort(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

const SERVER_PORT = parsePort(process.env.SERVER_PORT, DEFAULT_SERVER_PORT);
const allowedOrigins = parseAllowedOrigins(process.env.ALLOWED_ORIGINS);
const initialConnectionConfig = normalizeConnectionConfig({
  host: process.env.SWITCHER_HOST,
  port: process.env.SWITCHER_PORT,
  transport: process.env.SWITCHER_TRANSPORT,
  username: process.env.SWITCHER_USERNAME,
  password: normalizeTransport(process.env.SWITCHER_TRANSPORT) === 'ssh'
    ? process.env.SWITCHER_PASSWORD : process.env.SWITCHER_CTP_PASSWORD,
});

// --- Switcher Connection ---
const hostKeys = new HostKeyStore(process.env.KNOWN_HOSTS_FILE || path.join(__dirname, '..', '.known-hosts.json'));
const switcherConnection = new SwitcherConnection(initialConnectionConfig, undefined, { hostKeys });
const commandQueue = new CommandQueue(switcherConnection);
const deviceCapabilities = new DeviceCapabilitiesService(commandQueue, switcherConnection);

switcherConnection.on('connected', () => {
  console.log(`[Server] ${switcherConnection.transport.toUpperCase()} connected to ${switcherConnection.host}:${switcherConnection.port}`);
});

switcherConnection.on('disconnected', () => {
  console.log('[Server] Switcher disconnected');
});

if (switcherConnection.isConfigured) {
  switcherConnection.connect();
}

// --- HTTP + WebSocket Server ---
const app = createApp({
  connection: switcherConnection,
  commandQueue,
  deviceCapabilities,
  allowedOrigins,
});
const server = http.createServer(app);
const wss = new WebSocketServer({
  server,
  path: '/ws',
  verifyClient: ({ req }) => isAllowedOrigin(req, allowedOrigins),
});
new WSHandler(wss, switcherConnection, commandQueue);

server.listen(SERVER_PORT, process.env.SERVER_HOST || undefined, () => {
  const address = server.address();
  const listenPort = typeof address === 'object' && address ? address.port : SERVER_PORT;

  console.log(`[Server] GUI running at http://localhost:${listenPort}`);
  if (switcherConnection.isConfigured) {
    console.log(`[Server] Attempting ${switcherConnection.transport.toUpperCase()} connection to ${switcherConnection.host}:${switcherConnection.port}`);
  } else {
    console.log('[Server] No switcher configured. Set SWITCHER_HOST or use the Connect button in the UI.');
  }
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n[Server] Shutting down...');
  switcherConnection.destroy();
  server.close();
  process.exit(0);
});
