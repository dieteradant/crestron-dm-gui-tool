import { icon } from '../lib/icons.mjs';
import { api } from '../lib/api.js';

export class HdcpPanel {
  constructor() {
    this.el = document.getElementById('panel-hdcp');
    this.render();
  }

  render() {
    this.el.innerHTML = `
      <div class="panel-section">
        <div class="section-header">
          <h1 class="section-title">HDCP status</h1>
          <button class="btn btn-secondary btn-sm" id="hdcp-refresh">${icon('refresh')}Refresh</button>
        </div>
        <div class="section-subtitle">Raw HDCP report from the connected chassis.</div>
        <div class="raw-output" id="hdcp-output">Loading...</div>
      </div>
    `;
    this.el.querySelector('#hdcp-refresh').addEventListener('click', () => this.refresh());
  }

  async refresh() {
    const output = this.el.querySelector('#hdcp-output');
    const button = this.el.querySelector('#hdcp-refresh');
    output.textContent = 'Loading...';
    button.disabled = true;
    try {
      const data = await api.getHdcp();
      output.textContent = data.raw || JSON.stringify(data, null, 2);
    } catch (err) {
      output.textContent = `Error: ${err.message}`;
    } finally {
      button.disabled = false;
    }
  }

  onShow() {
    this.refresh();
  }
}
