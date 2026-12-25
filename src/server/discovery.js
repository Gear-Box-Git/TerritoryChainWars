import { randomBytes } from 'node:crypto';
import dgram from 'node:dgram';
import { MAPS, RANDOM_MAP_ID } from '../engine/index.js';
import { lanAddresses, plainAddress } from './network.js';
import { cleanName, isPlainObject } from '../engine/text.js';

export const DISCOVERY_PORT = 4748;
const MAGIC = 'territory-chain-wars/1';
const MAX_BYTES = 1400;
const MAX_SERVERS = 40;
/** So that one PC cannot fill the list and hide everybody else's games. */
const MAX_SERVERS_PER_ADDRESS = 4;
const MAX_GAMES = 6;

/**
 * Announces this PC's open games by UDP broadcast and collects those of others.
 * Everything here is a convenience: with no network, or with the port taken, the
 * game still works by address and code.
 */
export class Discovery {
  constructor({
    games,
    httpPort,
    port = DISCOVERY_PORT,
    announceMs = 2000,
    expiryMs = 7000,
    retryMs = 15_000,
    addresses = lanAddresses,
  }) {
    Object.assign(this, { games, httpPort, port, expiryMs, retryMs, addresses });
    this.id = randomBytes(9).toString('base64url');
    this.servers = new Map();
    this.socket = null;
    this.announced = false;
    this.closed = false;
    this.#open();
    this.timer = setInterval(() => this.announce(), announceMs);
    this.timer.unref();
  }

  /** Sends the open games now. Once they are gone, says so once. */
  announce() {
    if (!this.ready) return;
    const games = this.games().slice(0, MAX_GAMES);
    if (!games.length && !this.announced) return;
    this.announced = games.length > 0;
    let data = '';
    do {
      data = JSON.stringify({ app: MAGIC, id: this.id, port: this.httpPort, games });
    } while (Buffer.byteLength(data) > MAX_BYTES && games.pop());
    const targets = new Set(['255.255.255.255', '127.255.255.255']);
    for (const { broadcast } of this.addresses()) if (broadcast) targets.add(broadcast);
    for (const target of targets) {
      try {
        this.socket.send(data, this.port, target, () => {});
      } catch {
        // The network went away. The next announcement tries again.
      }
    }
  }

  /** Open games on other servers. */
  list() {
    this.#expire();
    return [...this.servers.values()].flatMap(({ url, games }) =>
      games.map((game) => ({ ...game, url })),
    );
  }

  close() {
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.retry);
    this.ready = false;
    const { socket } = this;
    // A moment later, or the last announcement would never be sent.
    setTimeout(() => {
      try {
        socket.close();
      } catch {
        // Already closed.
      }
    }, 50);
  }

  #open() {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    this.socket = socket;
    socket.unref();
    socket.on('error', () => {
      if (this.socket !== socket || this.closed) return;
      this.ready = false;
      try {
        socket.close();
      } catch {
        // Never opened.
      }
      this.retry = setTimeout(() => this.#open(), this.retryMs);
      this.retry.unref();
    });
    socket.on('message', (data, from) => this.#receive(data, from));
    socket.bind(this.port, () => {
      if (this.closed) return;
      try {
        socket.setBroadcast(true);
        this.ready = true;
        this.announce();
      } catch (error) {
        socket.emit('error', error);
      }
    });
  }

  /** Datagrams can come from anyone on the network, so nothing in them is trusted. */
  #receive(data, from) {
    if (data.length > MAX_BYTES * 2) return;
    let message;
    try {
      message = JSON.parse(data.toString('utf8'));
    } catch {
      return;
    }
    if (!isPlainObject(message) || message.app !== MAGIC) return;
    const { id, port, games } = message;
    if (typeof id !== 'string' || id.length > 24 || id === this.id) return;
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !Array.isArray(games)) return;
    this.#expire();

    // The address comes from the packet's sender, never from its text.
    const address = plainAddress(from.address);
    const known = this.servers.get(id);
    const now = Date.now();
    const rank = this.#rank(address);
    if (known && known.address !== address && known.rank <= rank && now - known.seen < this.expiryMs / 2) {
      return; // The same server heard over a second, worse connection.
    }
    const clean = games.slice(0, MAX_GAMES).map(cleanGame).filter(Boolean);
    if (!clean.length) {
      if (known?.address === address) this.servers.delete(id);
      return;
    }
    if (!known) {
      const same = [...this.servers.values()].filter((server) => server.address === address).length;
      if (same >= MAX_SERVERS_PER_ADDRESS || this.servers.size >= MAX_SERVERS) return;
    }
    this.servers.set(id, { url: `http://${address}:${port}/`, address, rank, games: clean, seen: now });
  }

  /** Order of the interface that an address belongs to; loopback comes last. */
  #rank(address) {
    if (address.startsWith('127.')) return 100;
    const prefix = address.split('.').slice(0, 3).join('.');
    const match = this.addresses().find((entry) => entry.address.startsWith(`${prefix}.`));
    return match ? match.rank : 50;
  }

  #expire() {
    const limit = Date.now() - this.expiryMs;
    for (const [id, server] of this.servers) if (server.seen < limit) this.servers.delete(id);
  }
}

function cleanGame(raw) {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.code !== 'string' || !/^[A-Z0-9]{3,8}$/.test(raw.code)) return null;
  const known = MAPS.find((map) => map.id === raw.mapId);
  return {
    code: raw.code,
    host: cleanName(raw.host) || 'Blue',
    mapId: known || raw.mapId === RANDOM_MAP_ID ? raw.mapId : '',
    mapName: known?.name ?? (cleanName(raw.mapName, 30) || 'Unknown map'),
  };
}
