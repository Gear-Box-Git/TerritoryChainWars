import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import sea from 'node:sea';
import { fileURLToPath } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
};

const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/**
 * Turns a URL path into an asset key such as `client/app/main.js`, or null when it
 * names nothing that may be served. The build uses it too, to choose what to embed.
 */
export function assetKey(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (!decoded.startsWith('/')) return null;
  const segments = decoded.slice(1).split('/');
  if (segments.length > 1 && segments.at(-1) === '') segments[segments.length - 1] = 'index.html';
  if (segments.length < 2 || (segments[0] !== 'client' && segments[0] !== 'engine')) return null;
  if (!segments.every((s) => SEGMENT.test(s))) return null;
  const key = segments.join('/');
  return typeOf(key) ? key : null;
}

export const typeOf = (key) => TYPES[path.posix.extname(key).toLowerCase()];

/** Reads assets from the source tree. */
export function diskAssets(root) {
  const base = realpath(root);
  return async (key) => {
    const area = path.join(await base, key.split('/')[0]) + path.sep;
    try {
      const file = await realpath(path.join(await base, key));
      if (!file.startsWith(area)) return null; // a link that leads elsewhere
      return await readFile(file);
    } catch {
      return null;
    }
  };
}

/** Reads assets embedded in the single-file program. */
function embeddedAssets() {
  return async (key) => {
    try {
      return Buffer.from(sea.getRawAsset(key));
    } catch {
      return null;
    }
  };
}

export function defaultAssets() {
  // import.meta.url does not exist in the bundled program, so ask for it only here.
  return sea.isSea() ? embeddedAssets() : diskAssets(fileURLToPath(new URL('../', import.meta.url)));
}
