import { api } from '../lib/api.js';
import { icon } from '../lib/icons.mjs';

export class Header {
  constructor(wsClient, onTabChange, onConnectionStateChange = null) {
    this.wsClient = wsClient;
    this.onTabChange = onTabChange;
    this.onConnectionStateChange = onConnectionStateChange;
    this.el = document.getElementById('header');
    this.activeTab = 'routing';
    this.connected = false;
    this.configured = false;
    this.transport = 'ctp';
    this._autoOpenedDrawer = false;
    this._stateVersion = 0;
    this.hostKeyProblem = null;

    this.tabs = [
      { id: 'routing', label: 'Routing', key: '1' },
      { id: 'status', label: 'Status', key: '2' },
      { id: 'edid', label: 'EDID', key: '3' },
      { id: 'hdcp', label: 'HDCP', key: '4' },
      { id: 'network', label: 'Network', key: '5' },
      { id: 'system', label: 'System', key: '6' },
      { id: 'terminal', label: 'Terminal', key: '7' },
    ];

    this.render();
    this.bindEvents();
    this.pollConnection();
  }

  render() {
    this.el.innerHTML = `
      <div class="header">
        <div class="topbar">
          <div class="brand"><img src="mark.svg" width="30" height="30" alt="">DM Matrix</div>
          <div class="device">
            <strong id="device-chip" hidden></strong>
            <span id="conn-address"></span>
          </div>
          <div class="connection-status" id="conn-status" role="status">
            <span class="connection-dot" id="conn-dot"></span>
            <span id="conn-label">Checking</span>
          </div>
          <button class="btn" id="conn-settings-btn" hidden aria-label="Connection settings" aria-expanded="false" aria-controls="conn-settings">
            ${icon('plug')}<span>Connection</span>
          </button>
        </div>
      </div>
      <section class="conn-drawer" id="conn-settings" aria-labelledby="conn-title" hidden>
        <div class="connect-sheet">
          <svg class="signal-paths" viewBox="0 0 400 74" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M9 10h97c48 0 55 54 109 54h176M9 37h382M9 64h99c52 0 59-54 110-54h173"/>
            <path d="M9 64h99c52 0 59-54 110-54h173" stroke="var(--accent)"/>
            ${[10,37,64].map(y => `<circle cx="6" cy="${y}" r="5" /><circle cx="394" cy="${y}" r="5"/>`).join('')}
            <g stroke="var(--accent)" fill="var(--accent)"><circle cx="6" cy="64" r="5"/><circle cx="394" cy="10" r="5"/></g>
          </svg>
          <h1 id="conn-title">Connect to a switcher</h1>
          <p>Enter the hostname or IP address of your DM switcher.</p>
          <div class="conn-form">
            <div class="field">
              <label class="field-label" for="conn-host">Host or IP address</label>
              <input class="input input-host" type="text" id="conn-host" placeholder="switcher.local" autocomplete="off" spellcheck="false">
            </div>
            <div class="field">
              <label class="field-label" for="conn-transport">Transport</label>
              <select class="select" id="conn-transport">
                <option value="ctp">CTP</option>
                <option value="ssh">SSH</option>
              </select>
            </div>
            <div class="field">
              <label class="field-label" for="conn-port">Port</label>
              <input class="input input-port" type="number" id="conn-port" min="1" max="65535" placeholder="41795">
            </div>
            <div class="field-group" id="conn-auth-fields" hidden>
              <div class="field">
                <label class="field-label" for="conn-username">Username</label>
                <input class="input input-user" type="text" id="conn-username" placeholder="admin" autocomplete="off" spellcheck="false">
              </div>
            </div>
            <div class="field">
              <label class="field-label" for="conn-password">Password</label>
              <input class="input input-pass" type="password" id="conn-password" placeholder="optional" autocomplete="off">
            </div>
            <button class="btn btn-primary" id="conn-go">Connect ${icon('arrow', 18)}</button>
            <p class="conn-hint">${icon('info', 16)}<span id="conn-hint">CTP sends passwords in cleartext. Use SSH when available.</span></p>
            <p class="error-msg" id="conn-error" role="alert" hidden></p>
          </div>
        </div>
      </section>
      <div class="host-key-alert" id="host-key-alert" role="alert" hidden>
        <div>
          <strong>This switcher's SSH key has changed.</strong>
          <p>If you replaced or reset it, trust the new key. If not, another device may be posing as it. Your password was not sent.</p>
          <p class="host-key-values">Before: <code id="host-key-expected"></code><br>Now: <code id="host-key-received"></code></p>
        </div>
        <button class="btn" id="host-key-trust">Trust new key</button>
      </div>
      <div id="offline" class="offline" hidden>
        <h1 id="offline-title">Switcher offline</h1>
        <p id="offline-detail"></p>
        <button class="btn btn-primary" id="offline-settings">${icon('plug')} Connection settings</button>
      </div>
      <nav class="nav-tabs" id="nav-tabs" role="tablist" aria-label="Views">
        ${this.tabs.map((t) => `
          <button type="button" role="tab" id="tab-${t.id}" class="nav-tab ${t.id === this.activeTab ? 'active' : ''}"
                  data-tab="${t.id}" title="${t.label} (Ctrl+${t.key})" aria-keyshortcuts="Control+${t.key}" aria-controls="panel-${t.id}" aria-selected="${t.id === this.activeTab}"
                  tabindex="${t.id === this.activeTab ? '0' : '-1'}">
            ${icon(t.id)}<span>${t.label}</span>
          </button>
        `).join('')}
      </nav>
    `;
  }

