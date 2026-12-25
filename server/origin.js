// Browsers let any website send requests and open WebSockets to a server on
// the local network. They do name the page's origin, so requests from pages
// this server did not serve can be told apart and refused.

function parseAllowedOrigins(value) {
  return String(value || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);
}

function isAllowedOrigin(req, allowedOrigins = []) {
  const { origin, host } = req.headers;
  // Scripts, curl and same-origin page loads send no Origin.
  if (origin === undefined) return true;
  if (allowedOrigins.includes(origin.toLowerCase())) return true;

  try {
    return new URL(origin).host === String(host).toLowerCase();
  } catch {
    return false; // "null": a sandboxed page or a local file
  }
}

module.exports = { parseAllowedOrigins, isAllowedOrigin };
