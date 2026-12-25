import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, RANDOM_SIZES, TERRAIN, createGame, generateMap, mapFor, mapProblems, neighbours, parseRows } from '../src/engine/index.js';

/** Steps from Blue's base to every cell. By symmetry the same list, reversed, serves Red. */
function steps(map) {
  const state = { ...map, cells: map.terrain.map((terrain, i) => ({ terrain, x: i % map.width, y: Math.floor(i / map.width) })) };
  const dist = new Map([[0, 0]]);
  for (const [i, d] of dist) for (const n of neighbours(state, i)) if (!dist.has(n)) dist.set(n, d + 1);
  return dist;
}
const cellsOf = (map, kind) => map.terrain.flatMap((t, i) => (t === kind ? [i] : []));

test('there are at least five hand-made maps, beginner map first', () => {
  assert.ok(MAPS.length >= 5);
  assert.equal(MAPS[0].id, 'crossroads');
  for (const key of ['id', 'name', 'blurb']) assert.equal(new Set(MAPS.map((m) => m[key])).size, MAPS.length);
});

for (const { id, rows, blurb } of MAPS) {
  test(`map ${id} is fair and has a working economy`, () => {
    const map = parseRows(rows);
    assert.deepEqual([map.width, map.height], [12, 12]);
    assert.deepEqual(mapProblems(map), []);
    assert.ok(blurb.length > 10);
    const dist = steps(map);
    const nodes = cellsOf(map, TERRAIN.RESOURCE);
    const last = map.terrain.length - 1;
    const near = nodes.filter((i) => dist.get(i) + 3 <= dist.get(last - i));
    const contested = nodes.filter((i) => Math.abs(dist.get(i) - dist.get(last - i)) < 3);
    assert.ok(near.length >= 2 && near.length <= 4, `${near.length} resource cells per side`);
    assert.ok(contested.length >= 2, `${contested.length} contested resource cells`);
    assert.ok(cellsOf(map, TERRAIN.FORTRESS).length >= 2);
    assert.equal(createGame({ mapId: id }).cells.length, 144);
  });
}

test('parseRows and mapProblems reject bad maps', () => {
  assert.throws(() => parseRows(['A..', '..']));
  assert.throws(() => parseRows(['A.x', '..B']));
  const change = (edits) => {
    const map = parseRows(['A.....', '......', '......', '......', '......', '.....B']);
    for (const [i, t] of Object.entries(edits)) map.terrain[i] = t;
    return mapProblems(map).join('; ');
  };
  assert.equal(change({}), '');
  assert.match(change({ 9: 'blocked' }), /symmetrical/);
  assert.match(change({ 0: 'normal', 35: 'normal' }), /bases/);
  assert.match(change({ 1: 'blocked', 34: 'blocked' }), /starting cell/);
  assert.match(change({ 4: 'blocked', 11: 'blocked', 24: 'blocked', 31: 'blocked' }), /reached/);
  assert.match(mapProblems(parseRows(['A..', '...', '..B'])).join(), /smaller/);
});

test('random maps are the same for the same seed', () => {
  for (const size of RANDOM_SIZES) assert.deepEqual(generateMap(42, size), generateMap(42, size));
  assert.notDeepEqual(generateMap(1), generateMap(2));
  assert.deepEqual(mapFor({ mapId: 'random', seed: 5, size: 10 }), generateMap(5, 10));
});

test('random maps are fair, open and evenly spread', () => {
  for (const size of RANDOM_SIZES) {
    for (let k = 0; k < 60; k += 1) {
      const map = generateMap((k * 71993) >>> 0, size);
      const label = `size ${size}, seed ${k * 71993}`;
      assert.deepEqual(mapProblems(map), [], label);
      const dist = steps(map);
      const nodes = cellsOf(map, TERRAIN.RESOURCE);
      assert.equal(nodes.length, size === 10 ? 6 : 8, label);
      assert.ok(nodes.some((i) => dist.get(i) <= 5), label);
      const gap = (a, b) => Math.abs((a % size) - (b % size)) + Math.abs(Math.floor(a / size) - Math.floor(b / size));
      for (const a of nodes) for (const b of nodes) assert.ok(a === b || gap(a, b) >= 3, label);
      for (let i = 0; i < map.terrain.length - size - 1; i += 1) {
        const square = i % size < size - 1 ? [i, i + 1, i + size, i + size + 1] : [];
        assert.ok(!square.length || square.some((c) => map.terrain[c] !== TERRAIN.BLOCKED), label);
      }
    }
  }
});
