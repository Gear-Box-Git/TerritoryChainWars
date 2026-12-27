import { TurnClock } from '../../engine/index.js';
import { cleanName } from '../../engine/text.js';
import { Link } from './link.js';
import { writeSeat } from './seat.js';

/** The other PC may run anything, so its names are cleaned here too. */
const cleanNames = (names) => [null, cleanName(names?.[1]) || 'Blue', cleanName(names?.[2]) || 'Red'];

/** A match against a player on another PC. See "Session" in docs/ARCHITECTURE.md. */
class RemoteSession extends EventTarget {
  #link;

  constructor(link, you, { state, names, score, clock }, kind) {
    super();
    this.kind = kind;
    this.#link = link;
    this.you = you;
    this.state = state;
    this.names = cleanNames(names);
    this.score = score;
    /** Time left for the current turn as the host counts it, or null without a limit. */
    this.clock = TurnClock.from(clock);
    /** The opponent's status, for a screen that opens after the `peer` event. */
    this.peer = { connected: true, rematch: false, left: false };
  }

  canAct() {
    return this.#link.connected && !this.state.result && this.state.current === this.you;
  }

  send(action) {
    return this.#link.request({ t: 'act', action });
  }

  canUndo() {
    return false;
  }

  async undo() {
    return { ok: false };
  }

  rematch() {
    return this.#link.request({ t: 'rematch' });
  }

  leave() {
    writeSeat(null);
    this.#link.leave();
  }

  /** @internal Called by the lobby with what the server sent. */
  receive(message) {
    const { t } = message;
    this.clock = TurnClock.from(message.clock);
    if (t === 'peer') {
      const { connected, rematch, left } = message;
      this.peer = { connected, rematch, left };
      this.emit('peer', this.peer);
      return;
    }
    const wasOver = this.state.result !== null;
    this.state = message.state;
    this.score = message.score ?? this.score;
    if (message.names) this.names = cleanNames(message.names);
    const { state } = this;
    if (t === 'update') {
      this.emit('update', { action: message.action, events: message.events, state, timeUp: message.timeUp === true });
    } else if (t === 'start' || (wasOver && !state.result)) {
      // The second case is a rematch that began while this PC was cut off.
      this.peer = { ...this.peer, rematch: false };
      this.emit('start', { state });
    } else {
      this.emit('sync', { state });
    }
  }

  /** @internal */
  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

/** A seat at a table, from waiting for the opponent until the series ends. */
class Lobby extends EventTarget {
  session = null;
  #link;

  constructor(link, { code, urls, you, options }, online) {
    super();
    this.#link = link;
    Object.assign(this, { code, urls, you, options, online });
    link.addEventListener('message', ({ detail }) => this.#receive(detail));
    link.addEventListener('welcome', () => this.session?.emit('link', { connected: true }));
    link.addEventListener('lost', () => {
      // The host stops the clock of a player who is cut off.
      this.session?.clock?.pause();
      this.session?.emit('link', { connected: false });
    });
    link.addEventListener('end', ({ detail }) => {
      writeSeat(null);
      (this.session ?? this).dispatchEvent(
        new CustomEvent('closed', { detail: { message: detail.message } }),
      );
    });
  }

  cancel() {
    writeSeat(null);
    this.#link.leave();
  }

  #receive(message) {
    if (this.session) {
      this.session.receive(message);
    } else if (message.t === 'start' || message.t === 'sync') {
      this.session = new RemoteSession(this.#link, this.you, message, this.online ? 'online' : 'lan');
      this.dispatchEvent(new CustomEvent('ready', { detail: { session: this.session } }));
    }
  }
}

/**
 * Takes a seat. The promise settles before `ready` is sent, so whoever awaits it has
 * time to listen: the match comes in a later message.
 * @param {object} request  `host`, `join` or `resume`, as src/engine/rooms.js takes it.
 * @param {object} how
 * @param {() => WebSocket} how.open  Opens a connection, or something that acts like one.
 * @param {boolean} [how.online]      True for a match over the internet.
 * @param {number} [how.connectMs]    How long one attempt to connect may take.
 * @param {number[]} [how.retryMs]    Pauses before each new attempt after a loss.
 */
export function takeSeat(request, { online = false, ...connection }) {
  return new Promise((resolve, reject) => {
    let seat = null;
    const link = new Link(() => (seat ? { ...request, t: 'resume', ...seat } : request), connection);
    const failed = ({ detail }) => reject(problem(detail.code ?? 'offline', detail.message));
    link.addEventListener('end', failed);
    link.addEventListener(
      'welcome',
      ({ detail }) => {
        link.removeEventListener('end', failed);
        seat = { code: detail.code, token: detail.token };
        writeSeat({ ...seat, online });
        resolve(new Lobby(link, detail, online));
      },
      { once: true },
    );
  });
}

export function problem(code, message) {
  return Object.assign(new Error(message), { code });
}
