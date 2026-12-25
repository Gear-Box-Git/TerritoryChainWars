// Draws src/client/assets/icon.svg into tools/build/icon.ico. The result is committed,
// so this is only needed after the icon changes. Needs Playwright with Chromium:
//   npm run build:icon
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ICON, SOURCE } from './paths.js';

const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const svg = await readFile(path.join(SOURCE, 'client/assets/icon.svg'), 'utf8');

/** An icon bitmap: rows from the bottom up in BGRA, then a one-bit mask left empty. */
function bitmap(size, rgba) {
  const maskRow = Math.ceil(size / 32) * 4;
  const out = Buffer.alloc(40 + size * size * 4 + maskRow * size);
  out.writeUInt32LE(40, 0);
  out.writeInt32LE(size, 4);
  out.writeInt32LE(size * 2, 8);
  out.writeUInt16LE(1, 12);
  out.writeUInt16LE(32, 14);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const from = ((size - 1 - y) * size + x) * 4;
      const [r, g, b, a] = rgba.slice(from, from + 4);
      out.set([b, g, r, a], 40 + (y * size + x) * 4);
    }
  }
  return out;
}

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<canvas></canvas>');
const images = [];
for (const size of SIZES) {
  const { png, rgba } = await page.evaluate(async ({ svg, size }) => {
    const image = new Image();
    // Without a size of its own the drawing would be scaled up from a small bitmap.
    image.src = `data:image/svg+xml,${encodeURIComponent(svg.replace('<svg', `<svg width="${size}" height="${size}"`))}`;
    await image.decode();
    const canvas = document.querySelector('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, size, size);
    return {
      png: canvas.toDataURL('image/png').split(',')[1],
      rgba: [...context.getImageData(0, 0, size, size).data],
    };
  }, { svg, size });
  images.push(size === 256 ? Buffer.from(png, 'base64') : bitmap(size, rgba));
}
await browser.close();

// ICO: a 6 byte header, 16 bytes about each image, then the images. Only the
// largest is a PNG, because some parts of Windows cannot read small ones.
const header = Buffer.alloc(6 + 16 * images.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
let offset = header.length;
images.forEach((image, i) => {
  const at = 6 + 16 * i;
  header.writeUInt8(SIZES[i] % 256, at);
  header.writeUInt8(SIZES[i] % 256, at + 1);
  header.writeUInt16LE(1, at + 4);
  header.writeUInt16LE(32, at + 6);
  header.writeUInt32LE(image.length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  offset += image.length;
});
await writeFile(ICON, Buffer.concat([header, ...images]));
console.log(`${path.relative(process.cwd(), ICON)}: ${SIZES.join(', ')} px`);
