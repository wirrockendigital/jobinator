// Addresses the built-in browser must not open: this computer, the home network and Tailscale (100.64/10, *.ts.net).
// desktop/main.js enforces it; web/src/modules/browser/Browser.vue uses it only to say so at once. The server browser has its own check.
// shortcut: checks the address as written, not where a name resolves to (DNS rebinding); a resolver check would close that.
export function local(url) {
  const host = (URL.parse(url)?.hostname ?? '').replace(/^\[|\]$/g, '').toLowerCase().replace(/\.+$/, ''); // "localhost." is localhost
  if (host.includes(':')) return /^(::1?$|f[cd]|fe[89ab]|::ffff:)/.test(host);
  // a name without a dot ("nas", "localhost") is one on the home network
  return !host.includes('.') || /(^|\.)(localhost|local|lan|internal|home\.arpa|localdomain|fritz\.box|ts\.net)$/.test(host)
    || /^(0|10|127)\.|^169\.254\.|^192\.168\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^172\.(1[6-9]|2\d|3[01])\./.test(host);
}
