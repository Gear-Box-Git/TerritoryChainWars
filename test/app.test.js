import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { ACTION, MAPS, applyAction, createGame, legalTargets } from '../src/engine/index.js';
import { LEVELS } from '../src/client/ai/levels.js';
import { cleanHome } from '../src/client/app/arrival.js';
import { demoMove } from '../src/client/app/bot.js';
import { LESSONS } from '../src/client/app/lessons.js';
import { LocalSession, readSavedMatch, restoreState } from '../src/client/app/local-session.js';
import { cleanSettings, defaultSettings } from '../src/client/app/settings.js';
import {
  coord, forecastText, logText, mapTitle, nextIncome, reasonText, refusalText, smartType,
} from '../src/client/app/wording.js';
import { playMatch } from '../tools/sim/match.js';

const names = [null, 'Ana', 'Ben'];
const options = { mapId: 'crossroads' };
const copy = (value) => JSON.parse(JSON.stringify(value));

beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
});

test('a match survives saving, with every map', async () => {
  for (const map of MAPS) {
    const session = new LocalSession({ options: { mapId: map.id }, names });
    for (let i = 0; i < 25 && !session.state.result; i += 1) await session.send(demoMove(session.state, () => 0.5));
    if (session.state.result) continue;
    const restored = LocalSession.restore();
    assert.deepEqual(restored.state, session.state);
    assert.deepEqual(restored.names, names);
  }
});

test('damaged saves are refused and deleted', () => {
  const good = createGame(options);
  assert.ok(restoreState(copy(good)));
  const damage = [
    (s) => { s.cells.pop(); },
    (s) => { s.cells[5].owner = 7; },
    (s) => { s.cells[5].energy = 3; },
    (s) => { s.cells[1].energy = 99; },
    (s) => { s.cells[1].fort = 9; },
    (s) => { s.cells[0].owner = 2; },
    (s) => { s.cells[3].terrain = 'lava'; },
    (s) => { s.current = 2; },
    (s) => { s.ap = 50; },
    (s) => { s.resources = [null, -1, 5]; },
    (s) => { s.stats = null; },
    (s) => { s.options = { mapId: 'nowhere' }; },
    (s) => { s.turn = 'x'; },
  ];
  for (const change of damage) {
    const bad = copy(good);
    change(bad);
    assert.equal(restoreState(bad), null, String(change));
  }
  for (const raw of ['nonsense', '{"version":1}', '{"version":9}', '[]', '1']) {
    localStorage.setItem('tcw.match', raw);
    assert.equal(readSavedMatch(), null);
    assert.equal(localStorage.getItem('tcw.match') === null || raw === 'nonsense', true);
  }
});

test('undo goes back within the turn only', async () => {
  const session = new LocalSession({ options });
  const start = session.state;
  await session.send({ type: ACTION.EXPAND, index: 2 });
  await session.send({ type: ACTION.CHARGE, index: 2 });
  assert.equal(session.canUndo(), true);
  await session.undo();
  await session.undo();
  assert.deepEqual(session.state, start);
  assert.equal(session.canUndo(), false);
  await session.send({ type: ACTION.EXPAND, index: 2 });
  await session.send({ type: ACTION.END });
  assert.equal(session.canUndo(), false);
});

test('rematches alternate the first player and keep the score', async () => {
  const session = new LocalSession({ options, names });
  await session.send({ type: ACTION.RESIGN });
  assert.deepEqual(session.score, [null, 0, 1]);
  assert.equal(session.canAct(), false);
  assert.equal(readSavedMatch(), null);
  session.rematch();
  assert.equal(session.state.current, 2);
  await session.send({ type: ACTION.RESIGN });
  assert.deepEqual(session.score, [null, 1, 1]);
  session.rematch();
  assert.equal(session.state.current, 1);
});

test('a refused action changes nothing', async () => {
  const session = new LocalSession({ options });
  const before = session.state;
  const answer = await session.send({ type: ACTION.EXPAND, index: 70 });
  assert.equal(answer.ok, false);
  assert.ok(answer.message);
  assert.equal(session.state, before);
});

test('every tutorial lesson can be finished as written', () => {
  for (const { title, start, moves } of LESSONS) {
    let state = start();
    for (const { type, index } of moves) {
      assert.equal(smartType(state, index, 1), type, `${title}: a plain click does something else`);
      const result = applyAction(state, { type, index });
      assert.ok(result.ok, `${title}: ${result.message}`);
      state = result.state;
    }
    if (title === 'Charge') assert.equal(state.stats[1].explosions, 1);
    if (title === 'Attack') assert.equal(state.cells[moves[0].index].owner, 1);
    if (title === 'Cut the supply') {
      const cut = (s) => s.cells.filter((c) => c.owner === 2 && !c.supplied).length;
      assert.equal(cut(start()), 0);
      assert.equal(cut(state), 3);
    }
    assert.equal(Boolean(state.result), title === 'Take the base');
  }
});

