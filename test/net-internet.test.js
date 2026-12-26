import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocketServer } from 'ws';
import { SERVICE } from '../src/client/net/broker.js';
import { hostOnline, joinOnline, resumeOnline, spacedCode } from '../src/client/net/internet.js';
import { PeerSocket } from '../src/client/net/peer.js';

const OPTIONS = { mapId: 'crossroads' };

// Stand-ins for what lies outside the game: the broker, and WebRTC, which Node lacks.

let broker;

/** Behaves like the PeerJS broker, which also hangs up on messages it does not know. */
function startBroker() {
  const clients = new Map();
  const server = new WebSocketServer({ port: 0 });
  server.on('connection', (socket, request) => {
    const query = new URL(request.url, 'ws://x').searchParams;
    const [id, token] = [query.get('id'), query.get('token')];
    const say = (to, message) => to.send(JSON.stringify(message));
    const known = clients.get(id);
    if (known && known.token !== token) {
      say(socket, { type: 'ID-TAKEN', payload: { msg: 'ID is taken' } });
      return socket.close();
    }
    clients.set(id, { socket, token });
    if (!known) say(socket, { type: 'OPEN' });
    socket.on('close', () => clients.get(id)?.socket === socket && clients.delete(id));
    socket.on('message', (data) => {
      const { type, dst, payload } = JSON.parse(data);
      if (type === 'HEARTBEAT') return;
      const valid = ['OFFER', 'ANSWER'].includes(type) && payload.sdp.type === type.toLowerCase()
        && typeof payload.sdp.sdp === 'string' && payload.type === 'data' && payload.connectionId;
      if (!valid) return void socket.close();
      const target = clients.get(dst);
      if (target) say(target.socket, { type, src: id, dst, payload });
      else say(socket, { type: 'EXPIRE', src: dst, dst: id });
    });
    return undefined;
  });
  return { server, clients, url: `ws://127.0.0.1:${server.address().port}/peerjs?key=peerjs` };
}

const peers = [];
let blocked = false;

class FakeChannel {
  readyState = 'connecting';
  sent = 0;
  open() {
    this.readyState = 'open';
    this.onopen?.();
  }
  send(data) {
    assert.ok(data.length <= 16_001, 'a part is too large');
    this.sent += 1;
    setImmediate(() => this.other.onmessage?.({ data }));
  }
  close() {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    setImmediate(() => this.other?.close());
    this.onclose?.();
  }
}

class FakePeerConnection extends EventTarget {
  iceGatheringState = 'complete';
  connectionState = 'new';
  constructor() {
    super();
    this.index = peers.push(this) - 1;
  }
  createDataChannel() {
    this.channel = new FakeChannel();
    return this.channel;
  }
  async setLocalDescription() {
    this.localDescription = { type: this.remote ? 'answer' : 'offer', sdp: String(this.index) };
  }
  async setRemoteDescription({ type, sdp }) {
    this.remote = peers[Number(sdp)];
    if (type !== 'answer') return;
    if (blocked) {
      this.connectionState = 'failed';
      this.onconnectionstatechange?.();
      return;
    }
    const far = new FakeChannel();
    [far.other, this.channel.other] = [this.channel, far];
    this.remote.ondatachannel({ channel: far });
    far.open();
    this.channel.open();
  }
  close() {
    this.channel?.close();
  }
}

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

before(() => {
  broker = startBroker();
  SERVICE.broker = broker.url;
  globalThis.RTCPeerConnection = FakePeerConnection;
});
beforeEach(() => { blocked = false; });
after(() => {
  for (const { socket } of broker.clients.values()) socket.terminate();
  broker.server.close();
});

async function table() {
  const blueStore = useStorage();
  const lobby = await hostOnline({ name: 'Ada', options: OPTIONS });
  const ready = sessionOf(lobby);
  const redStore = useStorage();
  const guest = await joinOnline({ code: ` ${spacedCode(lobby.code).toLowerCase()} `, name: 'Bo' });
  const [blue, red] = [await ready, await sessionOf(guest)];
  return { lobby, guest, blue, red, blueStore, redStore };
}

