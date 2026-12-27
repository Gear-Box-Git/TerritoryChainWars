import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTION, COST, DRAW, MAPS, RULES, TERRAIN, applyAction, capacityOf, cleanOptions, createGame, hasMoves,
  incomeOf, legalTargets, neighbours, opponentOf, refreshDerived, seededRandom, summarise, whyIllegal,
} from '../src/engine/index.js';

/** A board without special terrain, drawn from rows such as 'b1 r3 .. ##' (owner and energy). */
function board(rows, { current = 1, resources = 20, ap = 3, roundLimit = 0 } = {}) {
  const state = createGame({ mapId: 'crossroads', roundLimit }, current);
  const cells = rows.flatMap((row, y) =>
    row.trim().split(/\s+/).map((text, x) => ({
      x, y, terrain: TERRAIN.NORMAL, owner: 0, energy: 0, fort: 0, capacity: 0, production: 0, supplied: false,
      ...(text === '##' && { terrain: TERRAIN.BLOCKED }),
      ...(/^[br]/.test(text) && { owner: text[0] === 'b' ? 1 : 2, energy: Number(text.slice(1)) }),
    })),
  );
  const height = rows.length;
  const last = cells.length - 1;
  cells[0].terrain = cells[last].terrain = TERRAIN.BASE;
  cells[0].fort = cells[last].fort = 2;
  Object.assign(state, {
    width: cells.length / height, height, cells, bases: [null, 0, last], resources: [null, resources, resources], ap,
  });
  refreshDerived(state);
  return state;
}

function play(state, type, index, player) {
  const result = applyAction(state, { type, index }, player);
  assert.ok(result.ok, result.message);
  return result;
}
const code = (state, type, index, player) => whyIllegal(state, { type, index }, player)?.code ?? null;
const explosions = (events) => events.filter((e) => e.t === 'explode');

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/** Applies events to owner, energy and fort alone, as the board animation does. */
function replay(state, events) {
  const cells = state.cells.map(({ owner, energy, fort }) => ({ owner, energy, fort }));
  for (const e of events) {
    if (e.t === 'expand') Object.assign(cells[e.index], { owner: e.player, energy: 1 });
    else if (e.t === 'charge') cells[e.index].energy = e.energy;
    else if (e.t === 'fortify') cells[e.index].fort = e.fort;
    else if (e.t === 'attack') {
      cells[e.index].energy = e.energy;
      if (e.captured) Object.assign(cells[e.index], { owner: e.player, fort: 0 });
    } else if (e.t === 'explode') {
      cells[e.index].energy = e.energy;
      for (const to of e.to) {
        assert.equal(cells[to.index].owner, to.from);
        if (to.from !== e.player) cells[to.index].fort = 0;
        Object.assign(cells[to.index], { owner: e.player, energy: to.energy });
      }
    }
  }
  return cells;
}
const core = (state) => state.cells.map(({ owner, energy, fort }) => ({ owner, energy, fort }));

/** The same position seen from the other side. */
function mirrored(state) {
  const swap = (list) => [null, list[2], list[1]];
  const last = state.cells.length - 1;
  return {
    ...structuredClone(state),
    cells: state.cells.map((_, i) => {
      const { x, y } = state.cells[i];
      const other = state.cells[last - i];
      return { ...other, x, y, owner: other.owner && opponentOf(other.owner) };
    }),
    resources: swap(state.resources),
    stats: swap(state.stats),
    first: opponentOf(state.first),
    current: opponentOf(state.current),
  };
}

function randomAction(state, random) {
  const options = [];
  for (const type of ['expand', 'charge', 'charge', 'charge', 'fortify', 'attack', 'attack']) {
    const targets = legalTargets(state, type);
    if (targets.length) options.push({ type, index: targets[Math.floor(random() * targets.length)] });
  }
  if (!options.length || random() < 0.05) return { type: 'end' };
  return options[Math.floor(random() * options.length)];
}

