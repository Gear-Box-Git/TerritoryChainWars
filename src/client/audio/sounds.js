/**
 * The sounds of the table, built from three materials: struck stone, glass
 * and the thud of the table itself.
 *
 * @typedef {Object} Kit
 * @property {BaseAudioContext} ctx
 * @property {AudioBuffer} noise
 * @property {AudioNode} dry
 * @property {AudioNode} wet   Send to the room echo.
 * @property {(source: AudioScheduledSourceNode) => void} track
 */

/** A gain that jumps to `peak` and dies away. */
function envelope({ ctx, dry, wet }, at, peak, length, { attack = 0.002, echo = 0.5 } = {}) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + length);
  gain.connect(dry);
  if (echo) {
    const send = ctx.createGain();
    send.gain.value = echo;
    gain.connect(send).connect(wet);
  }
  return gain;
}

function tone(kit, at, { from, to = from, bend = 0.08, peak, length, type = 'sine', ...rest }) {
  const osc = kit.ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + bend);
  osc.connect(envelope(kit, at, peak, length, rest));
  kit.track(osc);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

function hiss(kit, at, { filter = 'bandpass', frequency, to = frequency, q = 1, peak, length, ...rest }) {
  const source = kit.ctx.createBufferSource();
  source.buffer = kit.noise;
  source.loop = true;
  const band = kit.ctx.createBiquadFilter();
  band.type = filter;
  band.Q.value = q;
  band.frequency.setValueAtTime(frequency, at);
  if (to !== frequency) band.frequency.exponentialRampToValueAtTime(to, at + length);
  source.connect(band).connect(envelope(kit, at, peak, length, rest));
  kit.track(source);
  source.start(at, Math.random() * 0.8);
  source.stop(at + length + 0.05);
}

const thud = (kit, at, pitch, peak, length = 0.22) =>
  tone(kit, at, { from: pitch * 2.1, to: pitch, bend: 0.05, peak, length, echo: 0.3 });

/** Stone set down on stone. */
function clack(kit, at, pitch, peak) {
  hiss(kit, at, { frequency: pitch * 1.9, q: 1.4, peak: peak * 0.9, length: 0.028 });
  tone(kit, at, { from: pitch, peak: peak * 0.45, length: 0.055 });
  tone(kit, at, { from: pitch * 1.63, peak: peak * 0.2, length: 0.035 });
  thud(kit, at, 120, peak * 0.5, 0.09);
}

/** A glass bead, with the uneven overtones of a small bell. */
function chime(kit, at, pitch, peak, length = 0.5) {
  tone(kit, at, { from: pitch, peak, length, echo: 0.9 });
  tone(kit, at, { from: pitch * 2.76, peak: peak * 0.22, length: length * 0.4, echo: 0.9 });
}

const semitones = (n) => 2 ** (n / 12);
const PENTATONIC = [0, 2, 4, 7, 9];

/** A step of the rising scale of a chain. It levels off before it gets shrill. */
export function chainPitch(wave) {
  const step = Math.min(14, Math.max(0, wave));
  return 293.66 * semitones(PENTATONIC[step % 5] + 12 * Math.floor(step / 5));
}

const notes = (kit, at, gap, pitches, peak, length) =>
  pitches.forEach((pitch, i) => chime(kit, at + i * gap, pitch, peak, length));

