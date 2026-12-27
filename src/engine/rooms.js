import { ACTION, TurnClock, applyAction, cleanOptions, createGame, MAPS, RANDOM_MAP_ID } from './index.js';
import { cleanName, isPlainObject } from './text.js';

// No vowels, so codes never spell words, and nothing that looks like something else.
const ALPHABET = 'BCDFGHJKMNPQRTVWXY346789';
const COLOURS = [null, 'Blue', 'Red'];

export const LIMITS = Object.freeze({
  codeLength: 4,
  rooms: 60,
  roomsPerAddress: 8,
  /** How long a seat is kept for a player who lost the connection. */
  graceMs: 5 * 60_000,
  /** The same while the room still waits for a second player. */
  lobbyGraceMs: 60_000,
  /** A room nobody touches is dropped, even with both players connected. */
  idleMs: 3 * 60 * 60_000,
});

const refuse = (code, message) => ({ ok: false, code, message });

const randomBytes = (count) => crypto.getRandomValues(new Uint8Array(count));

function randomLetter() {
  // Bytes past the last full round of the alphabet would favour its first letters.
  const end = 256 - (256 % ALPHABET.length);
  for (;;) {
    const [byte] = randomBytes(1);
    if (byte < end) return ALPHABET[byte % ALPHABET.length];
  }
}

const newToken = () => Array.from(randomBytes(24), (byte) => byte.toString(16).padStart(2, '0')).join('');

