// Starts a finished program and plays a match against it over the network:
//   node tools/build/smoke.js dist/TerritoryChainWars.exe
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { legalTargets } from '../../src/engine/index.js';
import { assetKey } from '../../src/server/assets.js';
import { SOURCE } from './paths.js';

const program = path.resolve(process.argv[2] ?? '');
const port = 45000 + Math.floor(Math.random() * 5000);
const base = `http://127.0.0.1:${port}`;
// Away from the source tree, so that nothing can be read from there by accident.
const child = spawn(program, ['--no-open', '--port', String(port)], {
  cwd: path.parse(program).root,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let output = '';
child.stdout.on('data', (data) => { output += data; });
child.stderr.on('data', (data) => { output += data; });
child.on('error', (error) => { output += error; });
let exited = false;
child.on('exit', () => { exited = true; });

try {
  const info = await waitForInfo();
  assert.equal(info.app, 'territory-chain-wars');
  assert.equal(info.port, port);
  await checkFiles();
  await playMatch();
  assert.match(output, /Keep this window open/);
  assert.equal(exited, false);
  console.log('The program serves every file and plays a full match.');
} catch (error) {
  console.error(`The program printed:\n${output}`);
  throw error;
} finally {
  child.kill();
}

async function waitForInfo() {
  for (let i = 0; i < 120 && !exited; i += 1) {
    try {
      return await (await fetch(`${base}/api/info`)).json();
    } catch {
      await sleep(250);
    }
  }
  throw new Error('The program did not start');
}

/** Every file of the client and engine must come back unchanged. */
async function checkFiles() {
  const page = await fetch(`${base}/`);
  assert.equal(page.url, `${base}/client/`);
  assert.match(await page.text(), /<title>Territory Chain Wars<\/title>/);
  let count = 0;
  for (const area of ['client', 'engine']) {
    for (const entry of await readdir(path.join(SOURCE, area), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const file = path.join(entry.parentPath, entry.name);
      const url = `/${path.relative(SOURCE, file).replaceAll(path.sep, '/')}`;
      const response = await fetch(base + url);
      assert.equal(response.status, assetKey(url) ? 200 : 404, url);
      if (response.ok) assert.ok(Buffer.from(await response.arrayBuffer()).equals(await readFile(file)), url);
      count += 1;
    }
  }
  assert.ok(count > 10);
  assert.equal((await fetch(`${base}/server/main.js`)).status, 404);
}

async function playMatch() {
  const [blue, red] = [await connect(), await connect()];
  const seat = await blue.ask({ t: 'host', name: 'Blue bot', options: { mapId: 'crossroads', roundLimit: 8 } });
  assert.ok(seat.ok);
  assert.ok((await red.ask({ t: 'join', code: seat.code, name: 'Red bot' })).ok);
  let { state } = await blue.next('start');
  let moves = 0;
  while (!state.result) {
    const me = state.current === 1 ? blue : red;
    const type = ['attack', 'expand', 'charge'].find((t) => legalTargets(state, t).length) ?? 'end';
    const answer = await me.ask({ t: 'act', action: { type, index: legalTargets(state, type)[0] } });
    assert.ok(answer.ok, answer.message);
    ({ state } = await blue.next('update'));
    assert.deepEqual((await red.next('update')).state, state);
    moves += 1;
  }
  assert.ok(moves > 16);
  blue.close();
  red.close();
}

async function connect() {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: base });
  const inbox = [];
  let wake = () => {};
  let id = 0;
  ws.on('message', (data) => {
    inbox.push(JSON.parse(data));
    wake();
  });
  await new Promise((resolve, reject) => ws.on('open', resolve).on('error', reject));
  const next = async (t, wanted) => {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const i = inbox.findIndex((m) => m.t === t && (wanted === undefined || m.id === wanted));
      if (i >= 0) return inbox.splice(i, 1)[0];
      if (Date.now() > deadline) throw new Error(`No "${t}" message arrived`);
      await Promise.race([new Promise((resolve) => { wake = resolve; }), sleep(1000)]);
    }
  };
  return {
    next,
    ask(message) {
      id += 1;
      // The server allows about 15 requests a second, after a burst of 40.
      const mine = id;
      return sleep(mine > 30 ? 70 : 0).then(() => {
        ws.send(JSON.stringify({ ...message, id: mine }));
        return next('answer', mine);
      });
    },
    close: () => ws.close(),
  };
}