test('set-up follows the brief', () => {
  const state = createGame({ mapId: 'crossroads' });
  assert.equal(state.cells.length, 144);
  assert.deepEqual([state.ap, state.turn, state.round, state.current], [3, 1, 1, 1]);
  assert.deepEqual(state.resources, [null, 5, 5]);
  for (const player of [1, 2]) {
    const base = state.cells[state.bases[player]];
    assert.deepEqual([base.owner, base.energy, base.fort, base.capacity], [player, 3, 2, 8]);
    const held = state.cells.filter((c) => c.owner === player);
    assert.equal(held.length, 4);
    assert.ok(held.every((c) => c.supplied && (c.terrain === TERRAIN.BASE || c.energy === 1)));
  }
  assert.deepEqual(COST.expand, { ap: 1, res: 1 });
  assert.deepEqual(COST.charge, { ap: 1, res: 1 });
  assert.deepEqual(COST.fortify, { ap: 2, res: 2 });
  assert.deepEqual(COST.attack, { ap: 2, res: 2 });
  assert.equal(createGame({ mapId: 'crossroads' }, 2).current, 2);
  assert.throws(() => createGame({ mapId: 'nowhere' }));
  assert.throws(() => createGame({ mapId: 'crossroads' }, 3));
});

test('capacity counts playable neighbours, with a minimum, fortification and terrain', () => {
  const state = board(['b3 .. .. ..', '.. .. ## ..', '.. ## .. ##', '.. .. ## r3']);
  assert.equal(state.cells[0].capacity, 8);
  assert.equal(state.cells[1].capacity, 3);
  assert.equal(state.cells[5].capacity, 2);
  assert.equal(state.cells[6].capacity, 0);
  assert.equal(state.cells[10].capacity, 2, 'an isolated cell still needs two');
  assert.equal(state.cells[7].capacity, 2, 'one neighbour counts as two');
  state.cells[1].fort = 2;
  assert.equal(capacityOf(state, 1), 5);
  state.cells[1].terrain = TERRAIN.FORTRESS;
  assert.equal(capacityOf(state, 1), 6);
  state.cells[0].fort = 0;
  assert.equal(capacityOf(state, 0), 8, 'a base never changes');
  assert.deepEqual(neighbours(state, 5), [1, 4], 'north, east, south, west, without blocked cells');
  assert.deepEqual(neighbours(state, 6), []);
});

test('expand takes a neutral cell next to supplied ground', () => {
  const state = board(['b3 b1 .. ..', '.. .. .. ..', 'b1 .. .. ..', '.. .. .. r3']);
  const { state: next, events } = play(state, 'expand', 2);
  assert.deepEqual(events, [{ t: 'expand', index: 2, player: 1 }]);
  assert.deepEqual([next.cells[2].owner, next.cells[2].energy, next.cells[2].supplied], [1, 1, true]);
  assert.deepEqual([next.ap, next.resources[1], next.resources[2]], [2, 19, 20]);
  assert.equal(code(state, 'expand', 1), 'target');
  assert.equal(code(state, 'expand', 15), 'target');
  assert.equal(code(state, 'expand', 9), 'supply', 'next to a stranded cell only');
  assert.equal(code(state, 'expand', 6), 'supply');
});

test('charge adds an orb to any own cell, supplied or not', () => {
  const state = board(['b3 b1 .. ..', '.. .. .. ..', 'b1 .. .. ..', '.. .. .. r3']);
  assert.deepEqual(play(state, 'charge', 8).events, [{ t: 'charge', index: 8, player: 1, energy: 2 }]);
  assert.equal(play(state, 'charge', 0).state.cells[0].energy, 4);
  assert.equal(code(state, 'charge', 2), 'target');
  assert.equal(code(state, 'charge', 15), 'target');
});

test('fortify raises capacity twice at most', () => {
  let state = board(['b3 b1 ..', '.. .. ..', '.. .. r3'], { ap: 9 });
  let step = play(state, 'fortify', 1);
  assert.deepEqual(step.events, [{ t: 'fortify', index: 1, player: 1, fort: 1, capacity: 4 }]);
  assert.deepEqual([step.state.ap, step.state.resources[1]], [7, 18]);
  step = play(step.state, 'fortify', 1);
  assert.equal(step.state.cells[1].capacity, 5);
  assert.equal(code(step.state, 'fortify', 1), 'max');
  assert.equal(code(state, 'fortify', 0), 'max', 'a base starts fully fortified');
  assert.equal(code(state, 'fortify', 2), 'target');
});

