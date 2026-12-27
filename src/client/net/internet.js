import { Rooms, normaliseCode } from '../../engine/rooms.js';
import { isPlainObject } from '../../engine/text.js';
import { Broker } from './broker.js';
import { takeSeat } from './lobby.js';
import { answer, brokerId, dial } from './peer.js';
import { readSeat, readTable, writeSeat, writeTable } from './seat.js';

/** Raise this when the messages or the rules change, so that unequal versions do not meet. */
const VERSION = 2;
const CODE_LENGTH = 6;
/** Long enough to find the host, exchange addresses and try every way through. */
const CONNECT_MS = 28_000;
/** Slower than on a LAN, out of courtesy to the broker. */
const RETRY_MS = [500, 2000, 4000, 8000, 12_000];
const REPLACED = 4001;

const LIMITS = {
  messageLength: 4096,
  /** Token bucket: messages a guest may send at once, and per second after that. */
  burst: 40,
  perSecond: 15,
  guests: 4,
  /** A guest's page sends something every few seconds. */
  silentMs: 25_000,
};

/** Whether this page can play over the internet. Pages inside another site mostly may not connect. */
export function canPlayOnline() {
  return typeof RTCPeerConnection === 'function' && window.top === window;
}

/** "BCDFGH" as people read it out: "BCD-FGH". */
export const spacedCode = (code) => code.replace(/^(...)(...)$/, '$1-$2');

/**
 * The host's side of an internet match. It keeps the rules, like the game program does
 * for a LAN match: the guest comes in through a PeerSocket, the host through a
 * connection that never leaves the page.
 */
