import {
  ACTION, BLUE, RED, RULES, TurnClock, applyAction, cleanOptions, createGame, opponentOf, refreshDerived,
} from '../../engine/index.js';
import { levelOf } from '../ai/levels.js';
import { readStored, writeStored } from './storage.js';

const KEY = 'tcw.match';
const SAVE_VERSION = 1;
export const MAX_NAME = 20;
export const COMPUTER_NAME = 'Computer';
/** Longest stretch of thinking before the page gets a chance to draw, in milliseconds. */
const THINK_SLICE = 8;

export const cleanName = (raw, fallback) =>
  (typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '') || fallback;

const isCount = (n, max = 1e6) => Number.isInteger(n) && n >= 0 && n <= max;
const isPair = (list, valid) => Array.isArray(list) && list.length === 3 && valid(list[1]) && valid(list[2]);

/**
 * Rebuilds a state from untrusted JSON on top of a fresh game, so only values
 * that can change during a match are taken from it. Returns null if any is off.
 */
export function restoreState(raw) {
  if (!raw || typeof raw !== 'object' || raw.result) return null;
  const options = cleanOptions(raw.options);
  if (!options || (raw.first !== BLUE && raw.first !== RED)) return null;
  const state = createGame(options, raw.first);

  if (!isCount(raw.turn) || raw.turn < 1) return null;
  if (options.roundLimit && raw.turn > options.roundLimit * 2) return null;
  if (!isCount(raw.ap, RULES.AP_PER_TURN) || !isPair(raw.resources, isCount)) return null;
  state.turn = raw.turn;
  state.round = Math.ceil(raw.turn / 2);
  state.current = raw.turn % 2 ? raw.first : opponentOf(raw.first);
  if (raw.current !== state.current) return null;
  state.ap = raw.ap;
  state.resources = [null, raw.resources[1], raw.resources[2]];

  const statKeys = Object.keys(state.stats[BLUE]);
  if (!isPair(raw.stats, (s) => s && statKeys.every((k) => isCount(s[k])))) return null;
  for (const player of [BLUE, RED]) {
    for (const k of statKeys) state.stats[player][k] = raw.stats[player][k];
  }

  if (!Array.isArray(raw.cells) || raw.cells.length !== state.cells.length) return null;
  for (const [i, cell] of state.cells.entries()) {
    const saved = raw.cells[i];
    if (!saved || saved.terrain !== cell.terrain) return null;
    if (![0, BLUE, RED].includes(saved.owner) || !isCount(saved.energy) || !isCount(saved.fort, RULES.MAX_FORT)) {
      return null;
    }
    if (cell.capacity === 0 && saved.owner) return null;
    if (!saved.owner && (saved.energy || saved.fort)) return null;
    Object.assign(cell, { owner: saved.owner, energy: saved.energy, fort: saved.fort });
  }
  if ([BLUE, RED].some((p) => state.cells[state.bases[p]].owner !== p)) return null;
  refreshDerived(state);
  if (state.cells.some((c) => c.owner && c.energy >= c.capacity)) return null;
  return state;
}

/** The computer's seat in a match: `{ player, level }`. Null if it is not a valid one. */
function cleanComputer(raw) {
  if ((raw?.player !== BLUE && raw?.player !== RED) || !levelOf(raw.level)) return null;
  return { player: raw.player, level: raw.level };
}

/** Reads the saved match. A damaged one is deleted. */
export function readSavedMatch() {
  const raw = readStored(KEY);
  if (raw == null) return null;
  const state = raw.version === SAVE_VERSION ? restoreState(raw.state) : null;
  const computer = cleanComputer(raw.computer);
  const damaged = raw.computer != null && !computer;
  if (!state || damaged || !isPair(raw.score, isCount) || !Array.isArray(raw.names)) {
    clearSavedMatch();
    return null;
  }
  return {
    state,
    names: [null, cleanName(raw.names[1], 'Blue'), cleanName(raw.names[2], 'Red')],
    score: [null, raw.score[1], raw.score[2]],
    computer,
  };
}