test('a match over the internet, with rematch', async () => {
  const { lobby, blue, red } = await table();
  assert.match(lobby.code, /^[A-Z0-9]{6}$/);
  assert.match(spacedCode(lobby.code), /^...-...$/);
  assert.equal(blue.kind, 'online');
  assert.deepEqual([blue.you, red.you], [1, 2]);
  assert.deepEqual(red.names, [null, 'Ada', 'Bo']);
  assert.equal((await red.send({ type: 'end' })).code, 'turn');
  const seen = once(red, 'update');
  assert.equal((await blue.send({ type: 'charge', index: 0 })).ok, true);
  assert.equal((await seen).events[0].t, 'charge');
  assert.deepEqual(blue.state, red.state);
  assert.notEqual(blue.state, red.state);
  await blue.send({ type: 'end' });
  const over = once(blue, 'update');
  await red.send({ type: 'resign' });
  await over;
  assert.deepEqual(blue.score, [null, 1, 0]);
  const again = once(blue, 'start');
  await blue.rematch();
  await red.rematch();
  assert.equal((await again).state.first, 2);
  const gone = once(blue, 'closed');
  red.leave();
  assert.match((await gone).message, /Bo left/);
});

test('the guest hears it when the host leaves, during and after a match', async () => {
  const first = await table();
  const during = once(first.red, 'closed');
  first.blue.leave();
  assert.match((await during).message, /Ada left/);

  const second = await table();
  const over = once(second.red, 'update');
  await second.blue.send({ type: 'resign' });
  await over;
  const afterwards = once(second.red, 'closed');
  second.blue.leave();
  assert.ok((await afterwards).message);
});

test('the guest comes back after the connection drops', async () => {
  const { blue, red } = await table();
  const lost = once(red, 'link');
  const away = once(blue, 'peer');
  peers.at(-1).channel?.close();
  peers.at(-2).channel?.close();
  assert.equal((await lost).connected, false);
  assert.equal((await away).connected, false);
  await blue.send({ type: 'end' });
  const { state } = await once(red, 'sync');
  assert.equal(state.current, 2);
  assert.equal((await red.send({ type: 'end' })).ok, true);
  const gone = once(blue, 'closed');
  red.leave();
  await gone;
});

test('the host can reload the page', async () => {
  const { blue, red, blueStore } = await table();
  useStorage(blueStore);
  await blue.send({ type: 'end' });
  await sleep(20);
  const saved = new Map(blueStore);
  // The old page dies: its connections drop first, so nobody hears it say goodbye.
  const lost = once(red, 'link');
  peers.at(-1).channel?.close();
  peers.at(-2).channel?.close();
  await lost;
  useStorage();
  blue.leave();
  await sleep(20);
  useStorage(saved);
  const lobby = await resumeOnline();
  assert.equal(lobby.you, 1);
  const session = await sessionOf(lobby);
  assert.equal(session.state.current, 2);
  const { state } = await once(red, 'sync');
  assert.equal(state.current, 2);
  const update = once(session, 'update');
  assert.equal((await red.send({ type: 'end' })).ok, true);
  assert.equal((await update).state.current, 1);
  session.leave();
  assert.equal(await resumeOnline(), null);
});

test('a game that cannot be joined says why', async () => {
  useStorage();
  await assert.rejects(joinOnline({ code: 'BCD' }), /6 letters/);
  await assert.rejects(joinOnline({ code: 'BCDFGH' }), /No open game/);
  const { lobby, red, blue } = await table();
  useStorage();
  await assert.rejects(joinOnline({ code: lobby.code, name: 'Cy' }), { code: 'taken' });
  red.leave();
  blue.leave();

  const waiting = await hostOnline({ name: 'Ada', options: OPTIONS });
  blocked = true;
  await assert.rejects(joinOnline({ code: waiting.code, name: 'Bo' }), /do not allow a direct connection/);
  waiting.cancel();
  await assert.rejects(hostOnline({ options: { mapId: 'nope' } }), { code: 'options' });

  const real = SERVICE.broker;
  SERVICE.broker = 'ws://127.0.0.1:9/?';
  try {
    await assert.rejects(hostOnline({ options: OPTIONS }), { code: 'offline', message: /could not be reached/ });
    await assert.rejects(joinOnline({ code: 'BCDFGH' }), /could not be reached/);
  } finally {
    SERVICE.broker = real;
  }
});

test('long texts travel in parts, and floods are cut off', async () => {
  const pair = [new FakeChannel(), new FakeChannel()];
  [pair[0].other, pair[1].other] = pair.toReversed();
  const [a, b] = pair.map((channel) => {
    const socket = new PeerSocket(new FakePeerConnection(), { maxText: 100_000 });
    socket.use(channel);
    channel.open();
    return socket;
  });
  const heard = [];
  b.onmessage = ({ data }) => heard.push(data);
  const long = 'x'.repeat(40_000);
  a.send(long);
  a.send('');
  a.send('{}');
  await sleep(10);
  assert.deepEqual(heard, [long, '', '{}']);
  assert.equal(pair[0].sent, 5);
  const closed = new Promise((resolve) => { b.onclose = resolve; });
  a.send('x'.repeat(150_000));
  await closed;
  assert.equal(b.isOpen, false);
  assert.equal(heard.length, 3);
});
