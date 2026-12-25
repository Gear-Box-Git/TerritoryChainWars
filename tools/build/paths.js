import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const SOURCE = path.join(ROOT, 'src');
export const DIST = path.join(ROOT, 'dist');
export const CACHE = path.join(ROOT, '.cache');
export const ICON = path.join(ROOT, 'tools/build/icon.ico');
export const VERSION = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
