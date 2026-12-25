import { parseArgs } from 'node:util';
import { APP_ID, DEFAULT_PORT, startServer } from './app.js';
import { openGame } from './browser.js';
import { isVirtual, lanAddresses } from './network.js';

const QUIT_AFTER_MS = 60_000;
/** How long to wait for a player who went to a match on another PC. */
const AWAY_MS = 4 * 60 * 60_000;

// Clicking into a Windows console selects text and freezes the program at its next
// line of output. So everything is printed at the start, and nothing during play.
const say = (text = '') => process.stdout.write(`${text}\n`);

async function main() {
  const { open, port } = readFlags();

  if (port === undefined && (await alreadyRunning())) {
    const url = `http://localhost:${DEFAULT_PORT}/`;
    say(`Territory Chain Wars is already running: ${url}`);
    if (open) await openGame(url);
    return;
  }

  const server = await startServer({ port });
  const url = `http://localhost:${server.port}/`;
  say(welcome(url, server.port, open));
  stopCleanly(server);
  if (!open) return;
  if (!(await openGame(url))) say(`  No browser could be opened. Please open ${url} yourself.\n`);
  quitWhenUnused(server);
}

function readFlags() {
  try {
    const { values } = parseArgs({
      options: { 'no-open': { type: 'boolean', default: false }, port: { type: 'string' } },
    });
    const port = values.port === undefined ? undefined : Number(values.port);
    if (port !== undefined && !(Number.isInteger(port) && port >= 0 && port <= 65535)) {
      throw new Error('--port needs a number from 0 to 65535.');
    }
    return { open: !values['no-open'], port };
  } catch (error) {
    throw new Error(`${error.message}\nUsage: TerritoryChainWars [--no-open] [--port N]`);
  }
}

async function alreadyRunning() {
  try {
    const response = await fetch(`http://127.0.0.1:${DEFAULT_PORT}/api/info`, {
      signal: AbortSignal.timeout(1500),
      redirect: 'error',
    });
    return (await response.json()).app === APP_ID;
  } catch {
    return false;
  }
}

function welcome(url, port, opening) {
  const all = lanAddresses();
  const real = all.filter((entry) => !isVirtual(entry));
  const lines = ['', '  TERRITORY CHAIN WARS', ''];
  lines.push(opening ? '  The game opens in its own window. If it does not, open:' : '  Open the game:', `    ${url}`, '');
  if (all.length) {
    lines.push('  Playing on two PCs? On the other one, open this in a browser:');
    for (const { address } of real.length ? real : all) lines.push(`    http://${address}:${port}`);
    lines.push('  If Windows asks about network access, choose "Allow".');
  } else {
    lines.push('  No network found. You can play together on this PC.');
  }
  lines.push('', '  Keep this window open. Closing it stops the game.', '');
  return lines.join('\n');
}

function stopCleanly(server) {
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(0), 1500).unref();
    server.close().then(() => process.exit(0));
  };
  // Windows sends SIGHUP when the console window is closed.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
    try {
      process.on(signal, stop);
    } catch {
      // Not every signal exists on every system.
    }
  }
}

/** Ends the program a while after the last page on this PC was closed. */
function quitWhenUnused(server) {
  let seen = false;
  let unusedSince = 0;
  setInterval(() => {
    if (server.localCount() > 0) {
      seen = true;
      unusedSince = 0;
    } else if (!seen || server.rooms.busy || server.awayFor() < AWAY_MS) {
      unusedSince = 0; // Nobody has come yet, somebody still plays, or somebody will be back.
    } else if (!unusedSince) {
      unusedSince = performance.now();
    } else if (performance.now() - unusedSince >= QUIT_AFTER_MS) {
      server.close().then(() => process.exit(0));
    }
  }, 1000);
}

function fail(error) {
  const text = error.code === 'EADDRINUSE' ? 'That port is already in use.' : error.message;
  process.stderr.write(`\n  Territory Chain Wars could not start.\n  ${text}\n`);
  process.exitCode = 1;
  // Started by a double click, the window would vanish before anyone could read this.
  if (process.platform === 'win32' && process.stdin.isTTY && process.stdout.isTTY) {
    process.stderr.write('\n  Press Enter to close.\n');
    process.stdin.once('data', () => process.exit(1));
  }
}

process.title = 'Territory Chain Wars';
main().catch(fail);
