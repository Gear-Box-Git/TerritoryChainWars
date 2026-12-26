import { AudioEngine } from '../audio/audio.js';
import { resumeOnline } from '../net/internet.js';
import * as lan from '../net/lan.js';
import { LocalSession } from './local-session.js';
import { Settings } from './settings.js';
import { h } from './dom.js';
import { homeLink, joinLink, rememberHome } from './arrival.js';
import { openGuide } from './screens/guide.js';
import { openSettings } from './screens/settings-dialog.js';
import { menuScreen } from './screens/menu.js';
import { setupScreen } from './screens/setup.js';
import { hostScreen } from './screens/host.js';
import { joinScreen } from './screens/join.js';
import { onlineScreen } from './screens/online.js';
import { matchScreen } from './screens/match.js';
import { tutorialScreen } from './screens/tutorial.js';

const SCREENS = {
  menu: menuScreen,
  setup: setupScreen,
  host: hostScreen,
  join: joinScreen,
  online: onlineScreen,
  match: matchScreen,
  tutorial: tutorialScreen,
};

/**
 * What every screen receives. A screen is a function `(app, params)` that
 * returns `{ el, title, ready?(), destroy?() }`; `ready` runs once `el` is on
 * the page.
 */
const app = {
  settings: new Settings(),
  audio: new AudioEngine(),
  /** Facts about the server that served this page, or null when there is none. */
  server: null,
  /** Link back to the player's own copy, when this page belongs to another PC. */
  home: homeLink(),
  screen: null,

  show(name, params = {}) {
    this.screen?.destroy?.();
    document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
    window.__tcw = { session: null, view: null };
    const screen = SCREENS[name](this, params);
    this.screen = screen;
    screen.el.classList.add('screen', `screen-${name}`);
    document.getElementById('app').replaceChildren(screen.el);
    document.title = screen.title ? `${screen.title} | Territory Chain Wars` : 'Territory Chain Wars';
    window.scrollTo(0, 0);
    screen.ready?.();
  },

  /** Speaks a message to screen readers. */
  announce(text) {
    const live = document.getElementById('live');
    // The same words twice in a row would otherwise not be read again.
    live.textContent = live.textContent === text ? `${text}\u00a0` : text;
  },

  startLocal(setup) {
    this.show('match', { session: new LocalSession(setup) });
  },

  continueLocal() {
    const session = LocalSession.restore();
    if (session) this.show('match', { session, resumed: true });
    else this.show('menu');
  },

  /** Goes to the match of a lobby, or to its waiting room. */
  enterLobby(lobby, { fresh = false } = {}) {
    if (lobby.session) return this.show('match', { session: lobby.session });
    if (fresh) return this.show('host', { lobby });
    // After joining or a reload the match arrives a moment after the seat does.
    const settled = new AbortController();
    const { signal } = settled;
    const wait = setTimeout(() => {
      if (lobby.you !== 1) return;
      settled.abort();
      this.show('host', { lobby });
    }, 700);
    const done = () => {
      clearTimeout(wait);
      settled.abort();
    };
    lobby.addEventListener('ready', ({ detail }) => {
      done();
      this.show('match', { session: detail.session });
    }, { signal });
    lobby.addEventListener('closed', ({ detail }) => {
      done();
      this.show(lobby.online ? 'online' : 'join', { error: detail.message });
    }, { signal });
    return undefined;
  },

  /** The main menu, on the player's own copy of the game if they came from one. */
  goHome() {
    if (this.home) location.assign(this.home);
    else this.show('menu');
  },

  openGuide(options) {
    return openGuide(this, options);
  },

  openSettings(options) {
    return openSettings(this, options);
  },
};

function connectSound() {
  const { settings, audio } = app;
  const apply = () => {
    audio.setVolumes(settings.values);
    if (settings.values.music > 0) audio.startMusic();
    else audio.stopMusic();
  };
  let unlocked = false;
  const unlock = () => {
    audio.unlock();
    if (!unlocked) apply();
    unlocked = true;
  };
  addEventListener('pointerdown', unlock);
  addEventListener('keydown', unlock);
  settings.addEventListener('change', () => unlocked && apply());
  document.addEventListener('click', (event) => {
    if (event.target.closest('button:not([data-silent]), .segments input, .map-card input')) audio.play('click');
  });
}

/** The board draws text too, so its font should be there before the first screen. */
const fontReady = () =>
  Promise.race([
    document.fonts.load('700 16px "Barlow Condensed"').catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 1000)),
  ]);

async function boot() {
  connectSound();
  await fontReady();
  const invite = joinLink();
  const serverInfo = lan.serverInfo().catch(() => null);

  if (invite) {
    rememberHome(invite.home);
    app.home = homeLink();
    if (!invite.code) {
      app.server = await serverInfo;
      app.show('join', { name: invite.name });
      return;
    }
    try {
      app.enterLobby(await lan.joinGame(invite));
      app.audio.play('join');
    } catch (error) {
      app.server = await serverInfo;
      app.show('join', { error: error.message, name: invite.name });
    }
    app.server ??= await serverInfo;
    return;
  }

  const waiting = setTimeout(() => {
    document.getElementById('app').replaceChildren(h('p', { class: 'loading', text: 'Connecting to your match…' }));
  }, 500);
  const resumed = lan.resumeGame().then((lobby) => lobby ?? resumeOnline()).catch(() => null);
  const [server, lobby] = await Promise.all([serverInfo, resumed]);
  clearTimeout(waiting);
  app.server = server;
  if (lobby) app.enterLobby(lobby);
  else app.show('menu');
}

boot();
