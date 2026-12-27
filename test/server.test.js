import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import http from 'node:http';
import net from 'node:net';
import { after, before, describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { startServer } from '../src/server/app.js';
import { assetKey } from '../src/server/assets.js';
import { openGame } from '../src/server/browser.js';
import { Discovery } from '../src/server/discovery.js';
import { hostAllowed, isVirtual, lanAddresses } from '../src/server/network.js';
import { Rooms } from '../src/engine/rooms.js';
import { cleanName } from '../src/engine/text.js';
import { applyAction, legalTargets } from '../src/engine/index.js';

const OPTIONS = { mapId: 'crossroads' };
const start = (extra) => startServer({ port: 0, discovery: false, ...extra });

/** A bare protocol client. */
async function client(port, { path = '/ws', headers, autoPong = true } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers, autoPong });
  const inbox = [];
  const waiting = [];
  let id = 0;
  ws.on('message', (data) => {
    const message = JSON.parse(data);
    const i = waiting.findIndex((w) => w.wants(message));
    if (i >= 0) waiting.splice(i, 1)[0].resolve(message);
    else inbox.push(message);
  });
  const closed = new Promise((resolve) => ws.on('close', (code) => resolve(code)));
  ws.on('error', () => {});
  const next = (wants) => {
    const i = inbox.findIndex(wants);
    if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No such message arrived')), 4000);
      waiting.push({ wants, resolve: (m) => { clearTimeout(timer); resolve(m); } });
    });
  };
  await new Promise((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('unexpected-response', (_, response) => reject(new Error(String(response.statusCode))));
    ws.on('error', reject);
  });
  return {
    ws,
    closed,
    next: (t) => next((m) => m.t === t),
    ask(message) {
      id += 1;
      const mine = id;
      ws.send(JSON.stringify({ ...message, id: mine }));
      return next((m) => m.t === 'answer' && m.id === mine);
    },
    act: (type, index) => ({ t: 'act', action: { type, index } }),
  };
}

async function match(port, options = OPTIONS) {
  const blue = await client(port);
  const red = await client(port);
  const seat1 = await blue.ask({ t: 'host', name: 'Ada', options });
  assert.equal(seat1.ok, true);
  const seat2 = await red.ask({ t: 'join', code: seat1.code.toLowerCase(), name: ' Bo\u202e  b\n' });
  assert.equal(seat2.ok, true);
  const first = await blue.next('start');
  await red.next('start');
  return { blue, red, seat1, seat2, state: first.state, names: first.names };
}

const get = (port, path, headers = {}, method = 'GET') =>
  new Promise((resolve, reject) => {
    http
      .request({ host: '127.0.0.1', port, path, headers, method }, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (part) => { body += part; });
        response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
      })
      .on('error', reject)
      .end();
  });

