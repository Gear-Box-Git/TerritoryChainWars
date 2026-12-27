/**
 * Counts down the time a player has left. It starts out paused.
 *
 * As JSON it is `{ left, running }`, which is how a host tells the other PC about it:
 * the clocks of two PCs may differ, but a remaining time means the same on both.
 */
export class TurnClock {
  #left;
  #now;
  #since = null;

  constructor(ms, now = () => performance.now()) {
    this.#left = ms;
    this.#now = now;
  }

  /** Rebuilds a clock from untrusted JSON. Returns null if it is not one. */
  static from(raw, now) {
    if (!Number.isFinite(raw?.left)) return null;
    const clock = new TurnClock(Math.max(0, raw.left), now);
    if (raw.running === true) clock.start();
    return clock;
  }

  /** Milliseconds left, never below 0. */
  get left() {
    const spent = this.#since === null ? 0 : this.#now() - this.#since;
    return Math.max(0, this.#left - spent);
  }

  get running() {
    return this.#since !== null;
  }

  start() {
    this.#since ??= this.#now();
  }

  pause() {
    this.#left = this.left;
    this.#since = null;
  }

  toJSON() {
    return { left: this.left, running: this.running };
  }
}
