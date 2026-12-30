import { icon } from './icons.mjs';

// Pure renderers for the routing matrix grid — no DOM access, so the markup
// logic can be unit-tested directly.

const signals = ['video', 'audio', 'usb'];

function selectedSignals(mode) {
  if (mode === 'avu') return signals;
  return mode === 'av' ? ['video', 'audio'] : [mode];
}

export function routeMatches(routes, mode, input, output) {
  return selectedSignals(mode).every(plane => routes[plane]?.[output] === input);
}

export function renderMatrixHeaders({ outputCount, compact = false }) {
  let html = '<div class="matrix-row" role="row"><div class="matrix-header matrix-corner" role="columnheader" aria-label="Inputs by outputs"></div>';
  for (let output = 1; output <= outputCount; output++) {
    html += `<div class="matrix-header" data-out="${output}" role="columnheader">${compact ? output : `OUT ${output}`}</div>`;
  }
  return html + '</div>';
}

export function renderMatrixRows({ inputCount, outputCount, routes, mode }) {
  let html = '';
  for (let input = 1; input <= inputCount; input++) {
    html += `<div class="matrix-row" role="row"><div class="matrix-label" data-in="${input}" role="rowheader">IN ${input}</div>`;
    for (let output = 1; output <= outputCount; output++) {
      const active = routeMatches(routes, mode, input, output);
      const label = `Route input ${input} to output ${output}`;
      html += `<button type="button" class="matrix-cell ${active ? 'active' : ''}" role="gridcell"
        data-in="${input}" data-out="${output}" tabindex="${input === 1 && output === 1 ? '0' : '-1'}"
        aria-selected="${active}" title="IN ${input} \u2192 OUT ${output}" aria-label="${label}">${active ? icon('check', 20) : ''}</button>`;
    }
    html += '</div>';
  }
  return html;
}

export function renderMatrixGrid(options) {
  return `${renderMatrixHeaders(options)}\n${renderMatrixRows(options)}`;
}

// Always show all three planes so split routes remain visible in combined modes.
export function renderOutputRows({ outputCount, routes, mode }) {
  const selected = selectedSignals(mode);
  return Array.from({ length: outputCount }, (_, index) => {
    const output = index + 1;
    return `<tr data-out="${output}"><th scope="row">OUT ${output}</th>${signals.map(signal => {
      const input = routes[signal]?.[output];
      const source = Number.isInteger(input) && input > 0 ? `IN ${input}` : '—';
      return `<td class="${selected.includes(signal) ? 'selected' : ''}">${source}</td>`;
    }).join('')}</tr>`;
  }).join('');
}