describe('server', () => {
  let server;
  let port;
  before(async () => {
    server = await start({ socketLimits: { burst: 100000, perSecond: 100000, socketsPerAddress: 100 } });
    port = server.port;
  });
  after(() => server.close());

  test('two clients play a match to the end', async () => {
    const { blue, red, names, state: opening } = await match(port, { ...OPTIONS, roundLimit: 6 });
    assert.deepEqual(names, [null, 'Ada', 'Bo b']);
    let state = opening;
    while (!state.result) {
      const [me, other] = state.current === 1 ? [blue, red] : [red, blue];
      const type = ['attack', 'expand', 'charge'].find((t) => legalTargets(state, t).length) ?? 'end';
      const action = type === 'end' ? { type } : { type, index: legalTargets(state, type)[0] };
      const expected = applyAction(state, action);
      assert.equal((await me.ask({ t: 'act', action })).ok, true);
      const mine = await me.next('update');
      const theirs = await other.next('update');
      assert.deepEqual(mine, theirs);
      assert.deepEqual(mine.state, JSON.parse(JSON.stringify(expected.state)));
      assert.deepEqual(mine.events, JSON.parse(JSON.stringify(expected.events)));
      state = mine.state;
    }
    assert.equal(state.result.reason, 'limit');
    assert.equal((await blue.ask(blue.act('end'))).code, 'over');
    blue.ws.close();
    red.ws.close();
  });

  test('illegal and out-of-turn actions are refused and change nothing', async () => {
    const { blue, red, state } = await match(port);
    assert.equal((await red.ask(red.act('end'))).code, 'turn');
    assert.equal((await blue.ask(blue.act('expand', 143))).ok, false);
    for (const action of [
      null, 5, [], 'end', {}, { type: 'constructor' }, { type: '__proto__' }, { type: 'expand' },
      { type: 'expand', index: -1 }, { type: 'expand', index: 1.5 }, { type: 'expand', index: '1' },
      { type: 'charge', index: 1e9 }, { type: 'charge', index: { a: 1 } }, { type: ['end'] },
    ]) {
      assert.equal((await blue.ask({ t: 'act', action })).ok, false, JSON.stringify(action));
    }
    await blue.ask(blue.act('charge', 0));
    const update = await red.next('update');
    assert.equal(update.state.cells[0].energy, state.cells[0].energy + 1);
    assert.equal(update.state.ap, state.ap - 1);
    blue.ws.close();
    red.ws.close();
  });

  test('a player who drops comes back to the same match', async () => {
    const { blue, red, seat2 } = await match(port);
    red.ws.terminate();
    assert.deepEqual(await blue.next('peer'), { t: 'peer', connected: false, rematch: false, left: false, clock: null });
    await blue.ask(blue.act('charge', 0));
    await blue.ask(blue.act('end'));

    const thief = await client(port);
    assert.equal((await thief.ask({ t: 'resume', code: seat2.code, token: 'x'.repeat(32) })).code, 'gone');
    assert.equal((await thief.ask({ t: 'resume', code: seat2.code })).code, 'gone');
    assert.equal((await thief.ask({ t: 'join', code: seat2.code, name: 'Eve' })).code, 'taken');

    const again = await client(port);
    const answer = await again.ask({ t: 'resume', code: seat2.code, token: seat2.token });
    assert.equal(answer.you, 2);
    const sync = await again.next('sync');
    assert.equal(sync.state.current, 2);
    assert.equal((await blue.next('peer')).connected, true);
    assert.equal((await again.ask(again.act('end'))).ok, true);

    // The same seat in a second window takes over from the first.
    const second = await client(port);
    assert.equal((await second.ask({ t: 'resume', code: seat2.code, token: seat2.token })).ok, true);
    assert.equal(await again.closed, 4001);
    for (const c of [blue, thief, second]) c.ws.close();
  });

  test('a rematch needs both players, swaps the first move and keeps score', async () => {
    const { blue, red } = await match(port);
    assert.equal((await blue.ask({ t: 'rematch' })).code, 'playing');
    await red.ask(red.act('resign'));
    assert.deepEqual((await blue.next('update')).score, [null, 1, 0]);
    await blue.ask({ t: 'rematch' });
    assert.equal((await red.next('peer')).rematch, true);
    await red.ask({ t: 'rematch' });
    const second = await blue.next('start');
    assert.equal(second.state.first, 2);
    assert.deepEqual(second.score, [null, 1, 0]);
    await blue.ask(blue.act('resign'));
    await red.ask({ t: 'rematch' });
    await blue.ask({ t: 'rematch' });
    const third = await blue.next('start');
    assert.equal(third.state.first, 1);
    assert.deepEqual(third.score, [null, 1, 1]);
    await red.ask({ t: 'leave' });
    assert.equal((await blue.next('peer')).rematch, true); // from red's request above
    assert.deepEqual(await blue.next('peer'), { t: 'peer', connected: false, rematch: false, left: true, clock: null });
    assert.match((await blue.next('closed')).message, /Bo b left/);
    blue.ws.close();
    red.ws.close();
  });

  test('malformed messages close only the connection that sent them', async () => {
    const { blue, red } = await match(port);
    const cases = [
      ['{', 1007], ['null', 1007], ['[]', 1007], ['"x"', 1007], ['{}', 1007],
      ['{"t":"host","id":"1"}', 1007], ['{"t":"host","id":-1}', 1007],
      ['['.repeat(3000), 1007], [`{"t":"join","id":1,"code":"${'x'.repeat(9000)}"}`, 1009],
      [Buffer.from([1, 2, 3]), 1003],
    ];
    for (const [data, code] of cases) {
      const bad = await client(port);
      bad.ws.send(data);
      assert.equal(await bad.closed, code, String(data).slice(0, 40));
    }
    const odd = await client(port);
    for (const message of [
      { t: 'toString' }, { t: null }, { t: { a: 1 } }, { t: 'act' }, { t: 'rematch' }, { t: 'join' },
      { t: 'join', code: {} }, { t: 'join', code: ['A'] }, { t: 'resume', code: 1, token: null },
      { t: 'host' }, { t: 'host', options: [] }, { t: 'host', options: { mapId: '__proto__' } },
      { t: 'host', options: { mapId: 'random', seed: 1, size: 9999 } },
      { t: 'host', options: { mapId: 'crossroads', roundLimit: 1e99 } },
    ]) {
      assert.equal((await odd.ask(message)).ok, false, JSON.stringify(message));
    }
    assert.equal((await odd.ask({ t: 'host', name: { a: 1 }, options: OPTIONS })).ok, true);
    assert.equal((await odd.ask({ t: 'host', options: OPTIONS })).code, 'seated');
    assert.equal((await blue.ask(blue.act('charge', 0))).ok, true);
    for (const c of [blue, red, odd]) c.ws.close();
  });

  test('raw garbage on the port does no harm', async () => {
    for (const data of ['\0\0\0', 'GET / HTTP/1.1\r\n\r\n', 'GET //[ HTTP/1.1\r\nHost: localhost\r\n\r\n',
      'GET /ws HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n']) {
      await new Promise((resolve) => {
        const socket = net.connect(port, '127.0.0.1', () => socket.end(data));
        socket.on('error', () => {}).on('close', resolve).resume();
      });
    }
    assert.equal((await get(port, '/api/info')).status, 200);
  });

  test('serves the client and the engine and nothing else', async () => {
    const page = await get(port, '/client/');
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /^text\/html/);
    assert.equal(page.headers['cache-control'], 'no-cache');
    const engine = await get(port, '/engine/index.js');
    assert.match(engine.headers['content-type'], /^text\/javascript/);
    const root = await get(port, '/?join=ABCD&name=Bo');
    assert.equal(root.status, 302);
    assert.equal(root.headers.location, '/client/?join=ABCD&name=Bo');
    assert.equal((await get(port, '/client/', {}, 'POST')).status, 405);
    for (const path of [
      '/package.json', '/server/main.js', '/client/../server/main.js', '/client/..%2fserver/main.js',
      '/client/%2e%2e/server/main.js', '/client/..\\server\\main.js', '/client/..%5cserver%5cmain.js',
      '/engine/../../package.json', '//etc/passwd', '/client//index.html', '/client/%00.js', '/client/%zz',
      '/client/index.html%00.js', '/client/.hidden.js', '/client/C:/x.js', '/engine/', '/client/app/',
      '/client/app', '/api', '/api/', '/ws', `/client/${'a/'.repeat(3000)}x.js`,
    ]) {
      assert.equal((await get(port, path)).status, 404, path);
    }
    assert.equal(assetKey('/client/index.html'), 'client/index.html');
    assert.equal(assetKey('/server/main.js'), null);
  });

  test('refuses foreign Host and Origin headers', async () => {
    for (const host of ['evil.example', `evil.example:${port}`, '127.0.0.1.evil.example', '2130706433', 'localhost.', 'a@localhost']) {
      assert.equal((await get(port, '/api/games', { Host: host })).status, 421, host);
      await assert.rejects(client(port, { headers: { Host: host, Origin: `http://${host}` } }), /421/);
    }
    for (const origin of ['http://evil.example', 'null', `https://127.0.0.1:${port}`, `http://127.0.0.1:${port + 1}`, 'http://127.0.0.1']) {
      await assert.rejects(client(port, { headers: { Origin: origin } }), /403/, origin);
    }
    const good = await client(port, { headers: { Origin: `http://127.0.0.1:${port}` } });
    good.ws.close();
    await assert.rejects(client(port, { path: '/other' }), /404/);
    assert.equal(hostAllowed('GAMEPC:4747', 'GamePC'), true);
    assert.equal(hostAllowed('gamepc.local', 'GamePC'), true);
    assert.equal(hostAllowed('[::1]:4747'), true);
    assert.equal(hostAllowed('192.168.0.9'), true);
    assert.equal(hostAllowed(undefined), false);
    assert.equal(hostAllowed(''), false);
  });

  test('lists open games until they are taken', async () => {
    const host = await client(port);
    const seat = await host.ask({ t: 'host', name: '<b>Ada</b>', options: { mapId: 'random', seed: 7, size: 10 } });
    const here = async () => JSON.parse((await get(port, '/api/games')).body).here.find((g) => g.code === seat.code);
    assert.deepEqual(await here(), {
      code: seat.code, host: '<b>Ada</b>', mapId: 'random', mapName: 'Random 10 × 10', url: `http://127.0.0.1:${port}/`,
    });
    const guest = await client(port);
    await guest.ask({ t: 'join', code: seat.code, name: 'Bo' });
    assert.equal(await here(), undefined);
    host.ws.close();
    guest.ws.close();
  });
});

