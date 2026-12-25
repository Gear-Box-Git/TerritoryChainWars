import { Music } from './music.js';
import { SOUNDS } from './sounds.js';

/** More sounds than this at once only blur together, so new ones are dropped. */
const MOST_VOICES = 28;
/** The shortest time between two sounds of the same name, in seconds. */
const REST = { explode: 0.055, capture: 0.09, hover: 0.04, charge: 0.03 };
const RAMP = 0.08;

/**
 * Plays the game's sounds. Everything is synthesised, so there are no files to
 * load. Without Web Audio, or before `unlock()`, every call does nothing.
 */
export class AudioEngine {
  #createContext;
  #volumes = { effects: 0.7, music: 0.35 };
  #musicWanted = false;
  #kit = null;
  #effects = null;
  #musicBus = null;
  #music = null;
  #voices = 0;
  #lastPlayed = new Map();

  /** @param {{ createContext?: () => BaseAudioContext }} [options] For tests. */
  constructor({ createContext } = {}) {
    this.#createContext = createContext ?? (() => {
      const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      return Context ? new Context({ latencyHint: 'interactive' }) : null;
    });
  }

  /** Call this on a user gesture. Browsers keep audio silent until then. */
  unlock() {
    try {
      if (!this.#kit) this.#build();
      const ctx = this.#kit?.ctx;
      if (ctx?.state === 'suspended') ctx.resume?.()?.catch?.(() => {});
      this.#updateMusic();
    } catch {
      this.#kit = null;
    }
  }

  /** @param {string} name A cue name from docs/ARCHITECTURE.md. Unknown names are ignored. */
  play(name, detail = {}) {
    const sound = Object.hasOwn(SOUNDS, name) ? SOUNDS[name] : null;
    if (!sound || !this.#kit || this.#volumes.effects <= 0) return;
    const { ctx } = this.#kit;
    // Sounds asked for while the page is suspended would all start at once later.
    if (ctx.state === 'suspended') return;
    const now = ctx.currentTime;
    if (now - (this.#lastPlayed.get(name) ?? -1) < (REST[name] ?? 0)) return;
    if (this.#voices >= MOST_VOICES && !sound.vital) return;
    this.#lastPlayed.set(name, now);
    try {
      sound.play(this.#kit, now + 0.004, detail ?? {});
    } catch {
      // A lost sound must never stop the game.
    }
  }

  setVolumes({ effects = this.#volumes.effects, music = this.#volumes.music } = {}) {
    const clean = (value) => Math.min(1, Math.max(0, Number(value) || 0));
    this.#volumes = { effects: clean(effects), music: clean(music) };
    if (!this.#kit) return;
    const now = this.#kit.ctx.currentTime;
    this.#effects.gain.setTargetAtTime(loudness(this.#volumes.effects), now, RAMP);
    this.#musicBus.gain.setTargetAtTime(loudness(this.#volumes.music), now, RAMP);
    this.#updateMusic();
  }

  /** Music begins now, or as soon as audio is unlocked and its volume is above 0. */
  startMusic() {
    this.#musicWanted = true;
    this.#updateMusic();
  }

  stopMusic() {
    this.#musicWanted = false;
    this.#updateMusic();
  }

  #updateMusic() {
    if (!this.#music) return;
    if (this.#musicWanted && this.#volumes.music > 0) this.#music.start();
    else this.#music.stop();
  }

  #build() {
    const ctx = this.#createContext();
    if (!ctx) return;
    // Everything meets in a compressor, which holds down the peaks of long chains.
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 12;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.2;
    const output = ctx.createGain();
    output.gain.value = 0.7;
    compressor.connect(output).connect(ctx.destination);

    const bus = (volume) => {
      const gain = ctx.createGain();
      gain.gain.value = loudness(volume);
      gain.connect(compressor);
      return gain;
    };
    this.#effects = bus(this.#volumes.effects);
    this.#musicBus = bus(this.#volumes.music);
    const noise = makeNoise(ctx, 1);

    const room = ctx.createConvolver();
    room.buffer = makeRoom(ctx, 1.1, 3.2);
    const send = ctx.createGain();
    send.gain.value = 0.2;
    send.connect(room).connect(this.#effects);

    this.#kit = {
      ctx,
      noise,
      dry: this.#effects,
      wet: send,
      /** Counts a voice until its source node ends. */
      track: (source) => {
        this.#voices += 1;
        source.onended = () => { this.#voices -= 1; };
      },
    };
    const hall = ctx.createConvolver();
    hall.buffer = makeRoom(ctx, 3.6, 2.2);
    hall.connect(this.#musicBus);
    this.#music = new Music(ctx, this.#musicBus, hall);
  }
}

/** Slider position to gain. Hearing is not linear, so neither is this. */
const loudness = (volume) => volume ** 1.6;

function makeNoise(ctx, seconds) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** Echo of a room: noise that dies away, duller as it goes. */
function makeRoom(ctx, seconds, decay) {
  const buffer = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let smooth = 0;
    for (let i = 0; i < data.length; i += 1) {
      const t = i / data.length;
      smooth += (Math.random() * 2 - 1 - smooth) * (0.5 - 0.42 * t);
      data[i] = smooth * (1 - t) ** decay;
    }
  }
  return buffer;
}
