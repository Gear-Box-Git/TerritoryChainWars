/**
 * Balance simulator: bots play each other and the results are summarised.
 *
 *   node tools/sim.js --games 100 --map crossroads
 *   node tools/sim.js --games 40 --map all --jobs 2
 *   node tools/sim.js --map random --size 14 --bots planner,greedy
 *
 * Bots: greedy, planner, deep (a slower, wider planner) and rush, and the levels of the
 * computer opponent: easy, medium and hard. The first one named moves first.
 */
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { MAPS, RANDOM_MAP_ID } from '../src/engine/index.js';
import { playMatch } from './sim/match.js';

if (isMainThread) await main();
else for (const job of workerData) parentPort.postMessage(playMatch(job));

async function main() {
  const { values } = parseArgs({
    options: {
      games: { type: 'string', default: '50' },
      map: { type: 'string', default: 'all' },
      size: { type: 'string', default: '12' },
      seed: { type: 'string', default: '1' },
      bots: { type: 'string', default: 'planner,planner' },
      jobs: { type: 'string', default: '2' },
      'max-rounds': { type: 'string', default: '80' },
      json: { type: 'boolean', default: false },
    },
  });
  const games = Number(values.games);
  const known = [...MAPS.map((m) => m.id), RANDOM_MAP_ID];
  const maps = values.map === 'all' ? known : values.map.split(',');
  for (const id of maps) if (!known.includes(id)) throw new Error(`Unknown map "${id}". Known: ${known.join(', ')}`);

  const rows = [];
  for (const mapId of maps) {
    const jobs = Array.from({ length: games }, (_, i) => {
      const seed = Number(values.seed) * 100003 + i;
      const options = mapId === RANDOM_MAP_ID ? { mapId, seed, size: Number(values.size) } : { mapId };
      const [a, b] = values.bots.split(',');
      return { options, seed, bots: [a, b ?? a], maxRounds: Number(values['max-rounds']) };
    });
    const started = performance.now();
    const row = { map: mapId, ...summary(await run(jobs, Number(values.jobs))) };
    row.seconds = Math.round((performance.now() - started) / 1000);
    rows.push(row);
    if (!values.json) console.error(`${mapId}: ${games} games in ${row.seconds} s`);
  }
  if (values.json) console.log(JSON.stringify(rows, null, 2));
  else console.table(Object.fromEntries(rows.map(({ map, ...row }) => [map, row])));
}

function run(jobs, workers) {
  const results = [];
  const parts = Array.from({ length: workers }, (_, w) => jobs.filter((_, i) => i % workers === w));
  return Promise.all(
    parts.map(
      (workerJobs) =>
        new Promise((resolve, reject) => {
          const worker = new Worker(fileURLToPath(import.meta.url), { workerData: workerJobs });
          worker.on('message', (result) => results.push(result));
          worker.on('error', reject);
          worker.on('exit', resolve);
        }),
    ),
  ).then(() => results);
}

function summary(results) {
  const decided = results.filter((r) => r.winner === 1 || r.winner === 2);
  const share = (n, of) => (of ? Math.round((1000 * n) / of) / 10 : 0);
  const rounds = decided.map((r) => r.rounds).sort((a, b) => a - b);
  const at = (q) => rounds[Math.min(rounds.length - 1, Math.floor(q * rounds.length))] ?? 0;
  const p = decided.length ? decided.filter((r) => r.firstWon).length / decided.length : 0;
  const total = (key) => results.reduce((sum, r) => sum + r.mix[key], 0);
  const actions = total('expand') + total('charge') + total('fortify') + total('attack');
  const ap = results.reduce((sum, r) => sum + r.turns * 3, 0);
  const turns = results.reduce((sum, r) => sum + r.turns, 0);
  return {
    'first wins %': share(p, 1),
    '+/-': Math.round(1960 * Math.sqrt((p * (1 - p)) / Math.max(1, decided.length))) / 10,
    'stall %': share(results.length - decided.length, results.length),
    shortest: rounds[0] ?? 0,
    'rounds p10': at(0.1),
    median: at(0.5),
    p90: at(0.9),
    'comeback %': share(decided.filter((r) => r.comeback).length, decided.length),
    'expand %': share(total('expand'), actions),
    'charge %': share(total('charge'), actions),
    'fortify %': share(total('fortify'), actions),
    'attack %': share(total('attack'), actions),
    'unused AP %': share(total('wastedAp'), ap),
    'broke %': share(results.reduce((sum, r) => sum + r.starved, 0), turns),
    'saved res': Math.round((10 * results.reduce((s, r) => s + r.meanUnspent, 0)) / results.length) / 10,
    'top chain': Math.max(...results.map((r) => r.biggest)),
  };
}
