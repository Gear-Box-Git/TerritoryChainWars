import { WebSocketServer } from 'ws';
import { isOwnAddress, plainAddress } from './network.js';
import { isPlainObject } from './text.js';

export const SOCKET_LIMITS = Object.freeze({
  messageBytes: 4096,
  /** Token bucket: messages a client may send at once, and per second after that. */
  burst: 40,
  perSecond: 15,
  sockets: 200,
  socketsPerAddress: 32,
  heartbeatMs: 10_000,
  /** A connection that asks for nothing is cut. */
  idleMs: 30_000,
  bufferedBytes: 4 * 1024 * 1024,
  /** A page that said `away` really left if it closes this soon. After a failed attempt it stays open. */
  awayWithinMs: 30_000,
});

/** Close codes that tell the page not to reconnect. */
export const CLOSE = Object.freeze({ replaced: 4001, stopped: 4002 });

/**
 * Connects sockets to rooms.
 *
 * Requests carry an `id` and always get `{ t: 'answer', id, ok, ... }`. `ping` has no
 * id and gets `pong`. A socket opened at /ws?presence only shows that a page of the
 * game is open on this PC; `away` on it says that the player goes to another PC's page
 * and will want this one again.
 */
export function attachSockets(server, rooms, { checkRequest, limits: custom = {} }) {
  const limits = { ...SOCKET_LIMITS, ...custom };
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: limits.messageBytes,
    perMessageDeflate: false,
    clientTracking: false,
  });
  const conns = new Set();
  let awaySince = -Infinity;

  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => socket.destroy());
    const status = refusal(request);
    if (status) {
      socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroySoon(); // Do not wait for the other side, which may never hang up.
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => accept(ws, request));
  });

  function refusal(request) {
    const problem = checkRequest(request);
    if (problem) return problem;
    const path = request.url.split('?')[0];
    if (path !== '/ws') return '404 Not Found';
    // Browsers always send Origin, so another site cannot connect from a visitor's browser.
    const { origin, host } = request.headers;
    if (origin !== undefined && origin.toLowerCase() !== `http://${host}`.toLowerCase()) {
      return '403 Forbidden';
    }
    const address = plainAddress(request.socket.remoteAddress);
    const same = [...conns].filter((conn) => conn.address === address).length;
    if (conns.size >= limits.sockets || same >= limits.socketsPerAddress) {
      return '503 Service Unavailable';
    }
    return null;
  }

  function accept(ws, request) {
    const address = plainAddress(request.socket.remoteAddress);
    const conn = {
      ws,
      address,
      local: isOwnAddress(address),
      presence: request.url === '/ws?presence',
      seat: null,
      awayAt: -Infinity,
      alive: true,
      since: Date.now(),
      tokens: limits.burst,
      refilled: Date.now(),
      send(message) {
        if (ws.readyState !== ws.OPEN) return;
        // Someone who stops reading must not fill this PC's memory.
        if (ws.bufferedAmount > limits.bufferedBytes) ws.terminate();
        else ws.send(JSON.stringify(message), () => {});
      },
      drop(reason) {
        ws.close(CLOSE[reason], reason);
      },
    };
    conns.add(conn);
    if (conn.local) awaySince = -Infinity;
    ws.on('pong', () => { conn.alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      conns.delete(conn);
      if (Date.now() - conn.awayAt < limits.awayWithinMs) awaySince = Date.now();
      rooms.disconnected(conn);
    });
    ws.on('message', (data, isBinary) => {
      conn.alive = true;
      if (!spend(conn)) return void ws.close(1008, 'too many messages');
      if (isBinary) return void ws.close(1003, 'text only');
      try {
        receive(conn, data.toString('utf8'));
      } catch (error) {
        // One bad request must never stop everybody's game.
        if (process.env.TCW_DEBUG) console.error(error);
        ws.close(1011, 'internal error');
      }
    });
  }

  function spend(conn) {
    const now = Date.now();
    const earned = ((now - conn.refilled) / 1000) * limits.perSecond;
    conn.tokens = Math.min(limits.burst, conn.tokens + earned) - 1;
    conn.refilled = now;
    return conn.tokens >= 0;
  }

  function receive(conn, text) {
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return void conn.ws.close(1007, 'not JSON');
    }
    if (!isPlainObject(message)) return void conn.ws.close(1007, 'not an object');
    if (message.t === 'ping') return void conn.send({ t: 'pong' });
    if (message.t === 'away' && conn.presence && conn.local) {
      conn.awayAt = Date.now();
      return undefined;
    }
    const { id } = message;
    if (!Number.isSafeInteger(id) || id < 0) return void conn.ws.close(1007, 'no id');
    conn.send({ t: 'answer', id, ...handle(conn, message) });
  }

  function handle(conn, message) {
    if (conn.presence) return { ok: false, code: 'unknown', message: 'Unknown request.' };
    if (['host', 'join', 'resume'].includes(message.t) && conn.seat) {
      return { ok: false, code: 'seated', message: 'You are already in a game.' };
    }
    switch (message.t) {
      case 'host':
        return rooms.host(conn, { name: message.name, options: message.options, address: conn.address });
      case 'join':
        return rooms.join(conn, message);
      case 'resume':
        return rooms.resume(conn, message);
      case 'act':
        return rooms.act(conn, message.action);
      case 'rematch':
        return rooms.rematch(conn);
      case 'leave':
        return rooms.leave(conn);
      default:
        return { ok: false, code: 'unknown', message: 'Unknown request.' };
    }
  }

  const heartbeat = setInterval(() => {
    for (const conn of conns) {
      if (!conn.alive) {
        conn.ws.terminate();
        continue;
      }
      if (conn.seat) conn.since = Date.now();
      else if (!conn.presence && Date.now() - conn.since > limits.idleMs) {
        conn.ws.close(1000, 'idle');
        continue;
      }
      conn.alive = false;
      conn.ws.ping(() => {});
    }
  }, limits.heartbeatMs);
  heartbeat.unref();

  return {
    /** Pages of the game that are open on this PC. */
    localCount: () => [...conns].filter((conn) => conn.local).length,
    /** Milliseconds since this PC's player left for another PC's page. */
    awayFor: () => Date.now() - awaySince,
    close() {
      clearInterval(heartbeat);
      for (const conn of conns) conn.drop('stopped');
      setTimeout(() => conns.forEach((conn) => conn.ws.terminate()), 500).unref();
    },
  };
}
