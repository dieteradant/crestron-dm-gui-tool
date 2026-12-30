import { api } from '../lib/api.js';
import { icon } from '../lib/icons.mjs';
import { renderMatrixGrid, renderOutputRows, routeMatches } from '../lib/matrix-grid.mjs';

const MODES = [
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
  { id: 'usb', label: 'USB' },
  { id: 'av', label: 'A/V' },
  { id: 'avu', label: 'A/V/USB' },
];

export class RoutingMatrix {
  constructor(capabilities = {}) {
    this.el = document.getElementById('panel-routing');
    this.mode = 'video';
    this.routes = { video: {}, audio: {}, usb: {} };
    this.raw = '';
    this.generation = 0;
    this.refreshId = 0;
    this.compact = false;
    this.lastUpdated = null;
    this.inputCount = 0;
    this.outputCount = 0;
    this.model = null;
    this.pending = new Map();
    this.resizeObserver = new ResizeObserver(() => this.updateScrollHint());

    this.setCapabilities(capabilities);
    this.render();
    this.bindEvents();
  }

  setCapabilities(capabilities = {}) {
    const nextInputCount = Number.isInteger(capabilities.inputCount) && capabilities.inputCount > 0 ? capabilities.inputCount : 0;
    const nextOutputCount = Number.isInteger(capabilities.outputCount) && capabilities.outputCount > 0 ? capabilities.outputCount : 0;
    const nextModel = capabilities.model || null;
    const changed = nextInputCount !== this.inputCount || nextOutputCount !== this.outputCount || nextModel !== this.model;

    this.inputCount = nextInputCount;
    this.outputCount = nextOutputCount;
    this.model = nextModel;

    if (changed) {
      this.generation++;
      this.pending.clear();
      this.routes = { video: {}, audio: {}, usb: {} };
      this.raw = '';
      this.lastUpdated = null;
      // Dense chassis get the tighter cell size by default so a full 16x16
      // grid fits without horizontal scrolling on a laptop display.
      this.compact = nextOutputCount > 12;
      if (this.el?.innerHTML) this.render();
    }
  }

  render() {
    this.resizeObserver.disconnect();
    const hasMatrix = this.inputCount > 0 && this.outputCount > 0;

    if (!hasMatrix) {
      this.el.innerHTML = '<div class="empty-state" role="status">Reading switcher model and card inventory…</div>';
      return;
    }
    this.el.innerHTML = `
      <div class="route-heading">
        <h1>Routing matrix <span>${this.inputCount} × ${this.outputCount}</span></h1>
        <div class="btn-row">
          <span id="route-updated"></span>
          <button class="btn" id="route-refresh" aria-label="Refresh routes">${icon('refresh')}<span>Refresh</span></button>
        </div>
      </div>
      <div id="route-warning" class="error-msg" role="status" hidden></div>
      <div class="routing-workspace${this.compact ? ' is-compact' : ''}" style="--outputs:${this.outputCount}">
        <div class="routing-board">
          <div class="routing-controls">
            <div class="segmented" role="group" aria-label="Routing mode" id="route-mode">
              ${MODES.map(m => `
                <button type="button" class="segmented-btn" data-mode="${m.id}" aria-pressed="${m.id === this.mode}">
                  ${['video', 'audio', 'usb'].includes(m.id) ? icon(m.id, 16) : ''}${m.label}
                </button>`).join('')}
            </div>
            <div class="btn-row">
              <button class="btn btn-ghost" id="route-density" aria-label="Compact grid" aria-pressed="${this.compact}" title="Compact grid">${icon('compact')}<span>Compact</span></button>
              <button class="btn btn-ghost" id="route-raw-toggle" aria-label="Raw response" title="Raw response" aria-expanded="false" aria-controls="route-raw">${icon('raw')}<span>Raw</span></button>
            </div>
          </div>
          <p class="scroll-hint" hidden>Scroll sideways to see all outputs</p>
          <div class="matrix-wrapper">
            <div class="matrix" id="routing-grid" role="grid" aria-label="Routing matrix" aria-multiselectable="true">
              ${renderMatrixGrid(this)}
            </div>
          </div>
          <div class="matrix-legend">
            <span class="legend-item"><span class="legend-swatch is-active">${icon('check', 12)}</span>Routed</span>
            <span class="legend-item"><span class="legend-swatch is-pending"></span>Pending</span>
            <span class="keyboard-hint">Arrow keys to move · Enter to route</span>
          </div>
          <div class="raw-output" id="route-raw" tabindex="0" aria-label="Raw routing response" hidden></div>
        </div>
        <aside class="output-summary">
          <h2>Output routes</h2>
          <table aria-label="Input sources by output">
            <thead><tr><th>Output</th><th>Video</th><th>Audio</th><th>USB</th></tr></thead>
            <tbody>${renderOutputRows(this)}</tbody>
          </table>
          <p></p>
        </aside>
      </div>
    `;

    this.resizeObserver.observe(this.el.querySelector('.matrix-wrapper'));
    this.el.querySelector('#route-raw').textContent = this.raw;
    this._renderTimestamp();
  }