test('attack removes one orb and captures at zero', () => {
  const state = board(['b3 b1 r2', '.. .. r1', '.. .. r3'], { ap: 9 });
  state.cells[2].fort = 2;
  refreshDerived(state);
  const hit = play(state, 'attack', 2);
  assert.deepEqual(hit.events, [{ t: 'attack', index: 2, from: 1, player: 1, captured: false, energy: 1 }]);
  assert.deepEqual([hit.state.cells[2].owner, hit.state.cells[2].fort], [2, 2]);
  assert.deepEqual([hit.state.ap, hit.state.resources[1]], [7, 18]);
  const taken = play(hit.state, 'attack', 2);
  assert.equal(taken.events[0].captured, true);
  assert.deepEqual([taken.state.cells[2].owner, taken.state.cells[2].energy, taken.state.cells[2].fort], [1, 1, 0]);
  assert.equal(taken.state.stats[1].captured, 1);
  assert.equal(code(state, 'attack', 5), 'supply');
  assert.equal(code(state, 'attack', 3), 'target');
  assert.equal(code(state, 'attack', 1), 'target');
  assert.equal(code(play(taken.state, 'attack', 5).state, 'attack', 8), 'base');
});

test('an attack on a cell without energy captures it', () => {
  const state = board(['b3 b1 r0', '.. .. r1', '.. .. r3']);
  const { events, state: next } = play(state, 'attack', 2);
  assert.equal(events[0].captured, true);
  assert.equal(next.cells[2].energy, 1);
});

test('every refusal has its code', () => {
  const state = createGame({ mapId: 'crossroads' });
  const blocked = state.cells.findIndex((c) => c.terrain === TERRAIN.BLOCKED);
  assert.equal(whyIllegal(state, null).code, 'unknown');
  assert.equal(whyIllegal(state, {}).code, 'unknown');
  assert.equal(whyIllegal(state, { type: 'toString', index: 1 }).code, 'unknown');
  assert.equal(whyIllegal(state, { type: ['end'] }).code, 'unknown');
  assert.equal(code(state, 'expand', 2, 2), 'turn');
  assert.equal(code(state, 'end', undefined, 2), 'turn');
  for (const player of [0, 3, '1', null]) assert.equal(code(state, 'resign', undefined, player), 'turn');
  for (const index of [undefined, null, -1, 144, 1.5, '2', NaN]) assert.equal(code(state, 'charge', index), 'cell');
  for (const type of ['expand', 'charge', 'fortify', 'attack']) assert.equal(code(state, type, blocked), 'blocked');
  assert.equal(code({ ...state, ap: 0 }, 'charge', 1), 'ap');
  assert.equal(code({ ...state, ap: 1 }, 'fortify', 1), 'ap');
  assert.equal(code({ ...state, resources: [null, 0, 5] }, 'charge', 1), 'res');
  assert.equal(code({ ...state, resources: [null, 1, 5] }, 'fortify', 1), 'res');
  const over = play(state, 'resign').state;
  for (const type of Object.values(ACTION)) assert.equal(code(over, type, 1), 'over');
  const refused = applyAction(state, { type: 'charge', index: 143 });
  assert.equal(refused.ok, false);
  assert.equal(refused.code, 'target');
  assert.equal(typeof refused.message, 'string');
  assert.equal('state' in refused, false);
});

