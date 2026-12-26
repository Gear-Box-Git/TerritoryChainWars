import { MAPS, applyAction, createGame } from '../../../engine/index.js';
import { canPlayOnline } from '../../net/internet.js';
import { BoardView } from '../../render/board-view.js';
import { demoMove } from '../bot.js';
import { h } from '../dom.js';
import { readSavedMatch } from '../local-session.js';
import { mapTitle, plural } from '../wording.js';

export function menuScreen(app) {
  const saved = readSavedMatch();
  const server = Boolean(app.server);
  const online = canPlayOnline();

  const item = (title, detail, onclick, primary) =>
    h(
      'li',
      {},
      h(
        'button',
        { type: 'button', class: `menu-item ${primary ? 'primary' : ''}`, onclick },
        h('strong', { text: title }),
        h('span', { text: detail }),
      ),
    );

  const items = [
    saved &&
      item(
        'Continue match',
        `${saved.names[1]} against ${saved.names[2]}, ${mapTitle(saved.state.options)}, round ${saved.state.round}`,
        () => app.continueLocal(),
        true,
      ),
    item('Play the computer', 'On your own, at one of three levels', () => app.show('setup', { mode: 'computer' }), !saved),
    item('Two players on this PC', 'Take turns at one screen', () => app.show('setup', { mode: 'local' })),
    online && item('Play over the internet', 'With a friend anywhere, by game code', () => app.show('online')),
    server && item('Host a LAN game', 'Set up a match and wait for the other player', () => app.show('setup', { mode: 'lan' })),
    server && item('Join a LAN game', 'Find a match on your network', () => app.show('join')),
  ];

  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const el = h(
    'main',
    { class: 'menu' },
    h(
      'div',
      { class: 'menu-panel' },
      h('h1', { class: 'wordmark' }, h('span', { text: 'Territory' }), h('span', { text: 'Chain Wars' })),
      h('p', { class: 'lede', text: 'A game for one or two. Take ground, feed it energy, and set off chain reactions all the way to the enemy base.' }),
      h('ul', { class: 'menu-list' }, items),
      h(
        'div',
        { class: 'menu-links' },
        h('button', { type: 'button', class: 'button quiet', onclick: () => app.openGuide(), text: 'How to play' }),
        h('button', { type: 'button', class: 'button quiet', onclick: () => app.show('tutorial'), text: 'Tutorial' }),
        h('button', { type: 'button', class: 'button quiet', onclick: () => app.openSettings(), text: 'Settings' }),
      ),
      !server && h('p', { class: 'hint', text: online ? 'To play over a local network, use the Windows program.' : 'This page plays on one screen. Use the Windows program to play against someone on another PC.' }),
      app.home && h('p', { class: 'hint' }, 'You are on another PC’s copy of the game. ', h('a', { href: app.home, text: 'Back to my own copy' })),
    ),
    h('div', { class: 'menu-board' }, h('div', { class: 'board-square' }, canvas)),
  );

  let demo;
  return {
    el,
    ready() {
      demo = runDemo(app, canvas);
    },
    destroy() {
      demo?.stop();
    },
  };
}

/** Plays a quiet match against itself behind the menu. Stands still with reduced motion. */
function runDemo(app, canvas) {
  const fresh = () => createGame({ mapId: MAPS[Math.floor(Math.random() * MAPS.length)].id });
  let state = fresh();
  const step = () => {
    if (state.result || state.round > 40) state = fresh();
    const { state: next, events } = applyAction(state, demoMove(state));
    state = next;
    return events;
  };
  for (let i = 0; i < 30; i += 1) step();

  const view = new BoardView(canvas, { settings: app.settings.values, onCue() {} });
  view.setState(state);
  const resize = new ResizeObserver(() => view.resize());
  resize.observe(canvas.parentElement);
  let timer;
  let stopped = false;
  const tick = async () => {
    if (!document.hidden && !app.settings.values.reducedMotion && !document.querySelector('dialog[open]')) {
      const events = step();
      await view.play(events, state);
    }
    if (stopped) return;
    timer = setTimeout(tick, 900);
  };
  timer = setTimeout(tick, 1200);
  const onSettings = () => view.setSettings(app.settings.values);
  app.settings.addEventListener('change', onSettings);

  return {
    stop() {
      clearTimeout(timer);
      stopped = true;
      app.settings.removeEventListener('change', onSettings);
      resize.disconnect();
      view.destroy();
    },
  };
}