/** `vital` sounds play even when many others are ringing. */
export const SOUNDS = {
  click: { play: (kit, at) => clack(kit, at, 1250, 0.16) },
  hover: { play: (kit, at) => tone(kit, at, { from: 1500, peak: 0.018, length: 0.03, echo: 0 }) },
  tick: { play: (kit, at) => clack(kit, at, 1900, 0.2) },
  error: {
    play(kit, at) {
      thud(kit, at, 105, 0.3, 0.12);
      thud(kit, at + 0.1, 88, 0.3, 0.16);
    },
  },
  join: { play: (kit, at) => notes(kit, at, 0.11, [440, 587.33, 739.99], 0.13, 0.6) },

  expand: {
    play(kit, at) {
      clack(kit, at, 820, 0.6);
      chime(kit, at + 0.03, 880, 0.09, 0.3);
    },
  },
  charge: {
    play(kit, at) {
      chime(kit, at, 1174.66 * semitones(PENTATONIC[Math.floor(Math.random() * 3)] - 5), 0.2, 0.42);
      clack(kit, at, 1700, 0.12);
    },
  },
  fortify: {
    play(kit, at) {
      clack(kit, at, 520, 0.45);
      clack(kit, at + 0.085, 430, 0.5);
      hiss(kit, at + 0.02, { filter: 'lowpass', frequency: 700, to: 240, peak: 0.12, length: 0.2 });
    },
  },
  attack: {
    play(kit, at) {
      hiss(kit, at, { frequency: 900, to: 2300, q: 1.2, peak: 0.13, length: 0.11, attack: 0.05 });
      clack(kit, at + 0.1, 640, 0.5);
      thud(kit, at + 0.1, 74, 0.55, 0.25);
    },
  },
  capture: {
    play(kit, at) {
      clack(kit, at, 700, 0.26);
      clack(kit, at + 0.055, 940, 0.2);
    },
  },
  explode: {
    play(kit, at, { wave = 0, count = 1 }) {
      const size = Math.min(1, 0.55 + Math.log2(Math.max(1, count)) * 0.1);
      const pitch = chainPitch(wave);
      thud(kit, at, 52 + Math.min(wave, 14) * 3, 0.85 * size, 0.32);
      hiss(kit, at, { filter: 'lowpass', frequency: 1500 + Math.min(wave, 14) * 60, to: 160, q: 0.5, peak: 0.3 * size, length: 0.24 });
      chime(kit, at + 0.012, pitch, 0.16 * size, 0.42);
      if (count > 3) chime(kit, at + 0.04, pitch * 1.5, 0.06 * size, 0.36);
    },
  },
  cut: {
    vital: true,
    play(kit, at) {
      clack(kit, at, 1050, 0.24);
      tone(kit, at + 0.03, { from: 392, to: 246.94, bend: 0.28, peak: 0.16, length: 0.42 });
      tone(kit, at + 0.03, { from: 588, to: 370, bend: 0.28, peak: 0.05, length: 0.3 });
    },
  },
  turn: {
    vital: true,
    play(kit, at, { player = 1 }) {
      const root = player === 2 ? 329.63 : 392;
      thud(kit, at, 82, 0.28, 0.2);
      notes(kit, at + 0.02, 0.1, [root, root * 1.5], 0.09, 0.55);
    },
  },
  victory: {
    vital: true,
    play(kit, at) {
      thud(kit, at, 44, 0.85, 0.9);
      hiss(kit, at, { filter: 'lowpass', frequency: 1300, to: 90, q: 0.5, peak: 0.35, length: 0.8 });
      notes(kit, at + 0.25, 0.13, [293.66, 369.99, 440, 587.33, 739.99, 880], 0.15, 1.1);
      for (const pitch of [146.83, 220, 293.66]) {
        tone(kit, at + 0.95, { from: pitch, peak: 0.12, length: 1.8, attack: 0.12, type: 'triangle' });
      }
    },
  },
  defeat: {
    vital: true,
    play(kit, at) {
      thud(kit, at, 42, 0.85, 1);
      hiss(kit, at, { filter: 'lowpass', frequency: 900, to: 80, q: 0.5, peak: 0.3, length: 0.8 });
      notes(kit, at + 0.3, 0.24, [440, 349.23, 293.66, 220], 0.12, 1.1);
      for (const pitch of [110, 146.83, 174.61]) {
        tone(kit, at + 1.1, { from: pitch, peak: 0.09, length: 1.8, attack: 0.2, type: 'triangle' });
      }
    },
  },
  draw: {
    vital: true,
    play(kit, at) {
      thud(kit, at, 60, 0.5, 0.5);
      notes(kit, at + 0.15, 0.2, [293.66, 440, 392, 293.66], 0.12, 1);
    },
  },
};