test('an explosion pays its capacity, converts neighbours and resets their fort', () => {
  const state = board(['b3 b1 .. ..', '.. b3 r2 ..', '.. .. .. ..', '.. .. .. r3']);
  state.cells[6].fort = 1;
  refreshDerived(state);
  const { state: next, events } = play(state, 'charge', 5);
  assert.deepEqual(events[1], {
    t: 'explode', index: 5, wave: 0, player: 1, energy: 0,
    to: [
      { index: 1, energy: 2, from: 1, capacity: 3 },
      { index: 6, energy: 3, from: 2, capacity: 4 },
      { index: 9, energy: 1, from: 0, capacity: 4 },
      { index: 4, energy: 1, from: 0, capacity: 3 },
    ],
  });
  assert.deepEqual([next.cells[5].owner, next.cells[5].energy], [1, 0], 'an empty cell keeps its owner');
  assert.equal(next.cells[5].supplied, true, 'and still carries supply');
  assert.deepEqual([next.cells[6].owner, next.cells[6].energy, next.cells[6].fort], [1, 3, 0]);
  assert.equal(next.stats[1].captured, 3);
  assert.equal(next.stats[1].explosions, 1);
});

test('an own cell keeps its fort and energy above capacity stays behind', () => {
  const state = board(['b3 b1 .. ..', '.. b6 .. ..', '.. .. .. ..', '.. .. .. r3']);
  state.cells[1].fort = 2;
  refreshDerived(state);
  const { state: next } = play(state, 'charge', 5);
  assert.equal(next.cells[5].energy, 3);
  assert.equal(next.cells[1].fort, 2);
});

test('a cell with enough energy left explodes again in the next wave', () => {
  const state = board(['b3 .. .. ..', '.. b7 .. ..', '.. .. .. ..', '.. .. .. r3']);
  const blasts = explosions(play(state, 'charge', 5).events);
  assert.deepEqual(blasts.map((e) => [e.index, e.wave, e.energy]), [[5, 0, 4], [5, 1, 0]]);
});

test('chains resolve first in, first out, in the order north, east, south, west', () => {
  const state = board([
    'b3 .. .. .. ..',
    '.. .. r3 .. ..',
    '.. r3 b3 r3 ..',
    '.. .. r3 .. ..',
    '.. .. .. .. r3',
  ]);
  const blasts = explosions(play(state, 'charge', 12).events);
  assert.deepEqual(blasts.map((e) => [e.index, e.wave]), [[12, 0], [7, 1], [13, 1], [17, 1], [11, 1], [12, 2]]);
  assert.ok(blasts.every((e) => e.player === 1));
});

test('a captured cell explodes at its capacity without the lost fort', () => {
  const state = board(['b3 .. .. .. ..', '.. b3 r3 .. ..', '.. .. .. .. ..', '.. .. .. .. r3']);
  state.cells[7].fort = 2;
  refreshDerived(state);
  assert.deepEqual(explosions(play(state, 'charge', 6).events).map((e) => e.index), [6, 7]);
});

test('an explosion that reaches the enemy base wins at once', () => {
  const state = board(['b3 b1 b1', 'b1 b1 b2', '.. .. r3']);
  const { state: next, events } = play(state, 'charge', 5);
  assert.deepEqual(next.result, { winner: 1, reason: 'base' });
  assert.deepEqual(events.at(-1), { t: 'over', winner: 1, reason: 'base' });
  assert.equal(next.cells[8].owner, 1);
  assert.equal(code(next, 'end'), 'over');
});

test('an own base can explode and stays with its owner', () => {
  const state = board(['b7 .. ..', '.. .. ..', '.. .. r3']);
  const { state: next } = play(state, 'charge', 0);
  assert.deepEqual([next.cells[0].owner, next.cells[0].energy, next.cells[0].fort], [1, 0, 2]);
  assert.equal(next.result, null);
});

test('cutting the link strands cells: no income, expansion or attack, but charging works', () => {
  const state = board(['b3 b1 b1 b1', 'r1 r1 .. ..', '.. .. .. r1', '.. .. .. r3'], { current: 2, ap: 9 });
  state.cells[3].terrain = TERRAIN.RESOURCE;
  refreshDerived(state);
  assert.equal(incomeOf(state, 1), 2);
  state.cells[4].supplied = state.cells[5].supplied = true; // as if Red were linked there
  const { state: next, events } = play(state, 'attack', 1);
  assert.deepEqual(events.at(-1), { t: 'supply', cut: [2, 3, 4, 5], linked: [] });
  assert.equal(incomeOf(next, 1), 1);
  assert.deepEqual(summarise(next, 1), { cells: 3, supplied: 1, energy: 5, nodes: 0, income: 1 });
  next.current = 1;
  assert.equal(code(next, 'expand', 6), 'supply');
  assert.equal(code(next, 'charge', 2), null);
  const back = play(next, 'attack', 4).state;
  const joined = play(play(back, 'attack', 5).state, 'attack', 1);
  assert.deepEqual(joined.events.at(-1), { t: 'supply', cut: [], linked: [2, 3] });
});

