// Builds one HTML file with everything inside, for play on one PC, alone or with two.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { DIST, ROOT, SOURCE } from './paths.js';

const client = path.join(SOURCE, 'client');
const dataUrl = (type, data) => `data:${type};base64,${data.toString('base64')}`;

async function bundle(entry, options) {
  const result = await build({
    entryPoints: [path.join(client, entry)],
    bundle: true,
    minify: true,
    write: false,
    target: ['chrome111', 'firefox113', 'safari16.4'],
    loader: { '.woff2': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl' },
    logLevel: 'warning',
    ...options,
  });
  return result.outputFiles[0].text.trim();
}

let html = await readFile(path.join(client, 'index.html'), 'utf8');

/** Replaces every tag that matches, and insists that there is one. */
async function inline(pattern, replacement) {
  const matches = [...html.matchAll(pattern)];
  if (!matches.length) throw new Error(`index.html has nothing like ${pattern}`);
  for (const match of matches) {
    const text = await replacement(match[1]);
    html = html.replace(match[0], () => text);
  }
}

await inline(/<link rel="icon"[^>]*href="([^"]+)"[^>]*>/g, async (href) =>
  `<link rel="icon" href="${dataUrl('image/svg+xml', await readFile(path.join(client, href)))}">`);
await inline(/<link rel="stylesheet" href="([^"]+)">/g, async (href) => `<style>${await bundle(href)}</style>`);
await inline(/<script type="module" src="([^"]+)"><\/script>/g, async (src) =>
  `<script type="module">${await bundle(src, { format: 'esm' })}</script>`);

const left = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').match(/\b(?:src|href)="(?!data:)[^"]*"/);
if (left) throw new Error(`index.html still refers to another file: ${left[0]}`);

await mkdir(DIST, { recursive: true });
const output = path.join(DIST, 'territory-chain-wars.html');
await writeFile(output, html);
console.log(`${path.relative(ROOT, output)}: ${Math.round(html.length / 1024)} KB`);
