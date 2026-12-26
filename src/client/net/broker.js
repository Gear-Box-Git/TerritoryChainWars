import { problem } from './lobby.js';

/**
 * Outside services that help two PCs find each other. No move of a match passes
 * through them. The broker is the free public one of the PeerJS project: it takes the
 * first two messages between the PCs, and accepts only messages shaped like those of the
 * PeerJS library. The STUN servers tell a PC its own internet address.
 *
 * The broker's address is also in the Content-Security-Policy in src/server/app.js.
 */
export const SERVICE = {
  broker: 'wss://0.peerjs.com/peerjs?key=peerjs',
  iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }],
};

const RETRY_MS = [1000, 2000, 5000, 10_000, 20_000];
const OPEN_MS = 8000;
/** The broker says nothing when a known id returns, so silence on an open socket is a yes. */
const SILENCE_MS = 3000;
const HEARTBEAT_MS = 5000;

const UNREACHABLE = 'The service that connects players over the internet could not be reached. Check your internet connection and try again.';

/** Random letters that nobody can guess. */
export const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0')).join('');

/**
 * A name at the broker, under which others can send this page a message.
 * Events: `message` (`{ type, src, payload }`), `lost` and `back`.
 */
export class Broker extends EventTarget {
  connected = false;
  #socket = null;
  #closed = false;
  #tries = 0;
  #retry = 0;
  #beat = 0;

  /** @param {string} token  Proves after a reload that the name is still ours. */
  constructor(id, token = newId()) {
    super();
    this.id = id;
    this.token = token;
  }

  /** Takes the name. Rejects with the code `taken` or `offline`. */
  open() {
    return new Promise((resolve, reject) => {
      const url = `${SERVICE.broker}&id=${encodeURIComponent(this.id)}&token=${this.token}`;
      let socket;
      try {
        socket = new WebSocket(url);
      } catch {
        reject(problem('offline', UNREACHABLE));
        return;
      }
      this.#socket = socket;
      let silence = 0;
      const fail = (code) => {
        clearTimeout(timeout);
        clearTimeout(silence);
        socket.onmessage = null;
        socket.onclose = null;
        socket.close();
        if (this.#socket === socket) this.#socket = null;
        reject(problem(code, UNREACHABLE));
      };
      const timeout = setTimeout(() => fail('offline'), OPEN_MS);
      const ready = () => {
        if (this.connected || this.#socket !== socket) return;
        clearTimeout(timeout);
        clearTimeout(silence);
        this.connected = true;
        this.#tries = 0;
        this.#beat = setInterval(() => socket.send('{"type":"HEARTBEAT"}'), HEARTBEAT_MS);
        resolve();
      };
      socket.onopen = () => { silence = setTimeout(ready, SILENCE_MS); };
      socket.onmessage = ({ data }) => {
        let message;
        try {
          message = JSON.parse(data);
        } catch {
          return;
        }
        if (message?.type === 'OPEN') ready();
        else if (message?.type === 'ID-TAKEN') fail('taken');
        else if (message?.type === 'ERROR') fail('offline');
        else if (message?.type) this.#emit('message', message);
      };
      socket.onclose = () => {
        if (!this.connected) return void fail('offline');
        clearInterval(this.#beat);
        this.connected = false;
        this.#socket = null;
        if (!this.#closed) this.#emit('lost');
      };
    });
  }

  /** Takes the name and keeps it: comes back by itself after every interruption. */
  async keep() {
    this.addEventListener('lost', () => this.#return());
    try {
      await this.open();
    } catch (error) {
      if (this.#closed) return;
      this.#emit('lost');
    }
  }

  /** Like `keep`, but only once the name is ours. Rejects if that fails. */
  async claim() {
    await this.open();
    this.addEventListener('lost', () => this.#return());
  }

  #return() {
    clearTimeout(this.#retry);
    const wait = RETRY_MS[Math.min(this.#tries, RETRY_MS.length - 1)];
    this.#tries += 1;
    this.#retry = setTimeout(async () => {
      try {
        await this.open();
        this.#emit('back');
      } catch {
        if (!this.#closed) this.#return();
      }
    }, wait);
  }

  send(type, dst, payload) {
    if (this.connected) this.#socket.send(JSON.stringify({ type, dst, payload }));
  }

  close() {
    this.#closed = true;
    clearTimeout(this.#retry);
    clearInterval(this.#beat);
    this.#socket?.close();
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}
