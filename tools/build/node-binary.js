import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CACHE } from './paths.js';

const FILES = { win: 'win-x64/node.exe' };

/**
 * Node for another system, in the version that runs this build: the embedded program
 * and the Node around it must match. The download is checked against the published
 * checksums and kept in .cache/.
 */
export async function nodeBinary(target) {
  const folder = path.join(CACHE, `node-${process.version}`, target);
  const file = path.join(folder, path.basename(FILES[target]));
  const sumFile = `${file}.sha256`;
  const cached = await Promise.all([readFile(file), readFile(sumFile, 'utf8')]).catch(() => null);
  if (cached && sha256(cached[0]) === cached[1].trim()) return cached[0];

  const base = `https://nodejs.org/dist/${process.version}/`;
  console.log(`Downloading ${base}${FILES[target]}`);
  const sums = (await download(`${base}SHASUMS256.txt`)).toString('utf8');
  const line = sums.split('\n').find((text) => text.endsWith(`  ${FILES[target]}`));
  const wanted = line?.split(' ')[0];
  if (!/^[0-9a-f]{64}$/.test(wanted ?? '')) throw new Error(`No checksum is published for ${FILES[target]}`);
  const data = await download(base + FILES[target]);
  if (sha256(data) !== wanted) throw new Error(`The checksum of ${FILES[target]} is wrong`);

  await mkdir(folder, { recursive: true });
  await writeFile(`${file}.part`, data);
  await rename(`${file}.part`, file);
  await writeFile(sumFile, wanted);
  return data;
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

async function download(url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt === 3) throw new Error(`Download failed: ${url}`, { cause: error });
    }
  }
}
