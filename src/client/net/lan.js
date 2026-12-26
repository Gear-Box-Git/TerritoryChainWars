import { onServer, socketUrl } from './link.js';
import { problem, takeSeat } from './lobby.js';
import { readSeat, writeSeat } from './seat.js';

const APP_ID = 'territory-chain-wars';
const DEFAULT_PORT = 4747;

/** Takes a seat on the server that served this page. */
function takeLanSeat(request) {
  if (!onServer()) {
    return Promise.reject(problem('no-server', 'LAN games need the game program on one of the PCs.'));
  }
  return takeSeat(request, { open: () => new WebSocket(socketUrl()) });
}

/** Opens a game on this server. Whoever hosts plays Blue. */
export function hostGame({ name, options }) {
  return takeLanSeat({ t: 'host', name, options });
}

/** Joins a game on this server. Rejects with a message that can be shown. */
export function joinGame({ code, name }) {
  return takeLanSeat({ t: 'join', code: String(code ?? '').slice(0, 20), name });
}

/** Returns to the game this window was in, or resolves to null. */
export async function resumeGame() {
  const seat = readSeat();
  if (!seat || seat.online || !onServer()) return null;
  try {
    return await takeLanSeat({ t: 'resume', code: seat.code, token: seat.token });
  } catch (error) {
    if (error.code !== 'offline') writeSeat(null);
    return null;
  }
}

/** Open games on this server, and on other PCs in the network. */
export async function listGames() {
  const { here, network } = await getJson('/api/games');
  return { here, network };
}

/** Rejects quickly when this page does not come from a game server. */
export async function serverInfo() {
  const info = await getJson('/api/info');
  if (info?.app !== APP_ID) throw problem('no-server', 'This page was not opened from the game program.');
  if (info.local) showPresence();
  return { urls: info.urls, lan: info.lan, name: info.name };
}

async function getJson(path) {
  if (!onServer()) throw problem('no-server', 'This page was not opened from the game program.');
  const response = await fetch(new URL(path, location.href), { cache: 'no-store', signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw problem('no-server', 'The game program does not answer.');
  return response.json();
}

let presence = null;

/**
 * Keeps a silent connection open while this page is. The game program on this PC
 * ends itself once no page of the game is left.
 */
function showPresence(wait = 1000) {
  if (presence) return;
  presence = new WebSocket(socketUrl('/ws?presence'));
  presence.onopen = () => { wait = 1000; };
  presence.onclose = () => {
    setTimeout(() => {
      presence = null;
      showPresence(Math.min(wait * 2, 30_000));
    }, wait);
  };
}

/**
 * The address that opens the same game on the PC that hosts it. The program on this
 * PC is told to stay, because the player comes back to it after the match.
 * @param {string|{url: string, code?: string}} target  An address as a player types it
 *   (`192.168.1.20`, `192.168.1.20:4747`, `http://…`), or a game from `listGames`.
 */
export function remoteJoinUrl(target, { name, code } = {}) {
  const typed = (typeof target === 'string' ? target : target?.url ?? '').trim();
  let url;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(typed) ? typed : `http://${typed}`);
  } catch {
    url = null;
  }
  if (!url || url.protocol !== 'http:' || !url.hostname) {
    throw problem('address', 'That is not an address. It looks like 192.168.1.20:4747.');
  }
  if (presence?.readyState === 1) presence.send('{"t":"away"}');
  // Without a port the player means the game, not a web server on port 80.
  const port = url.port || (/:80(\/|$)/.test(typed) ? 80 : DEFAULT_PORT);
  const query = new URLSearchParams();
  const wanted = code ?? target?.code;
  if (wanted) query.set('join', wanted);
  if (name) query.set('name', name);
  const suffix = query.size ? `?${query}` : '';
  return `http://${url.hostname}:${port}/client/${suffix}`;
}
