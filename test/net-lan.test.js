import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from '../src/server/app.js';
import { hostGame, joinGame, listGames, remoteJoinUrl, resumeGame, serverInfo } from '../src/client/net/lan.js';

const OPTIONS = { mapId: 'crossroads' };
let server;

/** Both players live in one process, so each gets a storage of their own by swapping. */
function useStorage(map = new Map()) {
  globalThis.sessionStorage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
  return map;
}

const once = (target, type) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no "${type}" event`)), 8000);
    target.addEventListener(type, ({ detail }) => { clearTimeout(timer); resolve(detail); }, { once: true });
  });
const sessionOf = async (lobby) => lobby.session ?? (await once(lobby, 'ready')).session;

before(async () => {
  server = await startServer({ port: 0, discovery: false });
  globalThis.location = new URL(`http://127.0.0.1:${server.port}/client/`);
});
after(() => {
  // serverInfo() keeps a connection open for as long as the page lives.
  globalThis.WebSocket = class {};
  return server.close();
});

async function table() {
  const blueStore = useStorage();
  const lobby = await hostGame({ name: 'Ada', options: OPTIONS });
  assert.equal(lobby.session, null);
  const ready = sessionOf(lobby);
  const redStore = useStorage();
  const guest = await joinGame({ code: lobby.code, name: 'Bo' });
  return { lobby, guest, blue: await ready, red: await sessionOf(guest), blueStore, redStore };
}

test('a match through the client API, with rematch', async () => {
  const { lobby, blue, red } = await table();
  assert.equal(lobby.you, 1);
  assert.deepEqual(blue.names, [null, 'Ada', 'Bo']);
  assert.equal(blue.canAct(), true);
  assert.equal(red.canAct(), false);
  assert.equal(red.canUndo(), false);
  assert.equal((await red.send({ type: 'end' })).code, 'turn');
  const seen = once(red, 'update');
  assert.equal((await blue.send({ type: 'charge', index: 0 })).ok, true);
  const { action, events } = await seen;
  assert.deepEqual(action, { type: 'charge', index: 0 });
  assert.equal(events[0].t, 'charge');
  assert.deepEqual(blue.state, red.state);
  await blue.send({ type: 'end' });
  await blue.send({ type: 'resign' });
  assert.deepEqual(blue.score, [null, 0, 1]);
  const asked = once(red, 'peer');
  await blue.rematch();
  assert.equal((await asked).rematch, true);
  const again = once(blue, 'start');
  await red.rematch();
  assert.equal((await again).state.first, 2);
  const gone = once(blue, 'closed');
  red.leave();
  assert.match((await gone).message, /Bo left/);
  assert.equal((await blue.send({ type: 'end' })).ok, false);
});

test('the link heals itself after the connection drops', async () => {
  const { blue, red } = await table();
  const lost = once(red, 'link');
  const back = once(blue, 'peer');
  for (const room of server.rooms.byCode.values()) room.seats[2]?.conn?.ws.terminate();
  assert.equal((await lost).connected, false);
  assert.equal((await red.send({ type: 'end' })).code, 'offline');
  assert.equal((await back).connected, false);
  await blue.send({ type: 'end' });
  const { state } = await once(red, 'sync');
  assert.equal(state.current, 2);
  assert.equal(red.canAct(), true);
  assert.equal((await red.send({ type: 'end' })).ok, true);
  red.leave();
  blue.leave();
});

test('a reload resumes the match, and only in that window', async () => {
  const { blue, red, redStore } = await table();
  useStorage();
  assert.equal(await resumeGame(), null);
  useStorage(redStore);
  const replaced = once(red, 'closed');
  const lobby = await resumeGame();
  assert.equal(lobby.you, 2);
  const session = await sessionOf(lobby);
  assert.equal(session.state.current, 1);
  assert.match((await replaced).message, /another window/);
  session.leave();
  blue.leave();
  assert.equal(await resumeGame(), null);
});

test('cancel closes the lobby, wrong codes are refused', async () => {
  useStorage();
  const lobby = await hostGame({ name: '', options: OPTIONS });
  const { here } = await listGames();
  assert.equal(here.find((game) => game.code === lobby.code).host, 'Blue');
  lobby.cancel();
  await assert.rejects(joinGame({ code: 'ZZZZ' }), { code: 'not-found' });
  await assert.rejects(joinGame({ code: 'x'.repeat(9999) }), { code: 'not-found' });
  await assert.rejects(hostGame({ options: { mapId: 'nope' } }), { code: 'options' });
  assert.equal((await listGames()).here.some((game) => game.code === lobby.code), false);
});

test('without a server everything fails quickly', async () => {
  const info = await serverInfo();
  assert.equal(typeof info.name, 'string');
  const real = globalThis.location;
  try {
    globalThis.location = new URL('file:///C:/game.html');
    await assert.rejects(serverInfo());
    await assert.rejects(hostGame({ options: OPTIONS }), { code: 'no-server' });
    assert.equal(await resumeGame(), null);
    globalThis.location = new URL('http://127.0.0.1:9/');
    await assert.rejects(serverInfo());
    await assert.rejects(joinGame({ code: 'ABCD' }), { code: 'offline' });
  } finally {
    globalThis.location = real;
  }
});

test('remoteJoinUrl understands what players type', () => {
  const url = (target, extra) => remoteJoinUrl(target, extra);
  assert.equal(url('192.168.1.20', { code: 'ABCD', name: 'Bo & Co' }), 'http://192.168.1.20:4747/client/?join=ABCD&name=Bo+%26+Co');
  assert.equal(url(' 192.168.1.20:5000 '), 'http://192.168.1.20:5000/client/');
  assert.equal(url('http://gamepc:4747/client/?x=1'), 'http://gamepc:4747/client/');
  assert.equal(url('http://10.0.0.1:80/'), 'http://10.0.0.1:80/client/');
  assert.equal(url({ url: 'http://10.0.0.2:4748/', code: 'WXYZ' }, { name: 'Bo' }), 'http://10.0.0.2:4748/client/?join=WXYZ&name=Bo');
  for (const bad of ['', 'javascript:alert(1)', 'https://x', 'file:///c:/', 'a b', null, {}]) {
    assert.throws(() => url(bad), { code: 'address' }, String(bad));
  }
});
