import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, applyAction, legalTargets } from '../src/engine/index.js';
import { buildTimeline, orbsSpent, waveLengths } from '../src/client/render/timeline.js';

const sum = (list) => list.reduce((a, b) => a + b, 0);

/** A position on the brink: every cell one orb short, split between the players. */
function chainReaction() {
  const state = structuredClone(createGame({ mapId: 'crossroads' }));
  state.cells.forEach((cell, i) => {
    if (cell.terrain === 'blocked') return;
    cell.owner = i < 78 ? 1 : 2;
    cell.energy = cell.capacity - 1;
    cell.supplied = true;
  });
  const index = legalTargets(state, 'charge')[20];
  const { events, state: after } = applyAction(state, { type: 'charge', index });
  return { state, events, after };
}

test('a wave takes 260 ms and no chain outlasts six seconds', () => {
  assert.equal(waveLengths(1)[0], 260);
  for (const count of [5, 20, 100, 5000]) {
    const lengths = waveLengths(count);
    assert.ok(sum(lengths) <= 5201, `${count} waves`);
    lengths.slice(1).forEach((length, i) => assert.ok(length > 0 && length <= lengths[i]));
  }
});

test('steps are in order and count every explosion', () => {
  const { events } = chainReaction();
  const explosions = events.filter((e) => e.t === 'explode').length;
  assert.ok(explosions > 50);
  for (const reducedMotion of [false, true]) {
    const { steps, duration } = buildTimeline(events, { reducedMotion });
    steps.slice(1).forEach((step, i) => assert.ok(step.at >= steps[i].at));
    assert.equal(steps.filter((s) => s.kind === 'wave').at(-1).total, explosions);
    assert.ok(duration < (reducedMotion ? 2500 : 8000));
  }
});

test('orbs spent and received add up to the final state', () => {
  const { state, events, after } = chainReaction();
  const energy = state.cells.map((c) => c.energy);
  const spent = orbsSpent(events, energy);
  for (const event of events) {
    if (event.t === 'charge') energy[event.index] += 1;
    if (event.t !== 'explode') continue;
    energy[event.index] -= spent.get(event);
    for (const to of event.to) energy[to.index] += 1;
  }
  assert.deepEqual(energy, after.cells.map((c) => c.energy));
});
