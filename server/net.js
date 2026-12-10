import net from 'node:net';
import { ADMIN_IP_ALLOWLIST } from './config.js';

function normalizeIp(ip) {
  if (!ip) return '';
  let value = String(ip).trim();
  if (value.startsWith('::ffff:')) value = value.slice(7);
  const zone = value.indexOf('%');
  if (zone !== -1) value = value.slice(0, zone);
  return value;
}

function ipv4ToInt(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let out = 0;
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    out = out * 256 + n;
  }
  return out;
}

function ipv6ToBigInt(ip) {
  if (ip.includes('.')) {
    // embedded IPv4 (e.g. ::ffff:1.2.3.4 already normalised, but handle raw too)
    const idx = ip.lastIndexOf(':');
    const v4 = ipv4ToInt(ip.slice(idx + 1));
    if (v4 === null) return null;
    const high = ip.slice(0, idx + 1);
    const groups = high.split(':').filter(Boolean);
    const hex = groups
      .map((g) => g.padStart(4, '0'))
      .join('')
      .padEnd(24, '0');
    return BigInt(`0x${hex}${v4.toString(16).padStart(8, '0')}`);
  }
  const [head, tail] = ip.split('::');
  const headGroups = head ? head.split(':').filter(Boolean) : [];
  const tailGroups = tail ? tail.split(':').filter(Boolean) : [];
  const missing = 8 - headGroups.length - tailGroups.length;
  if (missing < 0) return null;
  const groups = [...headGroups, ...Array(ip.includes('::') ? missing : 0).fill('0'), ...tailGroups];
  if (groups.length !== 8) return null;
  let value = 0n;
  for (const group of groups) {
    const n = parseInt(group, 16);
    if (Number.isNaN(n)) return null;
    value = (value << 16n) | BigInt(n);
  }
  return value;
}

/** Parse "10.8.0.0/24, 100.64.0.0/10, 192.168.1.5, fd7a::/16" into matchers. */
export function parseAllowlist(raw = ADMIN_IP_ALLOWLIST) {
  return String(raw || '')
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [addr, prefixRaw] = entry.split('/');
      const address = normalizeIp(addr);
      const version = net.isIP(address);
      if (!version) return null;
      const prefix = prefixRaw === undefined ? (version === 4 ? 32 : 128) : Number(prefixRaw);
      if (!Number.isInteger(prefix) || prefix < 0 || prefix > (version === 4 ? 32 : 128)) return null;
      return { address, version, prefix, entry };
    })
    .filter(Boolean);
}

export function ipMatchesAllowlist(ip, allowlist) {
  const address = normalizeIp(ip);
  const version = net.isIP(address);
  if (!version) return false;
  for (const rule of allowlist) {
    if (rule.version !== version) continue;
    if (version === 4) {
      const value = ipv4ToInt(address);
      const base = ipv4ToInt(rule.address);
      if (value === null || base === null) continue;
      const mask = rule.prefix === 0 ? 0 : (0xffffffff << (32 - rule.prefix)) >>> 0;
      if ((value & mask) >>> 0 === (base & mask) >>> 0) return true;
    } else {
      const value = ipv6ToBigInt(address);
      const base = ipv6ToBigInt(rule.address);
      if (value === null || base === null) continue;
      const shift = BigInt(128 - rule.prefix);
      if (value >> shift === base >> shift) return true;
    }
  }
  return false;
}

/** Client IP as resolved by Express (respects the configured proxy hops). */
export function clientIp(req) {
  return normalizeIp(req.ip || req.socket?.remoteAddress || '');
}

/**
 * Admin portal guard. When ADMIN_IP_ALLOWLIST is configured, every admin page
 * and admin API call must originate from an approved VPN / private network.
 * The public website is never affected by this middleware.
 */
export function vpnGuard(req, res, next) {
  const allowlist = parseAllowlist();
  const ip = clientIp(req);
  req.network = { ip, allowlistConfigured: allowlist.length > 0, allowed: true };

  if (allowlist.length === 0) return next();

  if (ipMatchesAllowlist(ip, allowlist)) {
    req.network.allowed = true;
    return next();
  }

  req.network.allowed = false;
  res.status(403);
  if (req.path.startsWith('/api/') || req.xhr || req.accepts(['html', 'json']) === 'json') {
    return res.json({
      error: 'vpn_required',
      message:
        'Admin access is restricted to approved VPN networks. Connect through WireGuard, OpenVPN or Tailscale and try again.',
      ip
    });
  }
  return res
    .type('html')
    .send(`<!doctype html><html><head><meta charset="utf-8"><title>VPN required</title>
<style>body{background:#080808;color:#fff;font-family:system-ui,sans-serif;display:flex;min-height:100vh;
align-items:center;justify-content:center;margin:0;text-align:center}h1{color:#E32636;letter-spacing:.08em}
p{color:#a3a3a3;max-width:34rem;line-height:1.6}</style></head><body><div>
<h1>VPN REQUIRED</h1><p>The administration portal is restricted to approved VPN networks.
Connect through WireGuard, OpenVPN or Tailscale, then reload this page.</p>
<p style="font-size:.8rem;opacity:.6">Detected address: ${ip.replace(/[<>&]/g, '')}</p>
</div></body></html>`);
}