test('floods and room hoarding are stopped', async () => {
  const server = await start({ roomLimits: { roomsPerAddress: 2 } });
  const flood = await client(server.port);
  for (let i = 0; i < 200; i += 1) flood.ws.send('{"t":"ping"}');
  assert.equal(await flood.closed, 1008);
  const hosts = [];
  for (let i = 0; i < 3; i += 1) {
    const c = await client(server.port);
    hosts.push((await c.ask({ t: 'host', options: OPTIONS })).code);
  }
  assert.equal(hosts[2], 'full');
  await server.close();
});

test('dead and idle connections are cut', async () => {
  const server = await start({ socketLimits: { heartbeatMs: 40, idleMs: 100 } });
  const idle = await client(server.port);
  const page = await client(server.port, { path: '/ws?presence' });
  const dead = await client(server.port, { autoPong: false });
  await dead.ask({ t: 'host', options: OPTIONS });
  assert.equal(await dead.closed, 1006);
  assert.equal(await idle.closed, 1000);
  await sleep(30);
  assert.equal(server.localCount(), 1);
  assert.equal((await page.ask({ t: 'host', options: OPTIONS })).ok, false);
  await server.close();
  assert.equal(await page.closed, 4002);
});

test('clients that never hang up are cut off, and cannot keep the server open', async (t) => {
  const server = await start();
  const sockets = [];
  t.after(() => sockets.forEach((socket) => socket.destroy()));
  const connect = async (data) => {
    const socket = net.connect({ port: server.port, host: '127.0.0.1', allowHalfOpen: true });
    sockets.push(socket);
    socket.on('error', () => {}).resume();
    await new Promise((resolve) => socket.on('connect', resolve));
    if (data) {
      const ended = new Promise((resolve) => socket.on('end', resolve));
      socket.write(data);
      await ended;
    }
    return socket;
  };
  const stubborn = [
    await connect('GET /ws HTTP/1.1\r\nHost: localhost\r\nOrigin: http://evil.example\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n'),
    await connect('garbage\r\n\r\n'),
  ];
  // The server let go of its ends although these sockets kept theirs: more data is refused.
  for (const socket of stubborn) {
    // The first write finds out, the second one fails.
    socket.write('x');
    await sleep(50);
    socket.write('x');
    await sleep(50);
    assert.equal(socket.destroyed, true);
  }
  await connect(); // Never says anything.
  const closed = await Promise.race([server.close().then(() => true), sleep(3000, false)]);
  assert.equal(closed, true);
});