export function normaliseCode(raw) {
  if (typeof raw !== 'string' || raw.length > 20) return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * All matches on this server, or the one match that a page hosts over the internet.
 * It knows nothing about sockets: a connection is any object with `send(message)` and
 * `drop(reason)`.
 */
export class Rooms {
  constructor({ limits = {}, urls = () => [], onChange = () => {}, now = Date.now } = {}) {
    this.limits = { ...LIMITS, ...limits };
    this.urls = urls;
    this.onChange = onChange;
    this.now = now;
    this.byCode = new Map();
  }

  /** Handles one request of a client and returns the answer. */
  request(conn, message) {
    if (['host', 'join', 'resume'].includes(message.t) && conn.seat) {
      return refuse('seated', 'You are already in a game.');
    }
    switch (message.t) {
      case 'host':
        return this.host(conn, { name: message.name, options: message.options, address: conn.address });
      case 'join':
        return this.join(conn, message);
      case 'resume':
        return this.resume(conn, message);
      case 'act':
        return this.act(conn, message.action);
      case 'rematch':
        return this.rematch(conn);
      case 'leave':
        return this.leave(conn);
      default:
        return refuse('unknown', 'Unknown request.');
    }
  }

  host(conn, { name, options, address = '' }) {
    if (!isPlainObject(options)) return refuse('options', 'Those match settings are not valid.');
    const clean = cleanOptions(options);
    if (!clean) return refuse('options', 'Those match settings are not valid.');
    if (this.byCode.size >= this.limits.rooms) return refuse('full', 'This PC is hosting too many games.');
    const mine = [...this.byCode.values()].filter((room) => room.address === address).length;
    if (mine >= this.limits.roomsPerAddress) return refuse('full', 'You have too many games open.');

    const room = {
      code: this.#newCode(),
      address,
      options: clean,
      seats: [null, this.#seat(conn, name, 1), null],
      state: null,
      first: 1,
      score: [null, 0, 0],
      /** Time left for the current turn, or null in a match without a turn limit. */
      clock: null,
      timer: 0,
      touched: this.now(),
    };
    this.byCode.set(room.code, room);
    conn.seat = { room, player: 1 };
    this.onChange();
    return this.#welcome(room, 1);
  }

  join(conn, { code, name }) {
    const room = this.byCode.get(normaliseCode(code));
    if (!room) return refuse('not-found', 'No open game has that code.');
    if (room.seats[2]) return refuse('taken', 'That game already has two players.');
    room.seats[2] = this.#seat(conn, name, 2);
    conn.seat = { room, player: 2 };
    const answer = this.#welcome(room, 2);
    // The answer has to reach the new player before the match does.
    queueMicrotask(() => this.byCode.get(room.code) === room && this.#start(room));
    this.onChange();
    return answer;
  }

  /** Gives a seat back to a player who reloaded the page or lost the connection. */
  resume(conn, { code, token }) {
    const room = this.byCode.get(normaliseCode(code));
    const player = [1, 2].find((p) => typeof token === 'string' && room?.seats[p]?.token === token);
    if (!player || room.seats[player].left) return refuse('gone', 'That game is no longer running.');
    const seat = room.seats[player];
    const previous = seat.conn;
    seat.conn = conn;
    seat.lostAt = 0;
    conn.seat = { room, player };
    room.touched = this.now();
    if (previous && previous !== conn) {
      previous.seat = null;
      previous.drop('replaced');
    }
    this.#runClock(room);
    const answer = this.#welcome(room, player);
    queueMicrotask(() => {
      if (seat.conn !== conn || !room.state) return;
      conn.send({ t: 'sync', ...this.#snapshot(room) });
      this.#tellPeerStatus(room, 3 - player);
    });
    this.#tellPeerStatus(room, player);
    this.onChange();
    return answer;
  }

  act(conn, action) {
    const { room, player } = conn.seat ?? {};
    if (!room) return refuse('no-seat', 'You are not in a game.');
    if (!room.state) return refuse('waiting', 'The match has not started.');
    if (!isPlainObject(action)) return refuse('unknown', 'Unknown action.');
    // Take only the known fields: the action is passed on to the other player.
    const move = { type: action.type };
    if (action.index !== undefined) move.index = action.index;
    const problem = this.#play(room, move, player);
    if (problem) return problem;
    room.touched = this.now();
    return { ok: true };
  }

  /** Plays an action and tells both players. Returns a refusal, or null. */
  #play(room, move, player, { timeUp = false } = {}) {
    const { turn } = room.state;
    const result = applyAction(room.state, move, player);
    if (!result.ok) return refuse(result.code, result.message);
    room.state = result.state;
    if (result.state.turn !== turn || result.state.result) this.#dealClock(room);
    if (result.state.result && result.state.result.winner !== 3) {
      room.score[result.state.result.winner] += 1;
    }
    this.#broadcast(room, {
      t: 'update',
      action: move,
      player,
      events: result.events,
      state: result.state,
      score: room.score,
      clock: room.clock,
      timeUp,
    });
    return null;
  }

  /** Gives the current player a fresh clock, if the match has a turn limit. */
  #dealClock(room) {
    const { options, result } = room.state;
    room.clock = options.turnLimit && !result ? new TurnClock(options.turnLimit * 1000, this.now) : null;
    this.#runClock(room);
  }

  /** The clock runs only while the player whose turn it is has a connection. */
  #runClock(room) {
    clearTimeout(room.timer);
    if (!room.clock) return;
    if (!room.seats[room.state.current].conn) {
      room.clock.pause();
      return;
    }
    room.clock.start();
    room.timer = setTimeout(() => this.#checkClock(room), room.clock.left);
    room.timer.unref?.();
  }

  #checkClock(room) {
    if (room.clock.left > 0) return this.#runClock(room);
    // This does not count as somebody touching the room, or two absent players would keep it forever.
    this.#play(room, { type: ACTION.END }, room.state.current, { timeUp: true });
    return this.onChange();
  }

  rematch(conn) {
    const { room, player } = conn.seat ?? {};
    if (!room) return refuse('no-seat', 'You are not in a game.');
    if (!room.state?.result) return refuse('playing', 'The match is not over yet.');
    if (room.seats[3 - player].left) return refuse('left', 'The other player has left.');
    room.seats[player].rematch = true;
    room.touched = this.now();
    if (room.seats[3 - player].rematch) {
      room.first = 3 - room.first;
      this.#start(room);
    } else {
      this.#tellPeerStatus(room, player);
    }
    return { ok: true };
  }

  leave(conn) {
    const { room, player } = conn.seat ?? {};
    if (!room) return { ok: true };
    conn.seat = null;
    this.#vacate(room, player);
    return { ok: true };
  }

  /** The connection dropped without a goodbye: keep the seat for a while. */
  disconnected(conn) {
    const { room, player } = conn.seat ?? {};
    conn.seat = null;
    if (!room || room.seats[player].conn !== conn) return;
    room.seats[player].conn = null;
    room.seats[player].lostAt = this.now();
    this.#runClock(room);
    this.#tellPeerStatus(room, player);
    this.onChange();
  }

  /** Drops rooms that were abandoned. Called every few seconds. */
  sweep() {
    const now = this.now();
    for (const room of [...this.byCode.values()]) {
      const grace = room.state ? this.limits.graceMs : this.limits.lobbyGraceMs;
      for (const player of [1, 2]) {
        const seat = room.seats[player];
        if (!seat || seat.left || seat.conn || now - seat.lostAt < grace) continue;
        this.#vacate(room, player);
      }
      if (now - room.touched > this.limits.idleMs) {
        this.#close(room, 'The game was closed because nobody played for a long time.');
      }
    }
  }

  /** Games that wait for a second player. */
  open() {
    return [...this.byCode.values()]
      .filter((room) => !room.seats[2] && room.seats[1].conn)
      .map((room) => ({
        code: room.code,
        host: room.seats[1].name,
        mapId: room.options.mapId,
        mapName: mapName(room.options),
      }));
  }

  /** True while somebody is connected to a room or may still come back to one. */
  get busy() {
    return this.byCode.size > 0;
  }

  /** Everything needed to carry on with a room after `restore`, as plain JSON. */
  snapshot(code) {
    const room = this.byCode.get(code);
    if (!room) return null;
    const { address, options, state, first, score, clock } = room;
    const seats = room.seats.map((seat) => seat && { name: seat.name, token: seat.token, rematch: seat.rematch, left: seat.left });
    return { code, address, options, state, first, score, clock, seats };
  }

  /** Brings a room back. Both seats wait for their players to resume. */
  restore({ seats, clock, ...room }) {
    const now = this.now();
    this.byCode.set(room.code, {
      ...room,
      seats: seats.map((seat) => seat && { ...seat, conn: null, lostAt: now }),
      touched: now,
      clock: TurnClock.from({ left: clock?.left }, this.now),
      timer: 0,
    });
  }

  closeAll(message) {
    for (const room of [...this.byCode.values()]) this.#close(room, message);
  }

  #newCode() {
    for (;;) {
      let code = '';
      for (let i = 0; i < this.limits.codeLength; i += 1) code += randomLetter();
      if (!this.byCode.has(code)) return code;
    }
  }

  #seat(conn, name, player) {
    return {
      conn,
      name: cleanName(name) || COLOURS[player],
      token: newToken(),
      rematch: false,
      left: false,
      lostAt: 0,
    };
  }

  #welcome(room, player) {
    return {
      ok: true,
      code: room.code,
      token: room.seats[player].token,
      you: player,
      options: room.options,
      urls: this.urls(),
      playing: room.state !== null,
    };
  }

  #snapshot(room) {
    return {
      state: room.state,
      names: [null, room.seats[1].name, room.seats[2].name],
      score: room.score,
      clock: room.clock,
    };
  }

  #start(room) {
    room.state = createGame(room.options, room.first);
    room.touched = this.now();
    this.#dealClock(room);
    for (const player of [1, 2]) room.seats[player].rematch = false;
    this.#broadcast(room, { t: 'start', ...this.#snapshot(room) });
    for (const player of [1, 2]) {
      if (!room.seats[player].conn) this.#tellPeerStatus(room, player);
    }
  }

  #broadcast(room, message) {
    for (const seat of room.seats) seat?.conn?.send(message);
  }

  /** Tells the opponent of `player` how `player` is doing. */
  #tellPeerStatus(room, player) {
    const seat = room.seats[player];
    if (!seat) return;
    room.seats[3 - player]?.conn?.send({
      t: 'peer',
      connected: seat.conn !== null,
      rematch: seat.rematch,
      left: seat.left,
      clock: room.clock,
    });
  }

  /** A player is gone for good. */
  #vacate(room, player) {
    const seat = room.seats[player];
    const other = room.seats[3 - player];
    seat.conn = null;
    seat.left = true;
    seat.rematch = false;
    this.#tellPeerStatus(room, player);
    if (!other || other.left) this.#close(room, '');
    // After the last move the board and the score stay up for the one who remains.
    else if (!room.state?.result) this.#close(room, `${seat.name} left the match.`);
    this.onChange();
  }

  #close(room, message) {
    if (!this.byCode.delete(room.code)) return;
    clearTimeout(room.timer);
    for (const seat of room.seats) {
      if (!seat?.conn) continue;
      seat.conn.send({ t: 'closed', message });
      seat.conn.seat = null;
      seat.conn = null;
    }
    this.onChange();
  }
}

export function mapName(options) {
  if (options.mapId !== RANDOM_MAP_ID) return MAPS.find((map) => map.id === options.mapId).name;
  // From the options alone: drawing the map takes too long for something listed this often.
  return `Random ${options.size} × ${options.size}`;
}