  showInventoryMessage(message) {
    const status = this.el.querySelector('.empty-state');
    if (status) status.textContent = message;
  }

  updateScrollHint() {
    const wrapper = this.el.querySelector('.matrix-wrapper');
    if (wrapper) this.el.querySelector('.scroll-hint').hidden = wrapper.scrollWidth <= wrapper.clientWidth;
  }

  _renderTimestamp() {
    const el = document.getElementById('route-updated');
    if (!el) return;
    el.textContent = this.lastUpdated
      ? `Updated ${this.lastUpdated.toLocaleTimeString()}`
      : '';
  }

  bindEvents() {
    this.el.addEventListener('click', async (event) => {
      const cell = event.target.closest('.matrix-cell');
      if (cell) {
        const input = parseInt(cell.dataset.in, 10);
        const output = parseInt(cell.dataset.out, 10);
        await this.setRoute(input, output, cell);
        return;
      }

      const modeBtn = event.target.closest('.segmented-btn');
      if (modeBtn) {
        this.mode = modeBtn.dataset.mode;
        this.el.querySelectorAll('.segmented-btn').forEach((btn) => {
          btn.setAttribute('aria-pressed', String(btn.dataset.mode === this.mode));
        });
        this.updateGrid();
        return;
      }

      const target = event.target.closest('button');
      if (!target) return;

      if (target.id === 'route-refresh') this.refresh();

      if (target.id === 'route-density') {
        this.compact = !this.compact;
        target.setAttribute('aria-pressed', String(this.compact));
        this.el.querySelector('.routing-workspace').classList.toggle('is-compact', this.compact);
        this.updateGrid();
        this.updateScrollHint();
      }

      if (target.id === 'route-raw-toggle') {
        const raw = document.getElementById('route-raw');
        if (raw) {
          raw.hidden = !raw.hidden;
          target.setAttribute('aria-expanded', String(!raw.hidden));
          if (!raw.hidden) raw.focus();
        }
      }
    });

    // Crosshair highlight so it is obvious which input/output pair a cell hits.
    this.el.addEventListener('pointerover', (event) => {
      const cell = event.target.closest('.matrix-cell');
      if (!cell) return;
      this._setCrosshair(parseInt(cell.dataset.in, 10), parseInt(cell.dataset.out, 10));
    });

    this.el.addEventListener('pointerout', e => {
      if (e.target.closest('.matrix-cell') && !e.relatedTarget?.closest?.('.matrix-cell')) this._setCrosshair(null, null);
    });
    this.el.addEventListener('focusout', () => this._setCrosshair(null, null));

    this.el.addEventListener('focusin', (event) => {
      const cell = event.target.closest('.matrix-cell');
      if (!cell) return;
      const previous = this.el.querySelector('.matrix-cell[tabindex="0"]');
      if (previous) previous.tabIndex = -1;
      cell.tabIndex = 0;
      this._setCrosshair(parseInt(cell.dataset.in, 10), parseInt(cell.dataset.out, 10));
    });

    this.el.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && event.target.id === 'route-raw') {
        const toggle = this.el.querySelector('#route-raw-toggle');
        toggle.click();
        toggle.focus();
        return;
      }
      const cell = event.target.closest('.matrix-cell');
      if (!cell) return;
      const deltas = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
      };
      const delta = deltas[event.key];
      if (!delta) return;
      event.preventDefault();

      const input = Math.min(Math.max(parseInt(cell.dataset.in, 10) + delta[0], 1), this.inputCount);
      const output = Math.min(Math.max(parseInt(cell.dataset.out, 10) + delta[1], 1), this.outputCount);
      const next = this.el.querySelector(`.matrix-cell[data-in="${input}"][data-out="${output}"]`);
      if (!next) return;
      next.focus();
    });
  }

  _setCrosshair(input, output) {
    this.el.querySelectorAll('.is-crosshair').forEach((el) => el.classList.remove('is-crosshair'));
    this.el.querySelectorAll('.is-highlight').forEach((el) => el.classList.remove('is-highlight'));
    if (!input || !output) return;

    this.el.querySelectorAll(`.matrix-cell[data-in="${input}"], .matrix-cell[data-out="${output}"]`)
      .forEach((el) => el.classList.add('is-crosshair'));
    this.el.querySelector(`.output-summary tr[data-out="${output}"]`)?.classList.add('is-highlight');
    this.el.querySelector(`.matrix-label[data-in="${input}"]`)?.classList.add('is-highlight');
    this.el.querySelector(`.matrix-header[data-out="${output}"]`)?.classList.add('is-highlight');
  }

  async setRoute(input, output, cell = null) {
    const routeFns = {
      video: () => api.setVideoRoute(input, output),
      audio: () => api.setAudioRoute(input, output),
      usb: () => api.setUsbRoute(input, output),
      av: () => api.setAvRoute(input, output),
      avu: () => api.setAvuRoute(input, output),
    };

    const mode = this.mode;
    const generation = this.generation;
    const label = `IN ${input} \u2192 OUT ${output} (${mode})`;
    if (this.pending.has(output)) return;
    this.pending.set(output, input);
    cell?.classList.add('pending');
    try {
      await routeFns[mode]();
      if (generation !== this.generation) return;
      const data = await this.refresh();
      if (generation !== this.generation) return;
      if (data && !data.timedOut && routeMatches(data, mode, input, output)) {
        window.app?.toast(`Routed ${label}`, 'success');
      } else {
        window.app?.toast(`Could not verify ${label} in the switcher's routes`, 'error');
      }
    } catch (err) {
      if (generation !== this.generation) return;
      window.app?.toast(`${label}: ${err.message}`, 'error');
      if (err.unconfirmed) await this.refresh();
    } finally {
      if (generation === this.generation) {
        this.pending.delete(output);
        this.el.querySelector(`.pending[data-out="${output}"]`)?.classList.remove('pending');
      }
    }
  }

  updateGrid() {
    const grid = document.getElementById('routing-grid');
    if (!grid) return;
    const current = grid.querySelector('[tabindex="0"]');
    const focused = current === document.activeElement;
    grid.innerHTML = renderMatrixGrid(this);
    this.el.querySelector('.output-summary tbody').innerHTML = renderOutputRows(this);
    const findCell = (input, output) => grid.querySelector(`[data-in="${input}"][data-out="${output}"]`);
    for (const [output, input] of this.pending) findCell(input, output)?.classList.add('pending');
    if (current) {
      grid.querySelector('[tabindex="0"]').tabIndex = -1;
      const next = findCell(current.dataset.in, current.dataset.out);
      next.tabIndex = 0;
      if (focused) next.focus({ preventScroll: true });
    }
  }

  async refresh() {
    if (!this.inputCount || !this.outputCount) return;
    const generation = this.generation;
    const id = ++this.refreshId;
    const refreshBtn = document.getElementById('route-refresh');
    if (refreshBtn) refreshBtn.disabled = true;
    const summaryNote = this.el.querySelector('.output-summary p');
    if (!this.lastUpdated) summaryNote.textContent = 'Reading routes…';
    const warning = document.getElementById('route-warning');

    try {
      const data = await api.getRoutes();
      if (generation !== this.generation) return;
      if (id !== this.refreshId) return data;
      this.routes = {
        video: data.video || {},
        audio: data.audio || {},
        usb: data.usb || {},
      };
      this.raw = data.raw || '';
      this.lastUpdated = new Date();
      summaryNote.textContent = '—  No route reported';
      this.updateGrid();
      this._renderTimestamp();

      warning.hidden = !data.timedOut;
      warning.textContent = data.timedOut ? 'Incomplete switcher response. Refresh to check the latest routes.' : '';

      const rawEl = document.getElementById('route-raw');
      if (rawEl) rawEl.textContent = this.raw;
      return data;
    } catch (err) {
      if (generation !== this.generation || id !== this.refreshId) return;
      if (!this.lastUpdated) summaryNote.textContent = 'Routes unavailable';
      warning.hidden = false;
      warning.textContent = `Could not refresh routes. ${err.message}`;
    } finally {
      if (refreshBtn && id === this.refreshId) refreshBtn.disabled = false;
    }
  }

  onShow() {
    if (this.inputCount) this.refresh();
  }
}
