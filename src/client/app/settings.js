import { readStored, writeStored } from './storage.js';

const KEY = 'tcw.settings';
export const SPEEDS = [
  [0.6, 'Slow'],
  [1, 'Normal'],
  [1.8, 'Fast'],
];

export function defaultSettings() {
  return {
    effects: 0.7,
    music: 0.35,
    speed: 1,
    reducedMotion: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    patterns: false,
    forecast: true,
  };
}

/** Keeps only valid stored values and fills in the rest. */
export function cleanSettings(raw, defaults = defaultSettings()) {
  const out = { ...defaults };
  if (!raw || typeof raw !== 'object') return out;
  for (const key of ['effects', 'music']) {
    if (Number.isFinite(raw[key])) out[key] = Math.min(1, Math.max(0, raw[key]));
  }
  if (SPEEDS.some(([speed]) => speed === raw.speed)) out.speed = raw.speed;
  for (const key of ['reducedMotion', 'patterns', 'forecast']) {
    if (typeof raw[key] === 'boolean') out[key] = raw[key];
  }
  return out;
}

/** The one settings object, with a `change` event after each edit. */
export class Settings extends EventTarget {
  constructor() {
    super();
    this.values = cleanSettings(readStored(KEY));
  }

  set(key, value) {
    this.values = cleanSettings({ ...this.values, [key]: value });
    writeStored(KEY, this.values);
    this.dispatchEvent(new Event('change'));
  }
}
