const RETRY_MS = [250, 500, 1000, 2000, 3000];
const CONNECT_MS = 5000;
const PING_MS = 5000;
/** A little longer than the server keeps a seat, so its answer decides. */
const GIVE_UP_MS = 6 * 60_000;

// Close codes from src/server/socket.js after which reconnecting makes no sense.
const FINAL = {
  4001: 'This game was opened in another window.',
  4002: 'The host closed the game.',
};

export const UNREACHABLE = { ok: false, code: 'offline', message: 'No connection to the host.' };

export function onServer() {
  return typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:');
}

export function socketUrl(path = '/ws') {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`;
}

/**
 * One connection to the host that heals itself. `open()` returns a WebSocket, or an
 * object that acts like one, such as a PeerSocket.
 *
 * `greet()` returns the request that takes the seat; it is sent on every new
 * connection. Events: `welcome` (the seat is ours, `detail` is the answer),
 * `message`, `lost`, and `end` (`detail.message`), after which the link is dead.
 */
export class Link extends EventTarget {
  connected = false;
  #greet;
  #open;
  #connectMs;
  #retryMs;
  #socket = null;
  #pending = new Map();
  #nextId = 1;
  #ended = false;
  #welcomed = false;
  #tries = 0;
  #lostAt = 0;
  #retry = 0;
  #pinger = 0;

  constructor(greet, { open, connectMs = CONNECT_MS, retryMs = RETRY_MS }) {
    super();
    this.#greet = greet;
    this.#open = open;
    this.#connectMs = connectMs;
    this.#retryMs = retryMs;
    this.#connect();
    globalThis.addEventListener?.('online', this.#hurry);
    globalThis.document?.addEventListener('visibilitychange', this.#hurry);
  }

  /** Sends a request. Resolves with the server's answer, or with UNREACHABLE. */
  request(message) {
    if (!this.connected) return Promise.resolve(UNREACHABLE);
    return this.#ask(message);
  }

  /** Says goodbye and stops. No `end` event follows. */
  leave() {
    if (this.#ended) return;
    if (this.connected) this.#ask({ t: 'leave' });
    this.#stop();
  }

  #ask(message) {
    const id = this.#nextId++;
    return new Promise((resolve) => {
      this.#pending.set(id, resolve);
      this.#socket.send(JSON.stringify({ ...message, id }));
    });
  }

  #connect() {
    let socket;
    try {
      socket = this.#open();
    } catch {
      setTimeout(() => this.#end('The host could not be reached.'));
      return;
    }
    this.#socket = socket;
    const timeout = setTimeout(() => this.#dropped(socket), this.#connectMs);
    socket.onopen = async () => {
      if (socket !== this.#socket) return;
      let unheard = 0;
      // What arrives together with the answer waits until the owner has had time to listen.
      let early = [];
      const receive = (message) => {
        if (socket !== this.#socket) return;
        if (early && message.t !== 'answer') early.push(message);
        else this.#receive(message);
      };
      socket.onmessage = ({ data }) => {
        unheard = 0;
        receive(JSON.parse(data));
      };
      // Browsers do not show the server's heartbeat, and a pulled cable closes nothing.
      this.#pinger = setInterval(() => {
        if (unheard >= 2) return this.#dropped(socket);
        unheard += 1;
        return socket.send('{"t":"ping"}');
      }, PING_MS);
      const answer = await this.#ask(this.#greet());
      if (socket !== this.#socket) return;
      if (answer === UNREACHABLE) return;
      clearTimeout(timeout);
      if (!answer.ok) {
        this.#end(answer.message, answer.code);
        return;
      }
      this.connected = true;
      this.#welcomed = true;
      this.#tries = 0;
      this.#lostAt = 0;
      this.#emit('welcome', answer);
      setTimeout(() => {
        const waiting = early;
        early = null;
        waiting.forEach(receive);
      });
    };
    socket.onclose = ({ code, problem }) => {
      clearTimeout(timeout);
      if (socket !== this.#socket) return;
      if (FINAL[code]) this.#end(FINAL[code]);
      else this.#dropped(socket, problem);
    };
  }

  #receive(message) {
    if (message.t === 'pong') return;
    if (message.t === 'answer') {
      const { t, id, ...answer } = message;
      this.#pending.get(id)?.(answer);
      this.#pending.delete(id);
    } else if (message.t === 'closed') {
      this.#end(message.message || 'The game is over.');
    } else {
      this.#emit('message', message);
    }
  }

  /** `problem` says in words why the connection never came about, if that is known. */
  #dropped(socket, problem) {
    if (socket !== this.#socket) return;
    this.#release();
    if (!this.#welcomed) return void this.#end(problem ?? 'The host could not be reached.');
    const wasConnected = this.connected;
    this.connected = false;
    this.#lostAt ||= Date.now();
    if (wasConnected) this.#emit('lost');
    if (this.#ended) return; // A listener left the game.
    if (Date.now() - this.#lostAt > GIVE_UP_MS) return void this.#end('The connection to the host was lost.');
    const wait = this.#retryMs[Math.min(this.#tries, this.#retryMs.length - 1)];
    this.#tries += 1;
    this.#retry = setTimeout(() => this.#connect(), wait * (0.8 + Math.random() * 0.4));
  }

  #hurry = () => {
    if (this.#ended || this.#socket || globalThis.document?.hidden) return;
    clearTimeout(this.#retry);
    this.#connect();
  };

  #end(message, code) {
    if (this.#ended) return;
    this.#stop();
    this.#emit('end', { message, code });
  }

  #stop() {
    this.#ended = true;
    this.connected = false;
    clearTimeout(this.#retry);
    globalThis.removeEventListener?.('online', this.#hurry);
    globalThis.document?.removeEventListener('visibilitychange', this.#hurry);
    this.#release();
  }

  /** Lets go of the socket and settles what still waits for an answer. */
  #release() {
    clearInterval(this.#pinger);
    const socket = this.#socket;
    this.#socket = null;
    if (socket) socket.close(); // Sends what is queued first, a goodbye for example.
    for (const resolve of this.#pending.values()) resolve(UNREACHABLE);
    this.#pending.clear();
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}