  bindEvents() {
    const navTabs = document.getElementById('nav-tabs');

    navTabs.addEventListener('click', (e) => {
      const tab = e.target.closest('.nav-tab');
      if (tab) this.setTab(tab.dataset.tab);
    });

    navTabs.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const step = e.key === 'ArrowRight' ? 1 : -1;
      const index = this.tabs.findIndex((t) => t.id === this.activeTab);
      const next = this.tabs[(index + step + this.tabs.length) % this.tabs.length];
      this.setTab(next.id);
      document.getElementById(`tab-${next.id}`)?.focus();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.configured && !document.getElementById('conn-settings').hidden) this.toggleDrawer(false);
      if (!this.connected || !document.getElementById('conn-settings').hidden || document.querySelector('dialog[open]')) return;
      // Don't capture shortcuts when typing in inputs or terminal
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        const num = parseInt(e.key, 10);
        if (num >= 1 && num <= this.tabs.length) {
          e.preventDefault();
          this.setTab(this.tabs[num - 1].id);
        }
      }
    });

    document.getElementById('conn-settings-btn').addEventListener('click', () => {
      const drawer = document.getElementById('conn-settings');
      this.toggleDrawer(drawer.hidden);
    });

    document.getElementById('offline-settings').addEventListener('click', () => this.toggleDrawer(true));
    document.getElementById('conn-go').addEventListener('click', () => this.doConnect());
    document.getElementById('host-key-trust').addEventListener('click', () => this.trustHostKey());
    document.getElementById('conn-transport').addEventListener('change', (e) => {
      document.getElementById('conn-port').value = '';
      document.getElementById('conn-password').value = '';
      this.updateTransportFields(e.target.value);
    });

    ['conn-host', 'conn-port', 'conn-username', 'conn-password'].forEach((id) => {
      document.getElementById(id).addEventListener('keydown', (e) => {
        if (e.key === 'Enter') this.doConnect();
      });
    });

    // WebSocket connection state
    this.wsClient.on('connection', (msg) => {
      this.applyConnectionState(msg);
    });
  }

  toggleDrawer(open) {
    const drawer = document.getElementById('conn-settings');
    const button = document.getElementById('conn-settings-btn');
    if (!drawer || !button) return;
    drawer.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    document.getElementById('app').classList.toggle('editing', open);
    document.getElementById('conn-error').hidden = true;
    button.innerHTML = open ? `${icon('close')}<span>Cancel</span>` : `${icon('plug')}<span>Connection</span>`;
    button.setAttribute('aria-label', open ? 'Cancel connection settings' : 'Connection settings');
    if (open) {
      // Populate once so polling preserves edits and Cancel discards them.
      const { host, port, username, transport, configured } = this.connection;
      document.getElementById('conn-host').value = host || '';
      document.getElementById('conn-transport').value = transport || 'ctp';
      this.updateTransportFields(transport);
      document.getElementById('conn-port').value = configured ? port : '';
      document.getElementById('conn-username').value = username || '';
      document.getElementById('conn-host').focus();
    } else {
      document.getElementById('conn-password').value = '';
      button.focus();
    }
  }

  async doConnect() {
    const transport = document.getElementById('conn-transport').value;
    const host = document.getElementById('conn-host').value.trim();
    const portValue = document.getElementById('conn-port').value.trim();
    const username = document.getElementById('conn-username')?.value.trim() || '';
    const password = document.getElementById('conn-password')?.value ?? '';
    const error = document.getElementById('conn-error');
    const showError = (message) => {
      error.textContent = message;
      error.hidden = false;
    };
    error.hidden = true;
    const defaultPort = transport === 'ssh' ? 22 : 41795;
    if (!host) {
      showError('Enter a hostname or IP address.');
      document.getElementById('conn-host').focus();
      return;
    }
    if (transport === 'ssh' && !username) {
      showError('Enter your SSH username.');
      document.getElementById('conn-username').focus();
      return;
    }

    const selectedPort = portValue ? Number(portValue) : defaultPort;
    if (!Number.isInteger(selectedPort) || selectedPort < 1 || selectedPort > 65535) {
      showError('Enter a port between 1 and 65535.');
      document.getElementById('conn-port').focus();
      return;
    }
    const button = document.getElementById('conn-go');
    if (button.disabled) return;
    button.disabled = true;
    try {
      const version = this._stateVersion;
      const response = await api.connect({
        host,
        port: selectedPort,
        transport,
        username,
        password,
      });
      document.getElementById('conn-port').value = selectedPort;
      if (this._stateVersion === version) this.applyConnectionState({
        ...response,
        connected: false,
        prompt: null,
      });
      this.toggleDrawer(false);
      window.app?.toast(`Connecting via ${transport.toUpperCase()} to ${host}:${selectedPort}...`, 'info');
    } catch (err) {
      showError(err.message);
    } finally {
      button.disabled = false;
    }
  }

  async trustHostKey() {
    const button = document.getElementById('host-key-trust');
    button.disabled = true;
    try {
      this.applyConnectionState(await api.trustHostKey(this.hostKeyProblem?.received));
      window.app?.toast('New key trusted, connecting...', 'info');
    } catch (err) {
      window.app?.toast(`Key not trusted: ${err.message}`, 'error');
    } finally {
      button.disabled = false;
    }
  }

  showHostKeyProblem(problem) {
    const changed = problem?.received !== this.hostKeyProblem?.received;
    this.hostKeyProblem = problem || null;
    const alert = document.getElementById('host-key-alert');
    // Polled every few seconds: only touch the alert when it changes, or
    // screen readers announce it again each time.
    if (!alert || !changed) return;
    document.getElementById('host-key-expected').textContent = problem?.expected || '';
    document.getElementById('host-key-received').textContent = problem?.received || '';
    alert.hidden = !problem;
  }

  applyConnectionState(data) {
    this._stateVersion++;
    this.connection = data;
    this.updateConnection(data);
    this.showHostKeyProblem(data.hostKeyProblem);
    this.onConnectionStateChange?.(data);

    // First run with no configured device: surface the form instead of an empty UI.
    if (!data.configured && !this._autoOpenedDrawer) {
      this._autoOpenedDrawer = true;
      this.toggleDrawer(true);
    }
  }

  async pollConnection() {
    const poll = async () => {
      try {
        const version = this._stateVersion;
        const data = await api.connection();
        if (version === this._stateVersion) this.applyConnectionState(data);
      } catch {}
    };
    await poll();
    setInterval(poll, 3000);
  }

  setTab(tabId) {
    this.activeTab = tabId;
    document.querySelectorAll('.nav-tab').forEach((el) => {
      const isActive = el.dataset.tab === tabId;
      el.classList.toggle('active', isActive);
      el.setAttribute('aria-selected', String(isActive));
      el.tabIndex = isActive ? 0 : -1;
    });
    document.getElementById(`tab-${tabId}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.onTabChange(tabId);
  }

  updateConnection({ connected, configured, transport, host, port, authProblem, hostKeyProblem }) {
    this.connected = connected;
    this.configured = configured;
    this.transport = transport || 'ctp';
    document.getElementById('app').classList.toggle('online', Boolean(connected));
    document.getElementById('conn-settings-btn').hidden = !configured;
    document.getElementById('conn-address').textContent = configured
      ? `${this.transport.toUpperCase()} · ${host}:${port}` : '';
    document.getElementById('conn-status').classList.toggle('is-connected', Boolean(connected));
    const label = document.getElementById('conn-label');
    const status = connected ? 'Connected' : 'Disconnected';
    if (label.textContent !== status) label.textContent = status;

    document.getElementById('offline').hidden = connected || !configured;
    document.getElementById('offline-title').textContent = hostKeyProblem ? 'Check the SSH host key'
      : authProblem ? 'Connection paused' : 'Waiting for the switcher';
    document.getElementById('offline-detail').textContent = authProblem
      || (hostKeyProblem ? 'Verify the new key before reconnecting.' : `Trying ${host} on port ${port}. Check the address and switcher power.`);
  }

  setDeviceInfo({ model } = {}) {
    const chip = document.getElementById('device-chip');
    chip.hidden = !model;
    chip.textContent = model || '';
  }

  updateTransportFields(transport) {
    const authFields = document.getElementById('conn-auth-fields');
    const portInput = document.getElementById('conn-port');
    if (!authFields || !portInput) return;

    const ssh = transport === 'ssh';
    authFields.hidden = !ssh;
    document.getElementById('conn-hint').textContent = ssh
      ? 'SSH requires a username. Leave the password blank if the switcher allows it.'
      : 'CTP sends passwords in cleartext. Use SSH when available.';
    portInput.placeholder = ssh ? '22' : '41795';
  }
}
