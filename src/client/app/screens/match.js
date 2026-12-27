import { ACTION, TurnClock, applyAction, hasMoves, legalTargets, whyIllegal } from '../../../engine/index.js';
import { BoardView } from '../../render/board-view.js';
import { BoardInput } from '../board-input.js';
import { button, h } from '../dom.js';
import { inspectorPanel } from '../hud/inspector.js';
import { logPanel } from '../hud/log.js';
import { TOOLS, ordersPanel } from '../hud/orders.js';
import { openPause } from '../hud/pause.js';
import { playerPanel, territoryBar } from '../hud/player-panel.js';
import { resultPanel } from '../hud/result.js';
import {
  coord, logText, mapTitle, plural, possessive, refusalText, smartType,
} from '../wording.js';

const SMART = 'smart';
const CONFIRM_MS = 3500;
/** Pause before each action of the computer, so that its turn can be followed. */
const COMPUTER_PAUSE = 450;
const COMPUTER_PAUSE_STILL = 1000;
/** How long a player with nothing left to do still has before the turn ends by itself. */
const SPENT_MS = 5000;
const TICK_MS = 100;
/** The last seconds of a turn limit stand out, and the very last ones are heard. */
const URGENT_SECONDS = 10;
const HEARD_SECONDS = 5;
const isTouch = () => matchMedia('(pointer: coarse)').matches;

