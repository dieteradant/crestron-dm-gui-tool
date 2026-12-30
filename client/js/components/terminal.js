export class TerminalPanel {
  constructor(wsClient) {
    this.wsClient = wsClient;
    this.el = document.getElementById('panel-terminal');
    this.term = null;
    this.fitAddon = null;
    this._initialized = false;
  }

  init() {
    if (this._initialized) return;
    this._initialized = true;

    this.el.innerHTML = `
      <div class="terminal-panel">
        <div class="terminal-bar">
          <span class="section-title">Console</span>
          <div class="btn-row">
            <span class="badge badge-warn">Raw device access</span>
            <button class="btn btn-ghost btn-sm" id="terminal-clear">Clear</button>
          </div>
        </div>
        <div class="terminal-container" id="terminal-container"></div>
      </div>
    `;

    this.el.querySelector('#terminal-clear').addEventListener('click', () => {
      this.term?.clear();
      this.term?.focus();
    });

    this.term = new Terminal({
      cursorBlink: true,
      fontSize: 14,
      fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Consolas', monospace",
      theme: {
        background: '#0a0a1a',
        foreground: '#eee',
        cursor: '#e94560',
        selectionBackground: 'rgba(233,69,96,0.3)',
      },
      scrollback: 10000,
    });

    this.fitAddon = new FitAddon.FitAddon();
    this.term.loadAddon(this.fitAddon);
    this.term.open(document.getElementById('terminal-container'));

    // Small delay to ensure DOM is ready for fit
    requestAnimationFrame(() => {
      try { this.fitAddon.fit(); } catch {}
    });

    // Handle terminal input — send each keystroke to CTP
    this.term.onData((data) => {
      this.wsClient.sendTerminal(data);
    });

    // Handle terminal output from CTP
    this.wsClient.on('terminal', (msg) => {
      if (this.term) this.term.write(msg.data);
    });

    // Subscribe for terminal data
    const subscribe = () => this.wsClient.send({ type: 'terminal-subscribe' });
    this.wsClient.on('open', subscribe);
    subscribe();

    // Resize handler
    this._resizeObserver = new ResizeObserver(() => {
      requestAnimationFrame(() => {
        try { this.fitAddon.fit(); } catch {}
      });
    });
    this._resizeObserver.observe(document.getElementById('terminal-container'));
  }

  onShow() {
    this.init();
    if (this.fitAddon) {
      requestAnimationFrame(() => {
        try { this.fitAddon.fit(); } catch {}
      });
    }
    if (this.term) this.term.focus();
  }
}
