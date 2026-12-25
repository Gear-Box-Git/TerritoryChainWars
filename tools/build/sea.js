// Builds the game as one executable file: node tools/build/sea.js win|linux
// See https://nodejs.org/docs/latest-v22.x/api/single-executable-applications.html
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import postject from 'postject';
import { assetKey } from '../../src/server/assets.js';
import { nodeBinary } from './node-binary.js';
import { CACHE, DIST, ICON, SOURCE, VERSION } from './paths.js';
import { brandExecutable } from './windows-resources.js';

const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

const TARGETS = {
  win: { output: 'TerritoryChainWars.exe', node: () => nodeBinary('win') },
  // For tests: the same program, made from the Node that runs this script.
  linux: { output: 'territory-chain-wars-linux', node: () => readFile(process.execPath) },
};

const name = process.argv[2];
const target = Object.hasOwn(TARGETS, name ?? '') && TARGETS[name];
if (!target) throw new Error('Usage: node tools/build/sea.js win|linux');

const work = path.join(CACHE, `build-${name}`);
await rm(work, { recursive: true, force: true });
await mkdir(work, { recursive: true });
await mkdir(DIST, { recursive: true });

const main = path.join(work, 'main.cjs');
await build({
  entryPoints: [path.join(SOURCE, 'server/main.js')],
  outfile: main,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  // Only used to find the source tree, which a bundled program never does.
  define: { 'import.meta.url': '"file:///"' },
  // Optional native helpers of ws. It works without them.
  external: ['bufferutil', 'utf-8-validate'],
  logLevel: 'warning',
});

const assets = {};
for (const area of ['client', 'engine']) {
  const files = await readdir(path.join(SOURCE, area), { recursive: true });
  for (const file of files.sort()) {
    const key = `${area}/${file.replaceAll(path.sep, '/')}`;
    if (assetKey(`/${key}`)) assets[key] = path.join(SOURCE, area, file);
  }
}

const config = path.join(work, 'sea-config.json');
const blob = path.join(work, 'program.blob');
await writeFile(config, JSON.stringify({
  main,
  output: blob,
  assets,
  disableExperimentalSEAWarning: true,
  // Both hold machine-dependent data, and this may be built on another system.
  useSnapshot: false,
  useCodeCache: false,
}));
execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: ['ignore', 'ignore', 'inherit'] });

let program = await target.node();
if (name === 'win') program = brandExecutable(program, await readFile(ICON), VERSION);
const output = path.join(DIST, target.output);
await rm(output, { force: true });
await writeFile(output, program);
await postject.inject(output, 'NODE_SEA_BLOB', await readFile(blob), { sentinelFuse: FUSE });
await chmod(output, 0o755);
console.log(`${path.relative(process.cwd(), output)}: ${Object.keys(assets).length} game files embedded`);
