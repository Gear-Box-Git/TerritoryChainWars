/**
 * Quiet music that never repeats exactly: slow chords in D with a few plucked
 * notes above them. It is written a few seconds ahead, one bar at a time.
 */

const BAR = 8.5;
const AHEAD = 4;
const CHECK_EVERY = 1500;
const FADE = 1.6;

/** Chords as MIDI notes: a bass note and three voices that move by small steps. */
const CHORDS = [
  [38, 57, 62, 66],
  [43, 59, 62, 69],
  [35, 57, 62, 66],
  [40, 59, 62, 67],
  [42, 57, 61, 64],
  [45, 57, 59, 64],
];
/** Where each chord may lead. */
const NEXT = [[1, 2, 4], [0, 3, 5], [1, 3], [5, 0], [2, 1], [0, 2]];
const PLUCKED = [62, 64, 66, 69, 71, 74, 76, 78];

const frequency = (note) => 440 * 2 ** ((note - 69) / 12);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export class Music {
  #ctx;
  #out;
  #fader = null;
  #hall;
  #timer = 0;
  #nextBar = 0;
  #chord = 0;
  #melody = 3;

  /** @param {AudioNode} out @param {AudioNode} hall Long echo. */
  constructor(ctx, out, hall) {
    this.#ctx = ctx;
    this.#out = out;
    this.#hall = hall;
  }

  start() {
    if (this.#fader) return;
    const now = this.#ctx.currentTime;
    this.#fader = this.#ctx.createGain();
    this.#fader.gain.setValueAtTime(0.0001, now);
    this.#fader.gain.linearRampToValueAtTime(1, now + FADE);
    this.#fader.connect(this.#out);
    this.#fader.connect(this.#hall);
    this.#nextBar = now + 0.1;
    this.#compose();
    this.#timer = setInterval(() => this.#compose(), CHECK_EVERY);
  }

  stop() {
    if (!this.#fader) return;
    clearInterval(this.#timer);
    const fader = this.#fader;
    this.#fader = null;
    fader.gain.setTargetAtTime(0, this.#ctx.currentTime, FADE / 5);
    setTimeout(() => fader.disconnect(), FADE * 1500);
  }

  #compose() {
    const now = this.#ctx.currentTime;
    // After a long pause, such as a sleeping PC, carry on from the present.
    if (this.#nextBar < now) this.#nextBar = now + 0.1;
    while (this.#nextBar < now + AHEAD) {
      this.#bar(this.#nextBar);
      this.#nextBar += BAR;
    }
  }

  #bar(at) {
    const [bass, ...voices] = CHORDS[this.#chord];
    this.#pad(at, bass, 0.09, 'sine');
    voices.forEach((note, i) => this.#pad(at + i * 0.35, note, 0.028, 'triangle'));
    this.#chord = pick(NEXT[this.#chord]);

    const count = Math.floor(Math.random() * 4);
    const beat = BAR / 8;
    let time = at + beat * (1 + Math.floor(Math.random() * 3));
    for (let i = 0; i < count; i += 1) {
      const step = pick([-2, -1, -1, 1, 1, 2]);
      this.#melody = Math.min(PLUCKED.length - 1, Math.max(0, this.#melody + step));
      this.#pluck(time, PLUCKED[this.#melody]);
      time += beat * pick([1, 1, 2]);
    }
  }

  #voice(at, note, type, length, shape) {
    const osc = this.#ctx.createOscillator();
    const gain = this.#ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency(note);
    osc.detune.value = Math.random() * 8 - 4;
    gain.gain.setValueAtTime(0, at);
    shape(gain.gain);
    osc.connect(gain).connect(this.#fader);
    osc.start(at);
    osc.stop(at + length);
  }

  #pad(at, note, level, type) {
    this.#voice(at, note, type, BAR + 4, (gain) => {
      gain.linearRampToValueAtTime(level, at + 3);
      gain.setValueAtTime(level, at + BAR - 2);
      gain.linearRampToValueAtTime(0, at + BAR + 3.5);
    });
  }

  #pluck(at, note) {
    this.#voice(at, note, 'sine', 3, (gain) => {
      gain.linearRampToValueAtTime(0.055, at + 0.012);
      gain.exponentialRampToValueAtTime(0.0001, at + 2.8);
    });
  }
}