test('wording: coordinates, forecasts and refusals', () => {
  const state = createGame(options);
  assert.equal(coord(state, 0), 'A1');
  assert.equal(coord(state, 143), 'L12');
  assert.equal(mapTitle(state.options), 'Crossroads');
  assert.equal(nextIncome(state, 2), applyAction(state, { type: 'end' }).events[0].income);
  assert.equal(nextIncome(state, 1), 1);
  for (const type of ['expand', 'charge', 'fortify']) {
    for (const index of legalTargets(state, type)) {
      const result = applyAction(state, { type, index });
      const text = forecastText(state, { type, index }, result, names);
      assert.match(text, /^[A-Z].*\.$/);
      assert.ok(logText(state, { type, index }, result.events).endsWith(coord(state, index)));
    }
  }
  assert.match(refusalText(state, { type: 'expand', index: 70 }, 1), /Not next to/);
  assert.match(refusalText(state, { type: 'attack', index: 143 }, 1), /explosion/);
  assert.match(refusalText({ ...state, ap: 1 }, { type: 'fortify', index: 1 }, 1), /You have 1 left/);
  const over = applyAction(state, { type: 'resign' }).state;
  assert.equal(reasonText(over, names), 'Ana resigned.');
});

test('settings: bad values fall back', () => {
  const defaults = defaultSettings();
  assert.deepEqual(cleanSettings(null), defaults);
  assert.deepEqual(cleanSettings({ effects: 'loud', speed: 77, patterns: 1, extra: 1 }), defaults);
  assert.equal(cleanSettings({ effects: 5 }).effects, 1);
  assert.equal(cleanSettings({ patterns: true }).patterns, true);
});

test('the way home leads only to this PC', () => {
  assert.equal(cleanHome('http://localhost:4747/client/?x=1'), 'http://localhost:4747/');
  assert.equal(cleanHome('http://127.0.0.1:4748'), 'http://127.0.0.1:4748/');
  for (const bad of [
    null, '', 'nonsense', 'http://localhost/', 'https://localhost:4747/', 'http://evil.example:4747/',
    'http://localhost.evil.example:80/', 'http://localhost:4747@evil.example/', 'javascript:alert(1)',
  ]) assert.equal(cleanHome(bad), null, String(bad));
});

const computerTurn = async (session) => {
  while (session.computerToMove) assert.ok((await session.send(await session.computerAction())).ok);
};

test('the computer plays whole legal matches on every level, from either side', async () => {
  for (const { id: level } of LEVELS) {
    for (const player of [1, 2]) {
      const session = new LocalSession({ options: { ...options, roundLimit: 8 }, names, computer: { player, level } });
      assert.equal(session.you, 3 - player);
      while (!session.state.result) {
        assert.equal(session.canAct(), session.state.current !== player);
        await computerTurn(session);
        assert.equal(session.canUndo(), false);
        if (!session.state.result) await session.send({ type: ACTION.END });
      }
      assert.equal(session.state.result.winner, player, `${level} should beat a player who only passes`);
    }
  }
});

test('a match against the computer can be saved, continued, resigned and replayed', async () => {
  const session = new LocalSession({ options, names, computer: { player: 2, level: 'easy' } });
  await session.send({ type: ACTION.END });
  await session.send(await session.computerAction());
  const restored = LocalSession.restore();
  assert.deepEqual(restored.computer, session.computer);
  assert.equal(restored.you, 1);
  assert.deepEqual(restored.state, session.state);
  await computerTurn(restored);
  assert.equal(restored.canAct(), true);
  await restored.send({ type: ACTION.END });
  // Resigning during the computer's turn gives up your side, not its side.
  await restored.send({ type: ACTION.RESIGN });
  assert.equal(restored.state.result.winner, 2);
  restored.rematch();
  assert.equal(restored.computerToMove, true);
  await computerTurn(restored);
  assert.equal(restored.canAct(), true);

  const saved = JSON.parse(localStorage.getItem('tcw.match'));
  for (const computer of [{ player: 3, level: 'easy' }, { player: 2, level: 'godlike' }, 'yes']) {
    localStorage.setItem('tcw.match', JSON.stringify({ ...saved, computer }));
    assert.equal(readSavedMatch(), null);
  }
});

test('a move the computer was still thinking about is dropped when the match changes', async () => {
  const session = new LocalSession({ options, names, computer: { player: 1, level: 'hard' } });
  const thinking = session.computerAction();
  await session.send({ type: ACTION.RESIGN });
  assert.equal(await thinking, null);
});

test('each level of the computer beats the one below it', () => {
  for (const [strong, weak] of [['medium', 'easy'], ['hard', 'medium']]) {
    let wins = 0;
    for (let seed = 0; seed < 6; seed += 1) {
      const first = 1 + (seed % 2);
      const { winner } = playMatch({ options, seed, first, bots: [strong, weak] });
      wins += winner === 1;
    }
    assert.ok(wins >= 4, `${strong} won ${wins} of 6 against ${weak}`);
  }
});