test('turns pass, the second player starts with extra income, unused action points are lost', () => {
  let state = createGame({ mapId: 'crossroads' });
  let step = play(state, 'end');
  assert.deepEqual(step.events, [{ t: 'turn', player: 2, turn: 2, round: 1, income: 3 }]);
  step = play(play(step.state, 'charge', 143).state, 'end');
  assert.deepEqual(step.events, [{ t: 'turn', player: 1, turn: 3, round: 2, income: 1 }]);
  assert.deepEqual([step.state.ap, step.state.resources[1], step.state.resources[2]], [3, 6, 7]);
  step = play(step.state, 'end');
  assert.equal(step.state.resources[2], 8);
  assert.equal(RULES.SECOND_PLAYER_BONUS, 2);
  assert.equal(RULES.PRODUCTION.resource, 1);
});

test('the round limit goes by linked ground, then energy, then a draw', () => {
  const limit = (rows) => {
    const state = board(rows, { roundLimit: 1 });
    const first = play(state, 'end').state;
    assert.equal(first.result, null);
    const { state: next, events } = play(first, 'end');
    assert.deepEqual(events, [{ t: 'over', ...next.result }]);
    assert.equal(next.result.reason, 'limit');
    return next.result.winner;
  };
  assert.equal(limit(['b3 b1 ..', '.. .. ..', '.. .. r3']), 1);
  assert.equal(limit(['b3 .. b1', '.. .. ..', 'b1 r1 r3']), 2, 'stranded cells do not count');
  assert.equal(limit(['b3 .. ..', '.. .. ..', '.. .. r4']), 2);
  assert.equal(limit(['b3 .. ..', '.. .. ..', '.. .. r3']), DRAW);
});

test('either player can resign at any time', () => {
  const state = createGame({ mapId: 'crossroads' });
  assert.deepEqual(play(state, 'resign', undefined, 1).state.result, { winner: 2, reason: 'resign' });
  assert.deepEqual(play(state, 'resign', undefined, 2).state.result, { winner: 1, reason: 'resign' });
});

test('hasMoves is false without action points or resources', () => {
  const state = createGame({ mapId: 'crossroads' });
  assert.equal(hasMoves(state), true);
  assert.equal(hasMoves({ ...state, ap: 0 }), false);
  assert.equal(hasMoves({ ...state, resources: [null, 0, 5] }), false);
});

test('cleanOptions accepts only known, complete options', () => {
  assert.deepEqual(cleanOptions({ mapId: 'crossroads', junk: 1 }), { mapId: 'crossroads', roundLimit: 0, turnLimit: 0 });
  assert.deepEqual(cleanOptions({ mapId: 'random', seed: 7 }), { mapId: 'random', seed: 7, size: 12, roundLimit: 0, turnLimit: 0 });
  for (const bad of [
    null, 'crossroads', {}, { mapId: 'x' }, { mapId: 'random' }, { mapId: 'random', seed: -1 },
    { mapId: 'random', seed: 2 ** 32 }, { mapId: 'random', seed: 1, size: 11 },
    { mapId: 'crossroads', turnLimit: 5 }, { mapId: 'crossroads', turnLimit: 30.5 }, { mapId: 'crossroads', turnLimit: 1e9 }, { mapId: 'crossroads', turnLimit: '30' },
    { mapId: 'crossroads', roundLimit: 1.5 }, { mapId: 'crossroads', roundLimit: -1 }, { mapId: 'crossroads', roundLimit: '9' },
  ]) assert.equal(cleanOptions(bad), null);
});

