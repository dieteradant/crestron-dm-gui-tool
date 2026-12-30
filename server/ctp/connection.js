const EventEmitter = require('events');
const RawSocketTransport = require('./transports/raw-socket');
const SshShellTransport = require('./transports/ssh-shell');
const { normalizeConnectionConfig } = require('./connection-config');
const { HostKeyStore } = require('./host-keys');

const PROMPT_PATTERN = /^([A-Za-z0-9][A-Za-z0-9-]+> ?)/m;
const TRANSPORTS = {
  ctp: RawSocketTransport,
  ssh: SshShellTransport,
};

class SwitcherConnection extends EventEmitter {
  constructor(hostOrConfig, port, { hostKeys = new HostKeyStore() } = {}) {
    super();
    this._hostKeys = hostKeys;
    // Set while the device answers with another SSH key than before.
    this.hostKeyProblem = null;
    this.authProblem = null;
    const config = typeof hostOrConfig === 'object'
      ? normalizeConnectionConfig(hostOrConfig)
      : normalizeConnectionConfig({ host: hostOrConfig, port });

    this.host = config.host;
    this.port = config.port;
    this.transport = config.transport;
    this.username = config.username;
    this.password = config.password;
    this.connected = false;
    this.promptPattern = null;
    this._reconnectDelay = 1000;
    this._reconnectTimer = null;
    this._shouldReconnect = true;
    this._buffer = '';
    this._transport = null;
  }

  get isConfigured() {
    if (!this.host) return false;
    if (this.transport === 'ssh') {
      return Boolean(this.username);
    }
    return true;
  }

  connect() {
    this._shouldReconnect = true;
    this.hostKeyProblem = null;
    this.authProblem = null;
    if (!this.isConfigured) return;
    this._createSocket();
  }

  reconnectTo(hostOrConfig, port) {
    const nextConfig = typeof hostOrConfig === 'object'
      ? normalizeConnectionConfig(hostOrConfig, this._currentConfig())
      : normalizeConnectionConfig({ host: hostOrConfig, port }, this._currentConfig());

    this.host = nextConfig.host;
    this.port = nextConfig.port;
    this.transport = nextConfig.transport;
    this.username = nextConfig.username;
    this.password = nextConfig.password;
    // Before anything else reacts: work meant for the previous device must
    // never reach the next one.
    this.emit('retarget');
    this.destroy();
    this.connect();
  }

  // Accepts the changed key of the current device. The caller names the key it
  // showed to the user, so a key that changed again since is not accepted.
  trustHostKey(received) {
    if (!this.hostKeyProblem || this.hostKeyProblem.received !== received) return false;
    this._hostKeys.set(this.host, this.port, received);
    console.log(`[Connection] Trusting the new host key of ${this.host}:${this.port}, ${received}`);
    this.destroy();
    this.connect();
    return true;
  }

  _createSocket() {
    if (!this.isConfigured) return;

    this._destroyTransport();
    this._buffer = '';
    this.promptPattern = null;

    const Transport = TRANSPORTS[this.transport] || RawSocketTransport;
    this._transport = new Transport({ ...this._currentConfig(), hostKeys: this._hostKeys });

    this._transport.on('ready', () => {
      console.log(`[Connection] ${this.transport.toUpperCase()} transport ready for ${this._displayTarget()}`);
      this._reconnectDelay = 1000;
      this._promptTimer = setTimeout(() => {
        this._authFailed('No console prompt received. Check the transport and login settings.');
      }, 15000);
    });

    let submitted = false;
    this._transport.on('data', (text) => {
      this._buffer += text;

      if (!this.promptPattern) {
        const match = this._buffer.match(PROMPT_PATTERN);
        if (!match) {
          if (this.transport === 'ctp' && /(?:^|[\r\n])Password[?:]/i.test(this._buffer)) {
            // The MD8x8 can print the question twice, in separate packets,
            // followed by a shared-console warning. Answer the banner once.
            clearTimeout(this._loginTimer);
            this._loginTimer = setTimeout(() => {
              if (submitted || !this.password || /[\r\n]/.test(this.password)) {
                this._authFailed(submitted ? 'CTP login failed' : 'CTP password required');
                return;
              }
              this._buffer = '';
              submitted = true;
              this.sendCommand(this.password);
            }, 150);
          }
          return;
        }
        // Never forward login traffic (including possible password echoes)
        // to the terminal or let the initial prompt finish a queued command.
        clearTimeout(this._loginTimer);
        clearTimeout(this._promptTimer);
        this.promptPattern = match[1].trimEnd();
        this._buffer = '';
        console.log(`[Connection] Detected prompt: "${this.promptPattern}"`);
        this.connected = true;
        this.emit('connected');
        return;
      }

      this.emit('data', text);

      if (this.promptPattern && this._buffer.includes(this.promptPattern)) {
        this.emit('prompt', this._buffer);
        this._buffer = '';
      }
    });

    this._transport.on('close', () => {
      clearTimeout(this._loginTimer);
      clearTimeout(this._promptTimer);
      if (submitted && !this.connected) {
        this._authFailed('CTP login failed');
        return;
      }
      const wasConnected = this.connected;
      this.connected = false;
      this.promptPattern = null;
      this._buffer = '';
      if (wasConnected) {
        console.log('[Connection] Connection closed');
        this.emit('disconnected');
      }
      this._scheduleReconnect();
    });

    this._transport.on('host-key-changed', (problem) => {
      // Trying again cannot help until someone accepts the new key.
      this._shouldReconnect = false;
      this.hostKeyProblem = problem;
      console.error(`[Connection] Refused ${this._displayTarget()}: its host key changed from ${problem.expected} to ${problem.received}`);
      this.emit('host-key-changed');
    });

    this._transport.on('error', (err) => {
      if (err.level === 'client-authentication') {
        this._authFailed('SSH login failed');
        return;
      }
      console.error(`[Connection] ${this.transport.toUpperCase()} error: ${err.message}`);
    });

    this._transport.connect();
  }

  _authFailed(message) {
    this.authProblem = message;
    this.destroy();
    this.emit('auth-problem');
  }

  _scheduleReconnect() {
    if (!this._shouldReconnect) return;
    console.log(`[Connection] Reconnecting to ${this._displayTarget()} in ${this._reconnectDelay}ms...`);
    this._reconnectTimer = setTimeout(() => {
      this._createSocket();
    }, this._reconnectDelay);
    this._reconnectDelay = Math.min(this._reconnectDelay * 2, 30000);
  }

  sendRaw(text) {
    this._transport?.sendRaw(text);
  }

  sendCommand(cmd) {
    this.sendRaw(cmd + '\r\n');
  }

  resetBuffer() {
    this._buffer = '';
  }

  destroy() {
    this._shouldReconnect = false;
    clearTimeout(this._reconnectTimer);
    this._destroyTransport();
    const wasConnected = this.connected;
    this.connected = false;
    this.promptPattern = null;
    this._buffer = '';
    if (wasConnected) this.emit('disconnected');
  }

  _destroyTransport() {
    clearTimeout(this._promptTimer);
    clearTimeout(this._loginTimer);
    if (!this._transport) return;
    this._transport.removeAllListeners();
    this._transport.destroy();
    this._transport = null;
  }

  _currentConfig() {
    return {
      host: this.host,
      port: this.port,
      transport: this.transport,
      username: this.username,
      password: this.password,
    };
  }

  _displayTarget() {
    if (this.transport === 'ssh') {
      return `${this.username}@${this.host}:${this.port}`;
    }

    return `${this.host}:${this.port}`;
  }
}

module.exports = SwitcherConnection;
