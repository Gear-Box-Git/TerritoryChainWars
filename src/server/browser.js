import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const APP_FLAGS = ['--start-maximized', '--no-first-run', '--no-default-browser-check'];

/** Opens the game in its own window where possible. Resolves to false if nothing could be started. */
export async function openGame(url, platform = process.platform) {
  if (platform === 'win32') {
    for (const browser of WINDOWS_BROWSERS) {
      const program = await findProgram(browser);
      if (program && (await launch(program, [`--app=${url}`, ...APP_FLAGS]))) return true;
    }
    return launch(systemFile('rundll32.exe'), ['url.dll,FileProtocolHandler', url]);
  }
  return launch(platform === 'darwin' ? 'open' : 'xdg-open', [url]);
}

const WINDOWS_BROWSERS = [
  { exe: 'msedge.exe', folder: 'Microsoft\\Edge\\Application' },
  { exe: 'chrome.exe', folder: 'Google\\Chrome\\Application' },
];

const systemFile = (name) =>
  path.win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name);

async function findProgram({ exe, folder }) {
  const { env } = process;
  for (const root of [env['ProgramFiles(x86)'], env.ProgramFiles, env.ProgramW6432, env.LOCALAPPDATA]) {
    const file = root && path.win32.join(root, folder, exe);
    if (file && existsSync(file)) return file;
  }
  for (const hive of ['HKCU', 'HKLM']) {
    const file = await appPath(`${hive}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exe}`);
    if (file && existsSync(file)) return file;
  }
  return null;
}

/** Reads the default value of a registry key. */
function appPath(key) {
  return new Promise((resolve) => {
    execFile(systemFile('reg.exe'), ['query', key, '/ve'], { windowsHide: true, timeout: 3000 }, (error, out) => {
      const value = error ? null : /REG_(?:EXPAND_)?SZ\s+(.+)/.exec(out)?.[1];
      resolve(value ? value.trim().replace(/^"|"$/g, '') : null);
    });
  });
}

function launch(program, args) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(program, args, { detached: true, stdio: 'ignore' });
    } catch {
      // Windows reports some broken or blocked programs this way instead of by an event.
      resolve(false);
      return;
    }
    child.once('error', () => resolve(false));
    child.once('spawn', () => {
      child.unref();
      resolve(true);
    });
  });
}
