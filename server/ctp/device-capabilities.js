const { parseVersion, parseCards, buildDeviceCapabilities } = require('./parser');
const { httpError } = require('../http');

class DeviceCapabilitiesService {
  constructor(commandQueue, connection) {
    this.commandQueue = commandQueue;
    this.connection = connection;
    this.cached = null;
    this.pending = null;
    this._generation = 0;

    this.connection.on('disconnected', () => {
      this.invalidate();
    });
  }

  invalidate() {
    this._generation += 1;
    this.cached = null;
    this.pending = null;
  }

  getCached() {
    if (!this.cached) return null;
    if (this.cached.connectionId !== this._connectionId()) return null;
    return this.cached;
  }

  async get(forceRefresh = false) {
    if (!this.connection.connected) {
      throw httpError(503, 'Not connected to switcher');
    }

    if (!forceRefresh) {
      const cached = this.getCached();
      if (cached) return cached;
      if (this.pending) return this.pending;
    }

    const generation = this._generation;
    const pending = this._load()
      .then((capabilities) => {
        // What was read across a disconnect may be cut short or belong to
        // another device.
        if (generation !== this._generation) {
          throw httpError(503, 'The switcher connection changed while reading its capabilities');
        }
        this.cached = capabilities;
        return capabilities;
      })
      .finally(() => {
        if (this.pending === pending) this.pending = null;
      });
    this.pending = pending;
    return pending;
  }

  async _load() {
    const [versionRaw, cardsRaw] = await this.commandQueue.executeBatch(['VER', 'CARDS'], 10000);
    const version = parseVersion(versionRaw);
    const cards = parseCards(cardsRaw, {
      model: version.model,
      prompt: this.connection.promptPattern,
    });

    return {
      ...buildDeviceCapabilities({
        version,
        cards,
        prompt: this.connection.promptPattern,
      }),
      connectionId: this._connectionId(),
    };
  }

  _connectionId() {
    if (this.connection.transport === 'ssh') {
      return `ssh:${this.connection.username}@${this.connection.host}:${this.connection.port}`;
    }

    return `ctp:${this.connection.host}:${this.connection.port}`;
  }
}

module.exports = DeviceCapabilitiesService;