/** The match itself, for a local, LAN or internet session alike. */
export function matchScreen(app, { session, resumed = false }) {
  const { settings, audio } = app;
  const remote = session.kind !== 'local';
  const abort = new AbortController();
  const { signal } = abort;

  let tool = SMART;
  let via = isTouch() ? 'touch' : 'mouse';
  let confirming = 0;
  let computerTimer = 0;
  let ticker = 0;
  let sending = false;
  let closed = false;
  let result = null;
  /** The state before the action now being animated: what the player still sees. */
  let seen = session.state;
  /** True while the animation shows more than a simple move, so a click only skips it. */
  let mustWatch = false;
  let rematchAsked = false;
  /** The countdown of a player with nothing left to do: `{ state, clock }`, or null. */
  let spent = null;
  /** The last state that was checked for moves, because the check is too slow for every tick. */
  let checked = { state: null, stuck: false };
  let secondsShown = null;

  // Layout

  const canvas = h('canvas', { tabindex: '0', role: 'application', 'aria-label': 'Board. Arrow keys move, Enter acts, E ends the turn.' });
  const cellNote = h('div', { class: 'cell-note', hidden: true });
  const banner = h('div', { class: 'board-banner', hidden: true });
  const linkBar = h('div', { class: 'link-bar', role: 'status', hidden: true });
  const square = h('div', { class: 'board-square' }, canvas, cellNote, banner);
  const frame = h('div', { class: 'board-frame' }, square);
  const round = h('strong');
  const mapName = h('span', { class: 'hint' });
  const panels = [null, playerPanel(1), playerPanel(2)];
  const territory = territoryBar();
  const log = logPanel({ onPoint: pointAt });
  const orders = ordersPanel({ onTool: chooseTool, onEnd: endTurn, onUndo: undo, canUndo: !remote });
  const inspector = inspectorPanel();
  const orderSlot = h('div', { class: 'order-slot' }, orders.el);

  const menuButton = button('Menu', { iconName: 'menu', class: 'menu-button', onclick: pause });
  const el = h(
    'main',
    { class: 'match' },
    h(
      'div',
      { class: 'rail rail-left' },
      h('header', { class: 'match-head' }, menuButton, h('div', { class: 'match-round' }, round, mapName)),
      panels[1].el,
      territory.el,
      panels[2].el,
      log.el,
    ),
    h('div', { class: 'board-area' }, frame, linkBar),
    h('div', { class: 'rail rail-right' }, orderSlot, inspector.el),
  );

  const view = new BoardView(canvas, {
    settings: settings.values,
    onCue: (name, detail) => audio.play(name, detail),
  });
  const input = new BoardInput(canvas, view, {
    size: () => session.state,
    home: () => session.state.bases[session.you || session.state.current],
    onFocus(index, how) {
      via = how;
      if (how === 'mouse' && index !== -1 && session.canAct()) audio.play('hover');
      cellNote.hidden = true;
      const words = refreshFocus();
      if (how === 'keyboard') app.announce(words);
    },
    onActivate: activate,
  });
  window.__tcw = { session, view };

  // What a press means

  /** The action a plain press on this cell stands for, legal or not. */
  function typeAt(index) {
    if (index === -1) return null;
    return tool === SMART ? smartType(session.state, index, session.state.current) : tool;
  }

  function activate(index, { secondary, via: how }) {
    via = how;
    if (session.state.result || closed) return;
    const type = secondary ? ACTION.FORTIFY : typeAt(index);
    if (view.busy && !passAnimation(index)) return;
    if (!session.canAct()) {
      refuse(index, session.you ? `Wait for ${session.names[session.state.current]} to finish.` : '');
      return;
    }
    if (!type) {
      refuse(index, 'Nothing can enter a blocked cell.');
      return;
    }
    const action = { type, index };
    if (whyIllegal(session.state, action)) refuse(index, refusalText(session.state, action, session.state.current));
    else play(action);
  }

  /**
   * A press during an animation finishes it. It also counts as a move, but only when
   * the player saw the cell as it now is; after an explosion they must look first.
   */
  function passAnimation(index) {
    const [was, is] = [seen.cells[index], session.state.cells[index]];
    const safe = !mustWatch && (index === -1 || was.owner === is.owner);
    view.skip();
    return safe;
  }

  async function play(action) {
    if (sending) return;
    sending = true;
    stopConfirming();
    const answer = await session.send(action);
    sending = false;
    if (!answer.ok) refuse(action.index ?? -1, answer.message);
  }

  function refuse(index, message) {
    audio.play('error');
    if (!message) return;
    app.announce(message);
    if (index === -1) return;
    const cell = view.cellRect(index);
    cellNote.textContent = message;
    cellNote.hidden = false;
    // Kept inside the board; below the cell in the top rows, above it elsewhere.
    const width = cellNote.offsetWidth;
    const left = Math.min(Math.max(cell.x + cell.width / 2 - width / 2, 4), square.clientWidth - width - 4);
    const above = cell.y > cellNote.offsetHeight + 12;
    cellNote.style.left = `${left}px`;
    cellNote.style.top = `${above ? cell.y - cellNote.offsetHeight - 6 : cell.y + cell.height + 6}px`;
    clearTimeout(refuse.timer);
    refuse.timer = setTimeout(() => (cellNote.hidden = true), 2600);
  }

  function chooseTool(type) {
    tool = tool === type ? SMART : type;
    stopConfirming();
    refresh();
  }

  function endTurn() {
    if (!session.canAct() || sending) return;
    if (view.busy) view.skip();
    if (!confirming && session.state.ap > 0 && hasMoves(session.state)) {
      confirming = setTimeout(() => {
        stopConfirming();
        refresh();
      }, CONFIRM_MS);
      app.announce(`You still have ${plural(session.state.ap, 'action point')}. Press again to end your turn.`);
      refresh();
      return;
    }
    tool = SMART;
    play({ type: ACTION.END });
  }

  // Countdowns

  function isStuck(state) {
    if (checked.state !== state) checked = { state, stuck: !state.result && !hasMoves(state) };
    return checked.stuck;
  }

  function tick() {
    const { state, clock } = session;
    if (state.result || closed) return;
    // A match on this PC stops while a menu is open or the window is out of sight.
    const held = !remote && (document.hidden || Boolean(document.querySelector('dialog[open]')));
    if (!remote && clock) {
      if (held) clock.pause();
      else clock.start();
    }

    if (spent?.state !== state) spent = null;
    if (!spent && !view.busy && !session.computerToMove && isStuck(state)) {
      spent = { state, clock: new TurnClock(SPENT_MS) };
      if (session.canAct()) app.announce(`Nothing left to do. The turn ends in ${SPENT_MS / 1000} seconds.`);
    }
    const away = remote && !(linked && (peer.connected || state.current === session.you));
    if (spent) {
      if (held || away) spent.clock.pause();
      else spent.clock.start();
    }

    const left = Math.min(spent?.clock.left ?? Infinity, clock?.left ?? Infinity);
    showSeconds(left === Infinity ? null : Math.ceil(left / 1000));
    // The host of a match between two PCs keeps the turn limit; the short countdown is ours.
    if (spent?.clock.left === 0 || (!remote && clock?.left === 0)) endByItself();
  }

  function showSeconds(seconds) {
    orders.setTimer(seconds, { urgent: seconds !== null && (Boolean(spent) || seconds <= URGENT_SECONDS) });
    if (seconds === secondsShown) return;
    const counting = secondsShown !== null && seconds !== null && seconds < secondsShown;
    secondsShown = seconds;
    if (!counting || spent || !session.canAct()) return;
    if (seconds === URGENT_SECONDS) app.announce(`${seconds} seconds left.`);
    if (seconds > 0 && seconds <= HEARD_SECONDS) audio.play('tick');
  }

  /** Unlike the End turn button this never complains: if it fails, the countdown starts again. */
  async function endByItself() {
    if (sending || !session.canAct()) return;
    sending = true;
    stopConfirming();
    await session.send({ type: ACTION.END });
    sending = false;
    spent = null;
  }

  function stopConfirming() {
    clearTimeout(confirming);
    confirming = 0;
  }

  async function undo() {
    if (!session.canUndo()) return;
    view.skip();
    log.undo();
    await session.undo();
    app.announce('Move taken back.');
  }

  function pause() {
    if (document.querySelector('dialog[open]')) return;
    stopConfirming();
    openPause(app, session, {
      onResign: () => play({ type: ACTION.RESIGN }),
      onLeave: leave,
    });
  }

  function leave() {
    session.leave();
    app.goHome();
  }

  function pointAt(index) {
    if (view.busy) return;
    if (index === -1) refreshFocus();
    else view.setOverlay({ targets: [], focus: index, forecast: null, perspective: session.you });
  }

  // Showing the state

  function refresh() {
    const { state } = session;
    round.textContent = state.options.roundLimit ? `Round ${state.round} of ${state.options.roundLimit}` : `Round ${state.round}`;
    mapName.textContent = mapTitle(state.options);
    square.dataset.player = state.result ? state.result.winner : state.current;
    for (const player of [1, 2]) panels[player].update(session, peerNote(player));
    territory.update(session);
    orders.update(session, { tool, confirming: Boolean(confirming) });
    refreshFocus();
  }

  /** Updates the board overlay and the cell details. Returns the details as one line. */
  function refreshFocus() {
    const { state } = session;
    const index = input.focus;
    const type = typeAt(index);
    const mine = session.canAct() && !closed;
    const words = inspector.update(session, {
      index,
      type,
      via,
      touch: via === 'touch',
      showForecast: settings.values.forecast,
    });
    let targets = [];
    let forecast = null;
    if (mine && !view.busy) {
      if (tool !== SMART) targets = legalTargets(state, tool).map((i) => ({ index: i, type: tool }));
      const outcome = type && settings.values.forecast ? applyAction(state, { type, index }) : null;
      if (outcome?.ok) forecast = outcome;
      if (outcome?.ok && tool === SMART) targets = [{ index, type }];
    }
    const pressable = mine && type && !whyIllegal(state, { type, index });
    canvas.style.cursor = pressable ? 'pointer' : 'default';
    view.setOverlay({ targets, dim: mine && !view.busy && tool !== SMART, focus: index, forecast, perspective: session.you });
    return words;
  }

  function peerNote(player) {
    if (!remote || player === session.you) return '';
    if (peer.left) return 'Left the match';
    return peer.connected ? '' : 'Disconnected';
  }

  async function animate(events, state) {
    const running = view.play(events, state);
    refresh();
    await running;
    if (view.busy || signal.aborted || session.state !== state) return;
    seen = state;
    mustWatch = false;
    refreshFocus();
    if (state.result) showResult();
    else runComputer();
  }

  /** Plays the computer's next action, once the board has come to rest. */
  function runComputer() {
    clearTimeout(computerTimer);
    if (!session.computerToMove) return;
    const { speed, reducedMotion } = settings.values;
    computerTimer = setTimeout(async () => {
      // An open menu pauses the match.
      if (document.querySelector('dialog[open]')) return runComputer();
      const { state } = session;
      const action = await session.computerAction();
      if (!action || signal.aborted || session.state !== state) return undefined;
      return play(action);
    }, reducedMotion ? COMPUTER_PAUSE_STILL : COMPUTER_PAUSE / speed);
  }

  // Session events

  let peer = session.peer ?? { connected: true, rematch: false, left: false };
  const listen = (type, fn) => session.addEventListener(type, ({ detail }) => fn(detail ?? {}), { signal });

  listen('update', ({ action, events, state, timeUp }) => {
    const before = previous;
    previous = state;
    const player = action.type === ACTION.RESIGN ? 3 - state.result.winner : before.current;
    const text = logText(before, action, events);
    if (action.type !== ACTION.END) log.move({ player, text, index: action.index, round: before.round });
    if (timeUp) {
      log.note(`${session.names[player]} ran out of time.`);
      stopConfirming();
    }
    if (!view.busy) seen = before;
    mustWatch ||= player === (session.you ? 3 - session.you : 0) || events.some((e) => ['explode', 'turn', 'over'].includes(e.t));
    // A chosen action is dropped once it has nowhere left to go.
    if (before.current !== state.current || state.result || (tool !== SMART && !legalTargets(state, tool).length)) tool = SMART;
    if (action.type !== ACTION.END) {
      app.announce(player === session.you || !session.you ? `${text}. ${plural(state.ap, 'action point')} left.` : `${session.names[player]}: ${text}.`);
    }
    animate(events, state);
    const turn = events.find((e) => e.t === 'turn');
    if (turn) announceTurn(state, turn.income, timeUp ? 'Time is up. ' : '');
  });

  listen('sync', ({ state }) => show(state));
  listen('start', ({ state }) => {
    rematchAsked = false;
    log.clear();
    show(state);
    announceTurn(state, 0);
  });
  listen('peer', (status) => {
    peer = status;
    updateLinks();
  });
  listen('link', ({ connected }) => {
    linked = connected;
    updateLinks();
  });
  listen('closed', ({ message }) => {
    closed = true;
    linkBar.hidden = true;
    const text = message || 'The match was closed.';
    if (session.state.result) {
      // The result panel may still be waiting for the last animation. It reads this then.
      peer = { ...peer, left: true };
      updateLinks();
      return;
    }
    document.querySelector('dialog')?.close();
    orderSlot.replaceChildren(
      h(
        'section',
        { class: 'result', data: { player: 0 } },
        h('div', { class: 'result-head' }, h('h2', { tabindex: '-1', text: 'Match closed' }), h('p', { role: 'alert', text })),
        button('Main menu', { variant: 'primary large', onclick: leave }),
      ),
    );
    inspector.el.hidden = true;
    refresh();
  });

  let linked = true;
  let previous = session.state;

  function announceTurn(state, income, lead = '') {
    const who = session.you === state.current ? 'Your turn' : `${possessive(session.names[state.current])} turn`;
    app.announce(`${lead}${who}. Round ${state.round}. ${income ? `${plural(income, 'resource')} received. ` : ''}${plural(state.resources[state.current], 'resource')}, ${plural(state.ap, 'action point')}.`);
  }

  function updateLinks() {
    const opponent = session.names[3 - session.you];
    if (!linked) linkBar.textContent = 'Connection to the host lost. Reconnecting…';
    else if (!peer.connected && !peer.left && !session.state.result) {
      linkBar.textContent = `${opponent} lost the connection. The match waits for them for a few minutes.`;
    } else linkBar.textContent = '';
    linkBar.hidden = !linkBar.textContent || closed;
    result?.setRematch({ asked: rematchAsked, wanted: peer.rematch, gone: peer.left }, opponent);
    refresh();
  }

  /** Shows a state at once: the start, an undo or a reconnect. */
  function show(state) {
    seen = state;
    previous = state;
    mustWatch = false;
    tool = SMART;
    stopConfirming();
    banner.hidden = true;
    cellNote.hidden = true;
    if (!state.result && result) {
      result = null;
      orderSlot.replaceChildren(orders.el);
      el.classList.remove('over');
    }
    view.setState(state);
    refresh();
    if (state.result) showResult();
    else runComputer();
  }

  function showResult() {
    if (result) return;
    result = resultPanel(session, {
      leaveLabel: app.home ? 'Back to my own copy' : 'Main menu',
      onLeave: leave,
      async onRematch() {
        rematchAsked = true;
        const asked = session.rematch();
        if (!remote) return;
        updateLinks();
        const { ok } = await asked;
        if (ok || signal.aborted) return;
        rematchAsked = false;
        updateLinks();
      },
    });
    document.querySelector('dialog')?.close();
    orderSlot.replaceChildren(result.el);
    el.classList.add('over');
    updateLinks();
    banner.replaceChildren(h('strong', { text: result.headline }));
    banner.classList.toggle('long', result.headline.length > 16);
    banner.dataset.player = session.state.result.winner;
    banner.hidden = false;
    setTimeout(() => (banner.hidden = true), 2600);
    result.el.querySelector('h2').focus({ preventScroll: true });
    app.announce(result.el.querySelector('.result-head').textContent);
  }

  // Keyboard

  addEventListener(
    'keydown',
    (event) => {
      if (document.querySelector('dialog[open]')) return;
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      if (event.repeat && !key.startsWith('arrow')) return;
      const number = Number(event.key);
      const inLog = event.target.closest?.('.log-list');
      if (key === 'escape') {
        if (tool !== SMART || confirming) {
          tool = SMART;
          stopConfirming();
          refresh();
        } else pause();
      } else if (inLog && key.startsWith('arrow')) return;
      else if (input.key(event)) {
        // Used by the board.
      } else if (session.state.result || closed) return;
      else if (key === 'e') endTurn();
      else if (key === 'u') undo();
      else if (key === 'f') {
        if (input.focus !== -1) activate(input.focus, { secondary: true, via: 'keyboard' });
      } else if (number >= 1 && number <= TOOLS.length && session.canAct()) chooseTool(TOOLS[number - 1]);
      else return;
      event.preventDefault();
    },
    { signal },
  );
  settings.addEventListener(
    'change',
    () => {
      view.setSettings(settings.values);
      refreshFocus();
    },
    { signal },
  );

  /** Column letters and row numbers around the board, so the move list can be followed. */
  function drawCoordinates() {
    view.resize();
    const { width, height } = session.state;
    const mark = (axis, i, index) => {
      const cell = view.cellRect(index);
      const label = h('span', { class: `axis axis-${axis}`, 'aria-hidden': 'true', text: axis === 'x' ? coord(session.state, i).slice(0, 1) : i + 1 });
      label.style[axis === 'x' ? 'left' : 'top'] = `${axis === 'x' ? cell.x + cell.width / 2 : cell.y + cell.height / 2}px`;
      return label;
    };
    square.querySelectorAll('.axis').forEach((label) => label.remove());
    square.append(
      ...Array.from({ length: width }, (_, i) => mark('x', i, i)),
      ...Array.from({ length: height }, (_, i) => mark('y', i, i * width)),
    );
  }

  const observer = new ResizeObserver(drawCoordinates);

  return {
    el,
    title: `${session.names[1]} against ${session.names[2]}`,
    ready() {
      show(session.state);
      observer.observe(square);
      if (resumed) log.note(`Continued in round ${session.state.round}.`);
      updateLinks();
      canvas.focus({ preventScroll: true });
      announceTurn(session.state, 0);
      ticker = setInterval(tick, TICK_MS);
      tick();
    },
    destroy() {
      abort.abort();
      clearInterval(ticker);
      clearTimeout(computerTimer);
      stopConfirming();
      clearTimeout(refuse.timer);
      input.destroy();
      observer.disconnect();
      view.destroy();
    },
  };
}