test('a player counts as away only if the page closes after saying so', async () => {
  const server = await start({ socketLimits: { awayWithinMs: 150 } });
  const closePage = async (wait) => {
    const page = await client(server.port, { path: '/ws?presence' });
    page.ws.send('{"t":"away"}');
    await sleep(wait);
    assert.equal(server.awayFor(), Infinity);
    page.ws.close();
    await page.closed;
    await sleep(30);
    return server.awayFor();
  };
  assert.ok((await closePage(20)) < 1000, 'went to the other PC');
  assert.equal(await closePage(250), Infinity, 'the other PC did not answer, and the page was closed later');
  await server.close();
});

test('listing random maps does not draw them', () => {
  const rooms = new Rooms({ limits: { roomsPerAddress: 60 } });
  for (let seed = 0; seed < 60; seed += 1) {
    rooms.host({ send() {}, drop() {} }, { options: { mapId: 'random', seed, size: 14 } });
  }
  const started = performance.now();
  assert.equal(rooms.open()[59].mapName, 'Random 14 × 14');
  assert.ok(performance.now() - started < 100); // Drawing them takes most of a second.
});

test('a browser that cannot be started is reported, not thrown', async () => {
  assert.equal(await openGame('http://localhost/\0', 'linux'), false);
});

test('abandoned rooms disappear', () => {
  let time = 1000;
  const rooms = new Rooms({ now: () => time, limits: { graceMs: 100, lobbyGraceMs: 10, idleMs: 1000 } });
  const conn = () => ({ sent: [], send(m) { this.sent.push(m); }, drop() {} });
  const a = conn();
  rooms.host(a, { options: OPTIONS });
  rooms.disconnected(a);
  assert.equal(rooms.open().length, 0);
  rooms.sweep();
  assert.equal(rooms.busy, true);
  time += 10;
  rooms.sweep();
  assert.equal(rooms.busy, false);
  rooms.host(a, { options: OPTIONS });
  time += 1001;
  rooms.sweep();
  assert.equal(a.sent.at(-1).t, 'closed');
  assert.equal(rooms.busy, false);
});

