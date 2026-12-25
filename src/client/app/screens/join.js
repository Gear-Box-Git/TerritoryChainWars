import { joinGame, listGames, remoteJoinUrl } from '../../net/lan.js';
import { cleanHome } from '../arrival.js';
import { field, h } from '../dom.js';
import { MAX_NAME, cleanName } from '../local-session.js';
import { screenHead } from './parts.js';
import { rememberName, rememberedName } from './setup.js';

const REFRESH_MS = 2500;
const ANSWER_MS = 5000;

/** Whether a game server answers there. The browser hides the answer itself, which is fine. */
async function answers(origin) {
  try {
    await fetch(`${origin}/api/info`, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(ANSWER_MS) });
    return true;
  } catch {
    return false;
  }
}

export function joinScreen(app, { error: firstError, name: firstName } = {}) {
  let stopped = false;
  let busy = false;
  let timer;
  let shown = '';

  const name = h('input', {
    type: 'text',
    maxlength: MAX_NAME,
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: 'Red',
    value: cleanName(firstName, '') || rememberedName(),
  });
  const address = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: '192.168.1.20:4747' });
  const code = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', maxlength: 8, class: 'code-input' });
  const problem = h('p', { class: 'notice', role: 'alert', hidden: true });
  const list = h('ul', { class: 'game-list' });
  const status = h('p', { class: 'hint', role: 'status', text: 'Looking for games…' });

  const say = (text) => {
    problem.textContent = text ?? '';
    problem.hidden = !text;
  };
  say(firstError);

  async function join(action) {
    if (busy) return;
    busy = true;
    el.setAttribute('aria-busy', 'true');
    say('');
    try {
      rememberName(cleanName(name.value, ''));
      await action(cleanName(name.value, 'Red'));
    } catch (error) {
      if (!stopped) say(error.message);
    } finally {
      busy = false;
      el.removeAttribute('aria-busy');
    }
  }

  const joinHere = (game) =>
    join(async (who) => {
      const lobby = await joinGame({ code: game.code, name: who });
      app.audio.play('join');
      app.enterLobby(lobby);
    });

  /** Moves this window to the other PC's page, once that PC answers. */
  const joinRemote = (target, gameCode) =>
    join(async (who) => {
      const url = new URL(remoteJoinUrl(target, { name: who, code: gameCode }));
      // Some browsers accept spaces and other signs here, and would open an error page.
      if (!/^[\w.-]+$|^\[[\da-f:]+\]$/i.test(url.hostname)) {
        throw new Error('That is not an address. It looks like 192.168.1.20:4747.');
      }
      const home = cleanHome(location.origin);
      if (home) url.searchParams.set('home', home);
      status.textContent = `Connecting to ${url.host}…`;
      if (!(await answers(url.origin))) {
        status.textContent = '';
        throw new Error(
          `No answer from ${url.host}. Check the address, and that the host allowed the game through Windows Firewall.`,
        );
      }
      if (stopped) return;
      clearTimeout(timer);
      stopped = true;
      location.assign(url);
    });

  async function refresh() {
    let games = null;
    try {
      games = await listGames();
    } catch {
      status.textContent = 'Cannot search the network right now. You can still enter an address.';
    }
    if (stopped) return;
    if (games) {
      const all = [...games.here.map((g) => [g, true]), ...games.network.map((g) => [g, false])];
      const key = JSON.stringify(all);
      // Redraw only on a change, so that keyboard focus is not lost every few seconds.
      if (key !== shown) {
        shown = key;
        list.replaceChildren(
          ...all.map(([game, here]) =>
            h(
              'li',
              {},
              h(
                'button',
                { type: 'button', class: 'menu-item', onclick: () => (here ? joinHere(game) : joinRemote(game, game.code)) },
                h('strong', { text: `Join ${game.host}` }),
                h('span', { text: game.mapName }),
                h('span', { class: 'game-code', text: game.code }),
              ),
            ),
          ),
        );
      }
      status.textContent = all.length ? '' : 'No open games found yet. The list updates by itself.';
    }
    timer = setTimeout(refresh, REFRESH_MS);
  }

  const el = h(
    'main',
    { class: 'page' },
    screenHead(app, 'Join a LAN game', { back: () => app.goHome() }),
    h(
      'div',
      { class: 'join' },
      problem,
      h('div', { class: 'join-name', data: { player: 2 } }, field('Your name', name)),
      h('section', { class: 'join-list' }, h('h2', { text: 'Games on your network' }), list, status),
      h(
        'form',
        {
          class: 'join-manual',
          onsubmit(event) {
            event.preventDefault();
            const gameCode = code.value.trim().toUpperCase();
            if (!address.value.trim()) return say('Enter the address first. The host sees it on their screen.');
            return joinRemote(address.value.trim(), gameCode);
          },
        },
        h('h2', { text: 'Not in the list?' }),
        h('p', { class: 'hint', text: 'Type what the host sees on their screen.' }),
        h('div', { class: 'manual-fields' }, field('Address', address), field('Game code (optional)', code)),
        h('button', { type: 'submit', class: 'button', text: 'Join by address' }),
      ),
      app.home && h('p', { class: 'hint' }, h('a', { href: app.home, text: 'Back to my own copy' })),
    ),
  );

  return {
    el,
    title: 'Join a LAN game',
    ready: refresh,
    destroy() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
