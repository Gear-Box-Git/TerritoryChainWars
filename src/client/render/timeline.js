/**
 * Turns the event list of one action into timed steps. Pure, so the pacing can
 * be tested without a canvas. Times are milliseconds at speed 1.
 *
 * @typedef {Object} Step
 * @property {string} kind   An event name, or 'wave' and 'land' for explosions.
 * @property {number} at     Start time.
 * @property {number} length Time until whatever follows it.
 * @property {object[]} events
 * @property {number} [wave]
 * @property {number} [total] Explosions so far in the chain, this step included.
 * @property {number} [chain] Explosions in the whole chain.
 */

const LENGTH = { expand: 300, charge: 270, fortify: 340, attack: 460, supply: 480, turn: 420, over: 1700 };
const REDUCED_LENGTH = 170;

const WAVE = 260;
const LONGEST_CHAIN = 5200;
const STEADY_WAVES = 4;
/** Part of a wave that orbs spend in the air. The rest lets the eye settle. */
const FLIGHT_SHARE = 0.74;
/** With reduced motion a chain is shown in at most this many steps. */
const REDUCED_CHAIN_STEPS = 8;

const sum = (list) => list.reduce((a, b) => a + b, 0);

/** Length of each wave. Chains speed up as they go, and never outlast the limit. */
export function waveLengths(count) {
  const lengths = Array.from({ length: count }, (_, i) => WAVE * Math.max(0.35, 0.95 ** i));
  const total = sum(lengths);
  if (total <= LONGEST_CHAIN) return lengths;
  const opening = sum(lengths.slice(0, STEADY_WAVES));
  const squeeze = (LONGEST_CHAIN - opening) / (total - opening);
  return lengths.map((length, i) => (i < STEADY_WAVES ? length : length * squeeze));
}

function groupWaves(explosions) {
  const waves = [];
  for (const event of explosions) (waves[event.wave] ??= []).push(event);
  return waves;
}

function mergeWaves(waves, limit) {
  if (waves.length <= limit) return waves;
  const merged = Array.from({ length: limit }, () => []);
  waves.forEach((wave, i) => merged[Math.floor((i * limit) / waves.length)].push(...wave));
  return merged;
}

/** @returns {{ steps: Step[], duration: number }} */
export function buildTimeline(events, { reducedMotion = false } = {}) {
  const steps = [];
  let clock = 0;

  const explosions = events.filter((e) => e.t === 'explode');
  const addChain = () => {
    let waves = groupWaves(explosions);
    if (reducedMotion) waves = mergeWaves(waves, REDUCED_CHAIN_STEPS);
    const lengths = reducedMotion ? waves.map(() => REDUCED_LENGTH) : waveLengths(waves.length);
    let total = 0;
    waves.forEach((group, wave) => {
      total += group.length;
      const shared = { events: group, wave, total, chain: explosions.length };
      const flight = reducedMotion ? 0 : lengths[wave] * FLIGHT_SHARE;
      steps.push({ kind: 'wave', at: clock, length: flight, ...shared });
      steps.push({ kind: 'land', at: clock + flight, length: lengths[wave] - flight, ...shared });
      clock += lengths[wave];
    });
  };

  events.forEach((event, i) => {
    if (event.t === 'explode') {
      if (event === explosions[0]) addChain();
      return;
    }
    // The end of the match covers a supply cut that came with it.
    const covered = event.t === 'supply' && events[i + 1]?.t === 'over';
    const length = covered ? 0 : reducedMotion ? REDUCED_LENGTH : LENGTH[event.t] ?? 0;
    steps.push({ kind: event.t, at: clock, length, events: [event] });
    clock += length;
  });
  return { steps, duration: clock };
}

/**
 * Explosion events give absolute amounts in the order of the rules, but a wave
 * is shown all at once. This finds how many orbs each explosion burned, so the
 * view can add and subtract in any order and still end on the right number.
 * @returns {Map<object, number>} orbs that left the cell, by explosion event
 */
export function orbsSpent(events, energies) {
  const energy = [...energies];
  const spent = new Map();
  for (const event of events) {
    if (event.t === 'charge') energy[event.index] = event.energy;
    if (event.t !== 'explode') continue;
    spent.set(event, energy[event.index] - event.energy);
    energy[event.index] = event.energy;
    for (const to of event.to) energy[to.index] = to.energy;
  }
  return spent;
}
