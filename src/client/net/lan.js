import { Link, onServer, socketUrl } from './link.js';
import { readSeat, writeSeat } from './seat.js';

const APP_ID = 'territory-chain-wars';
const DEFAULT_PORT = 4747;

/** A match against a player on another PC. See "Session" in docs/ARCHITECTURE.md. */
class LanSession extends EventTarget {
  kind = 'lan';
  #link;

  constructor(link, you, { state, names, score }) {
    super();
    this.#link = link;
    this.you = you;
    this.state = state;
    this.names = names;
    this.score = score;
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
    if (t === 'peer') {
      const { connected, rematch, left } = message;
      this.peer = { connected, rematch, left };
      this.emit('peer', this.peer);
      return;
    }
    const wasOver = this.state.result !== null;
    this.state = message.state;
    this.score = message.score ?? this.score;
    this.names = message.names ?? this.names;
    const { state } = this;
    if (t === 'update') {
      this.emit('update', { action: message.action, events: message.events, state });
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

  constructor(link, { code, urls, you, options }) {
    super();
    this.#link = link;
    Object.assign(this, { code, urls, you, options });
    link.addEventListener('message', ({ detail }) => this.#receive(detail));
    link.addEventListener('welcome', () => this.session?.emit('link', { connected: true }));
    link.addEventListener('lost', () => this.session?.emit('link', { connected: false }));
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
      this.session = new LanSession(this.#link, this.you, message);
      this.dispatchEvent(new CustomEvent('ready', { detail: { session: this.session } }));
    }
  }
}

/**
 * Takes a seat. The promise settles before `ready` is sent, so whoever awaits it has
 * time to listen: the match comes in a later message.
 */
function takeSeat(request) {
  if (!onServer()) {
    return Promise.reject(problem('no-server', 'LAN games need the game program on one of the PCs.'));
  }
  return new Promise((resolve, reject) => {
    let seat = null;
    const link = new Link(() => (seat ? { t: 'resume', ...seat } : request));
    const failed = ({ detail }) => reject(problem(detail.code ?? 'offline', detail.message));
    link.addEventListener('end', failed);
    link.addEventListener(
      'welcome',
      ({ detail }) => {
        link.removeEventListener('end', failed);
        seat = { code: detail.code, token: detail.token };
        writeSeat(seat);
        resolve(new Lobby(link, detail));
      },
      { once: true },
    );
  });
}

function problem(code, message) {
  return Object.assign(new Error(message), { code });
}

/** Opens a game on this server. Whoever hosts plays Blue. */
export function hostGame({ name, options }) {
  return takeSeat({ t: 'host', name, options });
}

/** Joins a game on this server. Rejects with a message that can be shown. */
export function joinGame({ code, name }) {
  return takeSeat({ t: 'join', code: String(code ?? '').slice(0, 20), name });
}

/** Returns to the game this window was in, or resolves to null. */
export async function resumeGame() {
  const seat = readSeat();
  if (!seat || !onServer()) return null;
  try {
    return await takeSeat({ t: 'resume', ...seat });
  } catch (error) {
    if (error.code !== 'offline') writeSeat(null);
    return null;
  }
}

/** Open games on this server, and on other PCs in the network. */
export async function listGames() {
  const { here, network } = await getJson('/api/games');
  return { here, network };
}

/** Rejects quickly when this page does not come from a game server. */
export async function serverInfo() {
  const info = await getJson('/api/info');
  if (info?.app !== APP_ID) throw problem('no-server', 'This page was not opened from the game program.');
  if (info.local) showPresence();
  return { urls: info.urls, lan: info.lan, name: info.name };
}

async function getJson(path) {
  if (!onServer()) throw problem('no-server', 'This page was not opened from the game program.');
  const response = await fetch(new URL(path, location.href), { cache: 'no-store', signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw problem('no-server', 'The game program does not answer.');
  return response.json();
}

let presence = null;

/**
 * Keeps a silent connection open while this page is. The game program on this PC
 * ends itself once no page of the game is left.
 */
function showPresence(wait = 1000) {
  if (presence) return;
  presence = new WebSocket(socketUrl('/ws?presence'));
  presence.onopen = () => { wait = 1000; };
  presence.onclose = () => {
    setTimeout(() => {
      presence = null;
      showPresence(Math.min(wait * 2, 30_000));
    }, wait);
  };
}

/**
 * The address that opens the same game on the PC that hosts it. The program on this
 * PC is told to stay, because the player comes back to it after the match.
 * @param {string|{url: string, code?: string}} target  An address as a player types it
 *   (`192.168.1.20`, `192.168.1.20:4747`, `http://…`), or a game from `listGames`.
 */
export function remoteJoinUrl(target, { name, code } = {}) {
  const typed = (typeof target === 'string' ? target : target?.url ?? '').trim();
  let url;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(typed) ? typed : `http://${typed}`);
  } catch {
    url = null;
  }
  if (!url || url.protocol !== 'http:' || !url.hostname) {
    throw problem('address', 'That is not an address. It looks like 192.168.1.20:4747.');
  }
  if (presence?.readyState === 1) presence.send('{"t":"away"}');
  // Without a port the player means the game, not a web server on port 80.
  const port = url.port || (/:80(\/|$)/.test(typed) ? 80 : DEFAULT_PORT);
  const query = new URLSearchParams();
  const wanted = code ?? target?.code;
  if (wanted) query.set('join', wanted);
  if (name) query.set('name', name);
  const suffix = query.size ? `?${query}` : '';
  return `http://${url.hostname}:${port}/client/${suffix}`;
}
