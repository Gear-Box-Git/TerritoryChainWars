import { createServer } from 'node:http';
import os from 'node:os';
import { assetKey, defaultAssets, typeOf } from './assets.js';
import { Discovery } from './discovery.js';
import { hostAllowed, isOwnAddress, isVirtual, lanAddresses, plainAddress } from './network.js';
import { Rooms } from '../engine/rooms.js';
import { attachSockets } from './socket.js';
import { cleanName } from '../engine/text.js';

export const APP_ID = 'territory-chain-wars';
export const DEFAULT_PORT = 4747;
const PORTS_TO_TRY = 20;
const MAX_CONNECTIONS = 400;
/** So that one PC in the network cannot use up all connections. */
const MAX_CONNECTIONS_PER_PC = 80;

const HEADERS = {
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    // The join screen checks that another PC answers before it moves there. The last one
    // helps players find each other for a match over the internet: src/client/net/broker.js.
    "connect-src 'self' http: wss://0.peerjs.com",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
};

/**
 * Starts the game server.
 * @param {Object} [options]
 * @param {number} [options.port]       Use exactly this port (0: any). By default 4747 or the next free one.
 * @param {string} [options.host]       Address to listen on. Every interface by default.
 * @param {boolean|object} [options.discovery]  False to stay silent on the network, or Discovery settings.
 * @returns {Promise<{ port, rooms, info(), localCount(), awayFor(), close() }>}
 */
export async function startServer({
  port,
  host,
  discovery = true,
  assets = defaultAssets(),
  roomLimits,
  socketLimits,
} = {}) {
  let actualPort = 0;
  let finder = null;
  const name = cleanName(os.hostname(), 40) || 'This PC';
  const urls = () => lanAddresses().map(({ address }) => `http://${address}:${actualPort}/`);
  const info = () => ({
    app: APP_ID,
    name,
    port: actualPort,
    urls: urls(),
    lan: lanAddresses().some((entry) => !isVirtual(entry)),
  });

  const rooms = new Rooms({ limits: roomLimits, urls, onChange: () => finder?.announce() });
  const checkRequest = (request) => (hostAllowed(request.headers.host) ? null : '421 Misdirected Request');

  const server = createServer((request, response) => {
    respond(request, response).catch(() => {
      if (response.headersSent) response.destroy();
      else reply(response, 500, 'Something went wrong.');
    });
  });
  server.maxConnections = MAX_CONNECTIONS;
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;
  server.timeout = 30_000; // For a client that stops reading. Does not apply to WebSockets.
  server.on('clientError', (error, socket) => {
    if (socket.writable) socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroySoon(); // Do not wait for the other side, which may never hang up.
  });
  const perPc = new Map();
  server.on('connection', (socket) => {
    const address = plainAddress(socket.remoteAddress);
    const count = (perPc.get(address) ?? 0) + 1;
    perPc.set(address, count);
    socket.once('close', () => {
      const left = perPc.get(address) - 1;
      if (left) perPc.set(address, left);
      else perPc.delete(address);
    });
    if (count > MAX_CONNECTIONS_PER_PC && !isOwnAddress(address)) socket.destroy();
  });

  async function respond(request, response) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('Allow', 'GET, HEAD');
      response.setHeader('Connection', 'close');
      return reply(response, 405, 'Method not allowed.');
    }
    if (checkRequest(request)) return reply(response, 421, 'Open the game by its IP address instead.');
    const [path] = request.url.split('?', 1);
    const query = request.url.slice(path.length);
    if (path === '/' || path === '/client') {
      response.setHeader('Location', `/client/${query}`);
      return reply(response, 302, '');
    }
    if (path === '/api/info') {
      // Lets a page on another PC see that this one answers, but not what it says.
      response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      return json(response, { ...info(), local: isOwnAddress(request.socket.remoteAddress) });
    }
    if (path === '/api/games') {
      const url = `http://${request.headers.host}/`;
      return json(response, {
        here: rooms.open().map((game) => ({ ...game, url })),
        network: finder?.list() ?? [],
      });
    }
    const key = assetKey(path);
    const body = key && (await assets(key));
    if (!body) return reply(response, 404, 'Not found.');
    return reply(response, 200, body, typeOf(key));
  }

  const sockets = attachSockets(server, rooms, { checkRequest, limits: socketLimits });
  actualPort = await listen(server, port, host);
  server.on('error', () => {}); // For instance too many open files: keep the running games alive.
  if (discovery) {
    finder = new Discovery({
      games: () => rooms.open(),
      httpPort: actualPort,
      ...(typeof discovery === 'object' ? discovery : {}),
    });
  }
  const sweeper = setInterval(() => rooms.sweep(), 1000);
  sweeper.unref();

  return {
    port: actualPort,
    rooms,
    info,
    localCount: sockets.localCount,
    awayFor: sockets.awayFor,
    async close() {
      clearInterval(sweeper);
      rooms.closeAll('The host closed the game.');
      finder?.announce();
      finder?.close();
      sockets.close();
      server.closeIdleConnections();
      // Connections that never sent a request would keep the server open for ever.
      const force = setTimeout(() => server.closeAllConnections(), 500);
      await new Promise((resolve) => server.close(resolve));
      clearTimeout(force);
    },
  };
}

async function listen(server, wanted, host) {
  const ports =
    wanted === undefined ? Array.from({ length: PORTS_TO_TRY }, (_, i) => DEFAULT_PORT + i).concat(0) : [wanted];
  for (const port of ports) {
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen({ port, host, exclusive: true }, () => {
          server.off('error', reject);
          resolve();
        });
      });
      return server.address().port;
    } catch (error) {
      // Windows reserves some port ranges and answers EACCES for them.
      const taken = error.code === 'EADDRINUSE' || error.code === 'EACCES';
      if (!taken || port === ports.at(-1)) throw error;
    }
  }
  throw new Error('No free port');
}

function json(response, value) {
  reply(response, 200, JSON.stringify(value), 'application/json; charset=utf-8');
}

function reply(response, status, body, type = 'text/plain; charset=utf-8') {
  response.writeHead(status, {
    ...HEADERS,
    ...response.getHeaders(),
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(body),
  });
  response.end(response.req.method === 'HEAD' ? undefined : body);
}