test('discovery finds games of other servers and forgets them', async (t) => {
  const port = await new Promise((resolve) => {
    const probe = dgram.createSocket('udp4').bind(0, () => {
      const free = probe.address().port;
      probe.close(() => resolve(free));
    });
  });
  const settings = { port, announceMs: 50, expiryMs: 400 };
  const [one, two] = await Promise.all([start({ discovery: settings }), start({ discovery: settings })]);
  // Also after a failure, or the open servers would keep the test run from ending.
  t.after(() => Promise.all([one.close(), two.close()]));
  const host = await client(one.port);
  const seat = await host.ask({ t: 'host', name: 'Ada', options: OPTIONS });
  const seen = async (server) => JSON.parse((await get(server.port, '/api/games')).body).network;
  const until = async (goal, ready) => {
    let list;
    for (let i = 0; i < 60; i += 1) {
      // Both share a port. Of a packet sent straight to it, Windows gives the first one a copy, Linux the last.
      list = [...await seen(one), ...await seen(two)];
      if (ready(list)) return list;
      await sleep(50);
    }
    throw new Error(`Discovery did not get there: ${goal}. It lists ${JSON.stringify(list)}`);
  };
  const [game] = await until('find the game', (list) => list.length);
  assert.equal(game.code, seat.code);
  assert.equal(game.mapName, 'Crossroads');
  assert.equal(new URL(game.url).port, String(one.port));
  assert.equal((await seen(two)).length, 1);
  assert.deepEqual(await seen(one), [], 'its own games are not "network" games');

  // Hostile datagrams.
  const socket = dgram.createSocket('udp4');
  t.after(() => socket.close());
  const send = (text) => new Promise((resolve) => socket.send(text, port, '127.0.0.1', resolve));
  const base = { app: 'territory-chain-wars/1', id: 'evil', port: 80 };
  await send('{');
  await send(Buffer.alloc(8000, 65));
  await send('null');
  await send(JSON.stringify({ ...base, games: 'x' }));
  await send(JSON.stringify({ ...base, port: '80/x', games: [{ code: 'AAAA' }] }));
  await send(JSON.stringify({ ...base, games: [null, 1, { code: '<b>' }, { code: 'QQQQ', host: '\u0000x\u202e', mapId: 'nope', url: 'http://evil/' }] }));
  const list = await until('hear a direct datagram', (l) => l.some((g) => g.code === 'QQQQ'));
  assert.deepEqual(list.find((g) => g.code === 'QQQQ'), {
    code: 'QQQQ', host: 'x', mapId: '', mapName: 'Unknown map', url: 'http://127.0.0.1:80/',
  });
  await until('forget the other server', (l) => l.every((g) => g.code === seat.code)); // expired
  await host.ask({ t: 'leave' });
  await until('notice that the game is gone', (l) => l.length === 0);
});

