import net from 'node:net';
import os from 'node:os';

const VIRTUAL_NAME =
  /vethernet|wsl|hyper-?v|virtualbox|vbox|vmware|vmnet|docker|^br-|^veth|virbr|^tun|^tap|^utun|^ppp|^wg|wireguard|tailscale|zerotier|hamachi|radmin|vpn|openvpn|nordlynx/i;
// VirtualBox host-only, VMware and Hyper-V. On Windows their names can be plain "Ethernet 2".
const VIRTUAL_MAC = /^(0a:00:27|00:50:56|00:0c:29|00:05:69|00:15:5d)/i;

/** Lower is better: home networks first, addresses that rarely reach the other PC last. */
function rank(name, { address, mac = '' }) {
  const [a, b] = address.split('.').map(Number);
  let score = 3;
  if (a === 192 && b === 168) score = 0;
  else if (a === 10) score = 1;
  else if (a === 172 && b >= 16 && b < 32) score = 2;
  else if (a === 169 && b === 254) score = 5;
  const overlay = (a === 100 && b >= 64 && b < 128) || a === 25 || a === 26;
  if (overlay || VIRTUAL_NAME.test(name) || VIRTUAL_MAC.test(mac)) score += 10;
  return score;
}

const toInt = (ip) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
const toIp = (n) => [24, 16, 8, 0].map((shift) => (n >>> shift) & 255).join('.');

/**
 * This PC's IPv4 addresses that another PC could use, best first.
 * @returns {{ address: string, name: string, broadcast: string|null, rank: number }[]}
 */
export function lanAddresses(interfaces = os.networkInterfaces()) {
  const out = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.internal || (entry.family !== 'IPv4' && entry.family !== 4)) continue;
      const mask = toInt(entry.netmask);
      const hostBits = ~mask >>> 0;
      out.push({
        address: entry.address,
        name,
        // Point-to-point links (/31 and /32) have nobody to broadcast to.
        broadcast: hostBits > 1 ? toIp((toInt(entry.address) | hostBits) >>> 0) : null,
        rank: rank(name, entry),
      });
    }
  }
  return out.sort((x, y) => x.rank - y.rank);
}

export const isVirtual = (entry) => entry.rank >= 10;

/** Node reports IPv4 clients of a dual-stack socket as ::ffff:1.2.3.4. */
export const plainAddress = (address = '') => address.replace(/^::ffff:(?=\d+\.)/i, '');

/** True when a connection comes from this PC itself. */
export function isOwnAddress(address, interfaces = os.networkInterfaces()) {
  const plain = plainAddress(address);
  if (plain === '::1' || plain.startsWith('127.')) return true;
  const bare = plain.split('%')[0];
  return Object.values(interfaces).some((list) => list?.some((entry) => entry.address === bare));
}

/**
 * Guards against DNS rebinding: a web site can point its own name at this PC, but
 * it cannot make the browser send an IP address or this PC's name as the Host.
 */
export function hostAllowed(host, hostname = os.hostname()) {
  if (typeof host !== 'string' || host.length > 260) return false;
  const match = /^(\[[0-9a-f:.]+\]|[a-z0-9._-]+)(?::\d{1,5})?$/i.exec(host);
  if (!match) return false;
  const name = match[1].toLowerCase();
  if (name.startsWith('[')) return net.isIPv6(name.slice(1, -1));
  const own = hostname.toLowerCase();
  return net.isIPv4(name) || name === 'localhost' || name === own || name === `${own}.local`;
}
