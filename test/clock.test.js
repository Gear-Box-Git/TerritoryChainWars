import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TurnClock } from '../src/engine/index.js';
import { Rooms } from '../src/engine/rooms.js';
import { LocalSession } from '../src/client/app/local-session.js';

const LIMIT = 30;
const options = { mapId: 'crossroads', turnLimit: LIMIT };

test('a clock runs, pauses and travels as JSON', () => {
  let time = 0;
  const now = () => time;
  const clock = new TurnClock(1000, now);
  time += 500;
  assert.equal(clock.left, 1000, 'it starts out paused');
  clock.start();
  time += 300;
  clock.start();
  assert.equal(clock.left, 700, 'starting twice changes nothing');
  const copy = TurnClock.from(JSON.parse(JSON.stringify(clock)), now);
  clock.pause();
  time += 200;
  assert.equal(clock.left, 700);
  assert.equal(copy.left, 500);
  time += 9000;
  assert.equal(copy.left, 0);
  for (const raw of [null, undefined, 5, {}, { left: '9' }, { left: NaN }]) assert.equal(TurnClock.from(raw), null);
});

function table(t, extra = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const rooms = new Rooms(extra);
  const conn = () => ({
    sent: [],
    send(message) { this.sent.push(JSON.parse(JSON.stringify(message))); },
    drop() {},
    last(type) { return this.sent.findLast((m) => m.t === type); },
  });
  const [blue, red] = [conn(), conn()];
  const { code, token } = rooms.host(blue, { options });
  const seat = rooms.join(red, { code });
  return { rooms, blue, red, code, tokens: [null, token, seat.token], conn, settled: () => new Promise((resolve) => queueMicrotask(resolve)) };
}

test('the host ends a turn when its time is up', async (t) => {
  let changes = 0;
  const { rooms, blue, red, settled } = table(t, { onChange: () => { changes += 1; } });
  await settled();
  assert.deepEqual(red.last('start').clock, { left: LIMIT * 1000, running: true });

  t.mock.timers.tick(10_000);
  rooms.request(blue, { t: 'act', action: { type: 'charge', index: 0 } });
  assert.deepEqual(red.last('update').clock, { left: 20_000, running: true }, 'a move does not add time');
  assert.equal(red.last('update').timeUp, false);

  const before = changes;
  t.mock.timers.tick(19_999);
  assert.equal(red.last('update').state.current, 1);
  t.mock.timers.tick(1);
  for (const player of [blue, red]) {
    const update = player.last('update');
    assert.equal(update.timeUp, true);
    assert.deepEqual(update.action, { type: 'end' });
    assert.equal(update.state.current, 2);
    assert.deepEqual(update.clock, { left: LIMIT * 1000, running: true });
  }
  assert.ok(changes > before, 'an internet host saves the match then');

  // Ending the turn early deals a fresh clock, and the old one no longer counts.
  t.mock.timers.tick(20_000);
  rooms.request(red, { t: 'act', action: { type: 'end' } });
  t.mock.timers.tick(20_000);
  assert.equal(blue.last('update').state.turn, 3);

  rooms.request(red, { t: 'act', action: { type: 'resign' } });
  const messages = blue.sent.length;
  assert.equal(blue.last('update').clock, null);
  t.mock.timers.tick(100_000);
  assert.equal(blue.sent.length, messages, 'nothing runs after the match');
});

test('the clock waits for a player who lost the connection', async (t) => {
  const { rooms, blue, red, code, tokens, conn, settled } = table(t);
  await settled();
  t.mock.timers.tick(10_000);
  rooms.disconnected(red);
  assert.equal(blue.last('peer').clock.running, true, 'the other player being away changes nothing');
  rooms.disconnected(blue);
  t.mock.timers.tick(60_000);

  const back = conn();
  assert.equal(rooms.resume(back, { code, token: tokens[1] }).ok, true);
  await settled();
  assert.deepEqual(back.last('sync').clock, { left: 20_000, running: true });
  assert.equal(back.last('sync').state.turn, 1);
  t.mock.timers.tick(20_000);
  assert.equal(back.last('update').state.current, 2);
  assert.deepEqual(back.last('update').clock, { left: LIMIT * 1000, running: false });
});

test('a restored room keeps the time that was left', async (t) => {
  const { rooms, code, tokens, conn, settled } = table(t);
  await settled();
  t.mock.timers.tick(12_000);
  const saved = JSON.parse(JSON.stringify(rooms.snapshot(code)));
  rooms.closeAll('');
  const later = new Rooms();
  later.restore(saved);
  t.mock.timers.tick(50_000);
  const back = conn();
  later.resume(back, { code, token: tokens[1] });
  await settled();
  assert.deepEqual(back.last('sync').clock, { left: 18_000, running: true });
});

test('absent players do not keep a room alive by running out of time', async (t) => {
  const { rooms, blue, settled } = table(t, { limits: { idleMs: 100_000 } });
  await settled();
  t.mock.timers.tick(101_000);
  assert.equal(blue.last('update').timeUp, true);
  rooms.sweep();
  assert.equal(rooms.busy, false);
});

test('a match on one PC has a clock for people only', async (t) => {
  let time = 0;
  t.mock.method(performance, 'now', () => time);
  assert.equal(new LocalSession({ options: { mapId: 'crossroads' } }).clock, null);

  const session = new LocalSession({ options, computer: { player: 2, level: 'easy' } });
  const first = session.clock;
  first.start();
  time += 5000;
  await session.send({ type: 'charge', index: 0 });
  await session.undo();
  assert.equal(session.clock, first);
  assert.equal(first.left, 25_000, 'undo gives no time back');

  let detail;
  session.addEventListener('update', (event) => ({ detail } = event));
  time += 25_000;
  await session.send({ type: 'end' });
  assert.equal(detail.timeUp, true);
  assert.equal(session.clock, null, 'the computer has no clock');
  await session.send({ type: 'end' });
  assert.equal(detail.timeUp, false);
  assert.equal(session.clock.left, 30_000);
  session.rematch();
  assert.equal(session.clock, null, 'the computer opens the rematch');
});