test('discovery says goodbye, and one PC cannot crowd out the others', async () => {
  const listener = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  await new Promise((resolve) => listener.bind(0, resolve));
  const { port } = listener.address();
  const heard = [];
  listener.on('message', (data) => heard.push(JSON.parse(data)));
  const settings = { httpPort: 1, port, addresses: () => [] };
  let games = [{ code: 'AAAA', mapId: 'ford' }];
  const host = new Discovery({ ...settings, games: () => games });
  for (let i = 0; i < 40 && !heard.length; i += 1) await sleep(25);
  assert.equal(heard.at(-1).games.length, 1);
  games = [];
  host.announce();
  host.close();
  await sleep(150);
  assert.deepEqual(heard.at(-1).games, []);
  await new Promise((resolve) => listener.close(resolve));

  const finder = new Discovery({ ...settings, games: () => [] });
  for (let i = 0; i < 40 && !finder.ready; i += 1) await sleep(25);
  const sender = async (address) => {
    const socket = dgram.createSocket('udp4');
    await new Promise((resolve) => socket.bind(0, address, resolve));
    return {
      socket,
      send: (id, code) => new Promise((resolve) => socket.send(
        JSON.stringify({ app: 'territory-chain-wars/1', id, port: 80, games: [{ code }] }), port, '127.0.0.1', resolve)),
    };
  };
  const [bad, good] = [await sender('127.0.0.1'), await sender('127.0.0.2')];
  for (let i = 0; i < 60; i += 1) await bad.send(`junk${i}`, 'JUNK');
  await good.send('good', 'GOOD');
  await sleep(100);
  assert.ok(finder.list().some((game) => game.code === 'GOOD'));
  bad.socket.close();
  good.socket.close();
  finder.close();
});

test('discovery survives a taken port', async () => {
  const blocker = dgram.createSocket('udp4');
  await new Promise((resolve) => blocker.bind(0, resolve));
  const { port } = blocker.address();
  const finder = new Discovery({ games: () => [{ code: 'AAAA' }], httpPort: 1, port, retryMs: 30 });
  await sleep(100);
  finder.announce();
  assert.deepEqual(finder.list(), []);
  await new Promise((resolve) => blocker.close(resolve));
  for (let i = 0; i < 40 && !finder.ready; i += 1) await sleep(25);
  assert.equal(finder.ready, true);
  finder.close();
});

test('LAN addresses put the real network first', () => {
  const entry = (address, mac = '1c:1b:0d:00:00:01', netmask = '255.255.255.0') => [
    { address, mac, netmask, family: 'IPv4', internal: false },
  ];
  const list = lanAddresses({
    'vEthernet (WSL)': entry('172.20.0.1', '00:15:5d:00:00:01', '255.255.240.0'),
    'Ethernet 2': entry('192.168.56.1', '0a:00:27:00:00:0b'),
    Tailscale: entry('100.101.1.2', undefined, '255.255.255.255'),
    Loopback: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', internal: true }],
    'Ethernet 3': entry('169.254.3.4', undefined, '255.255.0.0'),
    Ethernet: entry('10.0.0.5', undefined, '255.0.0.0'),
    'Wi-Fi': entry('192.168.1.7'),
  });
  assert.deepEqual(list.slice(0, 3).map((e) => e.address), ['192.168.1.7', '10.0.0.5', '169.254.3.4']);
  assert.deepEqual(list.map(isVirtual), [false, false, false, true, true, true]);
  assert.equal(list[0].broadcast, '192.168.1.255');
  assert.equal(list[1].broadcast, '10.255.255.255');
  assert.equal(list.find((e) => e.name === 'Tailscale').broadcast, null);
});

test('names are cleaned', () => {
  assert.equal(cleanName('  a\u0007\u202e  b\u200b '), 'a b');
  assert.equal(cleanName('x'.repeat(5000)).length, 20);
  assert.equal([...cleanName('🎲'.repeat(50))].length, 20);
  assert.equal(cleanName({}), '');
  assert.equal(cleanName('\u0000'), '');
});

test('two servers can run side by side on the default ports', async () => {
  const [one, two] = [await startServer({ discovery: false }), await startServer({ discovery: false })];
  assert.notEqual(one.port, two.port);
  await assert.rejects(start({ port: one.port }), { code: 'EADDRINUSE' });
  await Promise.all([one.close(), two.close()]);
});
