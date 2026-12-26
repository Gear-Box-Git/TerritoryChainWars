import { spacedCode } from '../../net/internet.js';
import { button, h } from '../dom.js';
import { mapTitle } from '../wording.js';
import { screenHead } from './parts.js';

const shortAddress = (url) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** Waiting room of a LAN or internet game that has no second player yet. */
export function hostScreen(app, { lobby }) {
  const { online } = lobby;
  const [url, ...others] = online ? [] : lobby.urls ?? [];
  const code = online ? spacedCode(lobby.code) : lobby.code;
  let done = false;
  const abort = new AbortController();
  const leave = () => {
    done = true;
    lobby.cancel();
    app.goHome();
  };

  const copied = h('span', { class: 'hint', role: 'status' });
  const copy =
    (url || online) &&
    navigator.clipboard &&
    button(online ? 'Copy code' : 'Copy address', {
      iconName: 'copy',
      async onclick() {
        try {
          await navigator.clipboard.writeText(url ?? code);
          copied.textContent = 'Copied.';
        } catch {
          copied.textContent = 'Could not copy. Select it instead.';
        }
      },
    });

  const service = h('p', {
    class: 'notice',
    role: 'status',
    hidden: true,
    text: 'The service that connects players cannot be reached right now, so your friend cannot join yet. Trying again…',
  });

  const steps = online
    ? [
        ['Send your friend the code', 'By chat, by phone, any way you like. It works for this game only.'],
        ['On their PC', 'They open Territory Chain Wars, choose Play over the internet and enter the code.'],
      ]
    : url
    ? [
        ['On the other PC', 'Open Territory Chain Wars and choose Join a LAN game. This game shows up in the list.'],
        ['No program there?', 'Open this address in its web browser and choose Join a LAN game.'],
      ]
    : [['On the other PC', 'Open Territory Chain Wars and choose Join a LAN game. This game shows up in the list.']];

  const el = h(
    'main',
    { class: 'page' },
    screenHead(app, 'Waiting for the other player', { back: leave }),
    h(
      'div',
      { class: 'lobby' },
      h(
        'section',
        { class: 'lobby-code' },
        h('h2', { text: 'Game code' }),
        h('p', { class: `code ${online ? 'long' : ''}`, text: code }),
        url && h('h2', { text: 'Address' }),
        url && h('p', { class: 'address', text: shortAddress(url) }),
        others.length > 0 && h('p', { class: 'hint', text: `If that does not work, try ${others.map(shortAddress).join(' or ')}.` }),
        copy && h('div', { class: 'copy-row' }, copy, copied),
      ),
      h(
        'section',
        { class: 'lobby-steps' },
        h('ol', {}, steps.map(([title, text]) => h('li', {}, h('h3', { text: title }), h('p', { text })))),
        h('p', { class: 'waiting', role: 'status' }, h('span', { class: 'waiting-beads', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), 'The match starts as soon as they join.'),
        lobby.options && h('p', { class: 'hint', text: `${mapTitle(lobby.options)}${lobby.options.roundLimit ? `, ${lobby.options.roundLimit} rounds` : ''}` }),
        service,
        !online && app.server?.lan === false && h('p', { class: 'notice', text: 'This PC does not seem to be on a network. Connect both PCs to the same Wi-Fi or router first.' }),
        h('p', { class: 'hint', text: online ? 'Keep this window open. The game runs on your PC, and your friend connects to it directly.' : 'If Windows asks about network access, allow it for private networks.' }),
        button('Cancel game', { onclick: leave }),
      ),
    ),
  );

  lobby.addEventListener(
    'ready',
    ({ detail }) => {
      if (done) return;
      app.audio.play('join');
      app.show('match', { session: detail.session });
    },
    { signal: abort.signal },
  );
  lobby.addEventListener(
    'closed',
    ({ detail }) => {
      if (!done) app.show(online ? 'online' : 'join', { error: detail?.message ?? 'The game was closed.' });
    },
    { signal: abort.signal },
  );
  lobby.addEventListener('service', ({ detail }) => (service.hidden = detail.connected), { signal: abort.signal });
  return { el, title: 'Waiting', destroy: () => abort.abort() };
}