export const clearSavedMatch = () => writeStored(KEY, null);

const emit = (target, type, detail) => target.dispatchEvent(new CustomEvent(type, { detail }));

/**
 * A match on this PC: two people sharing it, or one against the computer. See "Session" in docs/ARCHITECTURE.md.
 */
export class LocalSession extends EventTarget {
  kind = 'local';
  #history = [];
  #think = null;
  /** The rest of the turn that the computer has decided on, or null. */
  #plan = null;
  /**
   * Time left for the current turn. Null without a turn limit and while the computer moves.
   * The match screen starts and pauses it, and ends the turn at 0.
   */
  clock = null;

  /** @param {{ options?: object, names?: string[], score?: number[], state?: object, computer?: { player: 1|2, level: string } }} setup */
  constructor({ options, names = [], score, state, computer = null }) {
    super();
    this.computer = computer;
    this.you = computer ? opponentOf(computer.player) : 0;
    this.names = [null, cleanName(names[1], 'Blue'), cleanName(names[2], 'Red')];
    this.score = score ?? [null, 0, 0];
    this.state = state ?? createGame(options, BLUE);
    this.#dealClock();
    this.#save();
  }

  static restore() {
    const saved = readSavedMatch();
    return saved && new LocalSession(saved);
  }

  canAct() {
    return !this.state.result && !this.computerToMove;
  }

  get computerToMove() {
    return !this.state.result && this.computer?.player === this.state.current;
  }

  /**
   * Works out what the computer does next, in short slices so that the page stays
   * responsive. The caller plays it with `send` when the board is ready for it.
   */
  async computerAction() {
    const { state } = this;
    if (!this.#plan) {
      this.#think ??= levelOf(this.computer.level).mind(Math.random);
      const search = this.#think(state);
      let step = search.next();
      while (!step.done) {
        const until = performance.now() + THINK_SLICE;
        while (!step.done && performance.now() < until) step = search.next();
        await new Promise((resolve) => setTimeout(resolve));
        if (this.state !== state) return null;
      }
      this.#plan = [...step.value, { type: ACTION.END }];
    }
    return this.#plan[0];
  }

  async send(action) {
    const byComputer = this.computerToMove && action.type !== ACTION.RESIGN;
    // Only people resign, and against the computer they may do so during its turn.
    const player = (action.type === ACTION.RESIGN && this.you) || this.state.current;
    const result = applyAction(this.state, action, player);
    if (!result.ok) return result;
    if (byComputer) this.#plan = this.#plan?.length > 1 ? this.#plan.slice(1) : null;
    if (byComputer || action.type === ACTION.END || result.state.result) this.#history = [];
    else this.#history.push(this.state);
    const timeUp = action.type === ACTION.END && this.clock?.left === 0;
    const newTurn = result.state.turn !== this.state.turn;
    this.state = result.state;
    if (newTurn || this.state.result) this.#dealClock();
    const winner = this.state.result?.winner;
    if (winner === BLUE || winner === RED) this.score[winner] += 1;
    this.#save();
    emit(this, 'update', { action, events: result.events, state: this.state, timeUp });
    return { ok: true };
  }

  canUndo() {
    return this.#history.length > 0;
  }

  async undo() {
    if (!this.canUndo()) return { ok: false };
    this.state = this.#history.pop();
    this.#save();
    emit(this, 'sync', { state: this.state });
    return { ok: true };
  }

  rematch() {
    this.#history = [];
    this.#think = null;
    this.#plan = null;
    this.state = createGame(this.state.options, opponentOf(this.state.first));
    this.#dealClock();
    this.#save();
    emit(this, 'start', { state: this.state });
  }

  /** The match stays saved and can be continued from the menu. */
  leave() {}

  #dealClock() {
    const { turnLimit } = this.state.options;
    this.clock = turnLimit && this.canAct() ? new TurnClock(turnLimit * 1000) : null;
  }

  #save() {
    if (this.state.result) return clearSavedMatch();
    const { state, names, score, computer } = this;
    return writeStored(KEY, { version: SAVE_VERSION, state, names, score, computer });
  }
}