test('random matches keep every invariant', () => {
  const games = [...MAPS.map((m) => ({ mapId: m.id })), ...[10, 12, 14].map((size) => ({ mapId: 'random', seed: size, size }))];
  games.forEach((options, g) => {
    for (let round = 0; round < 4; round += 1) {
      const random = seededRandom(1000 * g + round);
      let state = deepFreeze(createGame(options, 1 + (round % 2)));
      for (let move = 0; move < 250 && !state.result; move += 1) {
        const action = deepFreeze(randomAction(state, random));
        const result = applyAction(state, action); // throws if it writes to its input
        assert.ok(result.ok);
        const { state: next, events } = result;
        assert.deepEqual(JSON.parse(JSON.stringify(next)), next);
        assert.deepEqual(replay(state, events), core(next));
        const waves = explosions(events).map((e) => e.wave);
        waves.forEach((w, i) => assert.ok(i === 0 ? w === 0 : w === waves[i - 1] || w === waves[i - 1] + 1));
        const derived = structuredClone(next);
        refreshDerived(derived);
        assert.deepEqual(derived.cells, next.cells);
        if (!next.result) next.cells.forEach((c) => {
          if (c.terrain === TERRAIN.BLOCKED) assert.deepEqual([c.owner, c.energy, c.capacity], [0, 0, 0]);
          else assert.ok(c.energy >= 0 && c.energy < c.capacity, 'the board is stable');
          if (c.owner === 0) assert.equal(c.energy, 0);
          assert.ok(c.fort >= 0 && c.fort <= RULES.MAX_FORT);
        });
        assert.ok(next.ap >= 0 && next.resources[1] >= 0 && next.resources[2] >= 0);
        assert.deepEqual(applyAction(JSON.parse(JSON.stringify(state)), action), result, 'deterministic');
        state = deepFreeze(next);
      }
    }
  });
});

test('the rules treat both sides alike', () => {
  for (const { id } of MAPS) {
    const random = seededRandom(id.length);
    let state = createGame({ mapId: id });
    const last = state.cells.length - 1;
    for (let move = 0; move < 150 && !state.result; move += 1) {
      const other = mirrored(state);
      for (const type of ['expand', 'charge', 'fortify', 'attack']) {
        assert.deepEqual(legalTargets(other, type).map((i) => last - i).reverse(), legalTargets(state, type));
      }
      const action = randomAction(state, random);
      const next = applyAction(state, action).state;
      // Holds for chains as well: explosions are ordered by compass direction, but the
      // board they settle to does not depend on that order (unless a base falls midway).
      if (next.result?.reason !== 'base') {
        const turned = applyAction(other, action.type === 'end' ? action : { ...action, index: last - action.index }).state;
        const expected = mirrored(next);
        assert.deepEqual(core(turned), core(expected));
        assert.deepEqual(turned.resources, expected.resources);
        assert.deepEqual(turned.stats, expected.stats);
      }
      state = next;
    }
  }
});

test('chains end by themselves on a full board of any map', () => {
  const games = [...MAPS.map((m) => ({ mapId: m.id })), ...[10, 12, 14].map((size) => ({ mapId: 'random', seed: 3, size }))];
  for (const options of games) {
    const full = createGame(options);
    // Every cell one orb short, all Blue's, so that capturing a base cannot stop the chain early.
    full.cells.forEach((c, i) => {
      if (c.terrain === TERRAIN.BLOCKED) return;
      Object.assign(c, { owner: 1, energy: capacityOf(full, i) - 1 });
    });
    full.bases[2] = full.bases[1]; // no enemy base to win by
    for (const i of [0, 1, 13, 70, full.cells.length - 1]) {
      if (full.cells[i].terrain === TERRAIN.BLOCKED) continue;
      const { state, events } = play(full, 'charge', i);
      const count = explosions(events).length;
      assert.ok(count > 0 && count < RULES.MAX_EXPLOSIONS, `${options.mapId}: ${count}`);
      assert.ok(state.cells.every((c) => c.terrain === TERRAIN.BLOCKED || c.energy < c.capacity));
    }
  }
});
