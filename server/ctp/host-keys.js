const crypto = require('crypto');
const fs = require('fs');

// Same notation as OpenSSH, so it can be compared with `ssh-keygen -lf`.
function fingerprint(key) {
  return `SHA256:${crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
}

// Remembers the SSH host key of each switcher, by address and port. Without a
// file the keys last as long as the process.
class HostKeyStore {
  constructor(file = null) {
    this.file = file;
    this._keys = new Map();
    if (file) this._load();
  }

  get(host, port) {
    return this._keys.get(this._id(host, port)) || null;
  }

  // Remembers the key and returns whether it will survive a restart.
  set(host, port, value) {
    this._keys.set(this._id(host, port), value);
    if (!this.file) return false;

    const temporary = `${this.file}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(temporary, `${JSON.stringify(Object.fromEntries(this._keys), null, 2)}\n`, { mode: 0o600 });
      fs.renameSync(temporary, this.file);
      return true;
    } catch (err) {
      console.error(`[HostKeys] Cannot save ${this.file}, the key is only remembered until restart: ${err.message}`);
      return false;
    }
  }

  // An unreadable file stops the server: starting without it would silently
  // trust whatever answers next.
  _load() {
    let text;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return;
      throw new Error(`Cannot read the known SSH host keys in ${this.file}: ${err.message}`);
    }

    let entries;
    try {
      entries = JSON.parse(text);
    } catch {
      entries = null;
    }
    const valid = entries && typeof entries === 'object' && !Array.isArray(entries)
      && Object.values(entries).every((value) => typeof value === 'string' && value.startsWith('SHA256:'));
    if (!valid) {
      throw new Error(`The known SSH host keys in ${this.file} are damaged. Repair the file, or delete it to trust each switcher again on its next connection.`);
    }
    this._keys = new Map(Object.entries(entries));
  }

  _id(host, port) {
    return `${String(host).toLowerCase()}:${port}`;
  }
}

module.exports = { HostKeyStore, fingerprint };
