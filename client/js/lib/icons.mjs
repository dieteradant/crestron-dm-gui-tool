// Fixed 24-unit paths, using the control's text as the accessible name.
const paths = {
  routing: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  status: 'M3 5h18v6H3zM3 15h18v5H3zM6 8h1m3 0h1m-5 9.5h1',
  edid: 'M3 4h18v13H3zM8 21h8m-4-4v4M7 8h5m-5 4h8',
  hdcp: 'M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5zM8.5 12l2.5 2.5 4.5-5',
  network: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
  system: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  terminal: 'M4 5l7 7-7 7m9-1h7',
  plug: 'M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0zM12 18v4',
  refresh: 'M20 6v5h-5M4 18v-5h5m11-2a8 8 0 0 0-14-4m-2 6a8 8 0 0 0 14 4',
  compact: 'M3 3l6 6m0-5v5H4m17 12-6-6m0 5v-5h5M3 21l6-6m-5 0h5v5M21 3l-6 6m5 0h-5V4',
  raw: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  check: 'M5 12l4.5 4.5L19 7',
  close: 'M6 6l12 12M18 6 6 18',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5m0-9v.5',
  error: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 7v6m0 3v.5',
  video: 'M2 5h13v14H2zM15 10l7-4v12l-7-4',
  audio: 'M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4',
  usb: 'M12 21V3m-3 3 3-3 3 3M12 17l-6-5V9m6 5 6-4V8M5 8h2v2H5zm12-2h2v2h-2z',
};

export function icon(name, size = 17) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