class Table {
  /** Called with false when the broker is lost, and with true when it is back. */
  onservice = () => {};
  #rooms = new Rooms({
    limits: { codeLength: CODE_LENGTH },
    onChange: () => (this.#rooms.busy ? this.#changed() : this.close()),
  });
  #guests = new Set();
  #broker = null;
  #code = '';
  #closed = false;
  #sweeper = setInterval(() => this.#sweep(), 1000);

  /** Lets others find the room. Rejects if the broker cannot be reached or knows the code already. */
  async open(code) {
    this.#announce(code);
    await this.#broker.claim();
    this.#save();
  }

  /** Carries on after a reload. */
  restore({ room, brokerToken }) {
    this.#rooms.restore(room);
    this.#announce(room.code, brokerToken);
    this.#broker.keep();
  }

  #announce(code, token) {
    this.#code = code;
    this.#broker = new Broker(brokerId(code), token);
    this.#broker.addEventListener('message', ({ detail }) => {
      if (detail.type === 'OFFER' && isPlainObject(detail.payload)) this.#admit(detail);
    });
    this.#broker.addEventListener('lost', () => this.onservice(false));
    this.#broker.addEventListener('back', () => this.onservice(true));
  }

  /** The host's own connection. */
  connect() {
    const socket = {
      onopen: null,
      onmessage: null,
      onclose: null,
      send: (text) => {
        const message = JSON.parse(text);
        if (message.t === 'ping') return void conn.send({ t: 'pong' });
        const { id } = message;
        conn.send({ t: 'answer', id, ...this.#rooms.request(conn, message) });
        this.#changed();
        if (message.t === 'leave') this.close();
      },
      close: () => this.#rooms.disconnected(conn),
    };
    const conn = {
      seat: null,
      send(message) {
        const data = JSON.stringify(message);
        queueMicrotask(() => socket.onmessage?.({ data }));
      },
      drop: (reason) => socket.onclose?.({ code: reason === 'replaced' ? REPLACED : undefined }),
    };
    queueMicrotask(() => socket.onopen?.());
    return socket;
  }

  #admit(offer) {
    if (this.#guests.size >= LIMITS.guests) return;
    const socket = answer(this.#broker, offer, { maxText: LIMITS.messageLength });
    const guest = { socket, heard: Date.now(), tokens: LIMITS.burst, refilled: Date.now() };
    const conn = {
      seat: null,
      send: (message) => socket.send(JSON.stringify(message)),
      drop: (reason) => socket.close(reason === 'replaced' ? REPLACED : undefined),
    };
    this.#guests.add(guest);
    socket.onmessage = ({ data }) => {
      guest.heard = Date.now();
      if (!spend(guest)) return void socket.close();
      try {
        this.#receive(conn, JSON.parse(data));
      } catch {
        socket.close(); // Not from a copy of this game.
      }
    };
    socket.onclose = () => {
      this.#guests.delete(guest);
      this.#rooms.disconnected(conn);
    };
  }

  #receive(conn, message) {
    if (message.t === 'ping') return void conn.send({ t: 'pong' });
    const { id } = message;
    if (!Number.isSafeInteger(id)) throw new Error('no id');
    conn.send({ t: 'answer', id, ...this.#answerGuest(conn, message) });
    this.#changed();
  }

  #answerGuest(conn, message) {
    if (message.t === 'host') return { ok: false, code: 'unknown', message: 'Unknown request.' };
    if ((message.t === 'join' || message.t === 'resume') && message.version !== VERSION) {
      return { ok: false, code: 'version', message: 'You and the host have different versions of the game. Both of you need the latest one.' };
    }
    return this.#rooms.request(conn, message);
  }

  #sweep() {
    this.#rooms.sweep();
    for (const { socket, heard } of [...this.#guests]) {
      if (Date.now() - heard > LIMITS.silentMs) socket.fail();
    }
  }

  /** Remembers the room for a reload, once a new match has been dealt or a turn has run out. */
  #changed() {
    setTimeout(() => this.#save());
  }

  #save() {
    const room = this.#rooms.snapshot(this.#code);
    if (room) writeTable({ room, brokerToken: this.#broker.token });
  }

  close() {
    if (this.#closed) return;
    this.#closed = true;
    clearInterval(this.#sweeper);
    this.#rooms.closeAll('The host left the match.');
    writeTable(null);
    this.#broker?.close();
    for (const { socket } of [...this.#guests]) socket.close();
  }
}

function spend(guest) {
  const now = Date.now();
  const earned = ((now - guest.refilled) / 1000) * LIMITS.perSecond;
  guest.tokens = Math.min(LIMITS.burst, guest.tokens + earned) - 1;
  guest.refilled = now;
  return guest.tokens >= 0;
}

/** Tells the waiting room how the broker is doing, through the event `service`. */
function report(table, lobby) {
  table.onservice = (connected) => lobby.dispatchEvent(new CustomEvent('service', { detail: { connected } }));
  return lobby;
}

/** Opens a game that a friend can join from anywhere with its code. The host plays Blue. */
export async function hostOnline({ name, options }) {
  for (let tries = 1; ; tries += 1) {
    const table = new Table();
    let lobby;
    try {
      lobby = await takeSeat({ t: 'host', name, options }, { open: () => table.connect(), online: true });
      await table.open(lobby.code);
      return report(table, lobby);
    } catch (error) {
      lobby?.cancel();
      table.close();
      // Somebody else in the world has a game with the same code.
      if (error.code !== 'taken' || tries === 3) throw error;
    }
  }
}

const guestSeat = (request) =>
  takeSeat({ ...request, version: VERSION }, { open: () => dial(request.code), online: true, connectMs: CONNECT_MS, retryMs: RETRY_MS });

/** Joins a friend's game. Rejects with a message that can be shown. */
export async function joinOnline({ code, name }) {
  const clean = normaliseCode(code);
  if (clean.length !== CODE_LENGTH) throw new Error(`A game code has ${CODE_LENGTH} letters and digits, like BCD-FGH.`);
  return guestSeat({ t: 'join', code: clean, name });
}

/** Returns to the internet game this window was in, or resolves to null. */
export async function resumeOnline() {
  const seat = readSeat();
  if (!seat?.online) return null;
  const { code, token } = seat;
  const saved = readTable();
  try {
    if (saved?.room.code !== code) return await guestSeat({ t: 'resume', code, token });
    const table = new Table();
    table.restore(saved);
    return report(table, await takeSeat({ t: 'resume', code, token }, { open: () => table.connect(), online: true }));
  } catch (error) {
    if (error.code !== 'offline') writeSeat(null);
    return null;
  }
}
