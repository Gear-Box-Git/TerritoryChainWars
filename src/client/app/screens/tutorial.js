import { applyAction, whyIllegal } from '../../../engine/index.js';
import { BoardView } from '../../render/board-view.js';
import { BoardInput } from '../board-input.js';
import { button, h } from '../dom.js';
import { LESSONS } from '../lessons.js';
import { coord, plural } from '../wording.js';
import { screenHead } from './parts.js';

export function tutorialScreen(app) {
  let lesson = 0;
  let step = 0;
  let state;
  let touch = matchMedia('(pointer: coarse)').matches;

  const canvas = h('canvas', { tabindex: '0', role: 'application', 'aria-label': 'Practice board. Arrow keys move, Enter acts.' });
  const square = h('div', { class: 'board-square' }, canvas);
  const progress = h('ol', { class: 'lesson-steps' }, LESSONS.map(({ title }) => h('li', { text: title })));
  const title = h('h2');
  const text = h('p', { class: 'lesson-text' });
  const means = h('p', { class: 'lesson-means' });
  const next = button('Next', { variant: 'primary large', onclick: () => (lesson < LESSONS.length - 1 ? open(lesson + 1) : app.show('setup', { mode: 'computer' })) });
  const again = button('Start this lesson again', { variant: 'quiet', onclick: () => open(lesson) });

  const el = h(
    'main',
    { class: 'page' },
    screenHead(app, 'Tutorial'),
    h(
      'div',
      { class: 'lesson' },
      square,
      h('section', { class: 'lesson-card' }, progress, title, text, means, h('div', { class: 'lesson-buttons' }, next, again)),
    ),
  );
  const view = new BoardView(canvas, {
    settings: app.settings.values,
    onCue: (name, detail) => app.audio.play(name, detail),
  });
  const input = new BoardInput(canvas, view, {
    size: () => state,
    home: () => wanted()?.index ?? 0,
    onFocus(index, via) {
      touch = via === 'touch';
      refresh();
    },
    onActivate: act,
  });
  window.__tcw = { session: null, view };

  const wanted = () => LESSONS[lesson].moves[step];

  const forDevice = (words) => (touch ? words.replaceAll('Click', 'Tap') : words);

  function open(n) {
    lesson = n;
    step = 0;
    state = LESSONS[n].start();
    view.setState(state);
    describe();
    refresh();
  }

  function describe() {
    const { title: name, moves, done } = LESSONS[lesson];
    const finished = step === moves.length;
    title.textContent = name;
    text.textContent = forDevice(finished ? done : moves[step].say);
    next.hidden = !finished;
    again.hidden = step === 0;
    next.querySelector('span').textContent = lesson < LESSONS.length - 1 ? 'Next' : 'Start a match';
    [...progress.children].forEach((li, i) => {
      li.className = i < lesson || (i === lesson && finished) ? 'done' : '';
      if (i === lesson) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });
    app.announce(`${name}. ${text.textContent}${finished ? '' : ` The cell is ${coord(state, moves[step].index)}.`}`);
    if (finished) next.focus({ preventScroll: true });
  }

  function refresh() {
    const move = wanted();
    const focus = input.focus;
    const armed = touch && move && focus === move.index && !view.busy;
    means.classList.toggle('armed', Boolean(armed));
    if (armed) means.textContent = 'Tap it again to do it.';
    else means.textContent = state.result ? '' : `${plural(state.ap, 'action point')} and ${plural(state.resources[1], 'resource')} left this turn`;
    const outcome = move && focus === move.index && !view.busy ? applyAction(state, move) : null;
    view.setOverlay({
      targets: move && !view.busy ? [move] : [],
      focus,
      forecast: outcome?.ok ? outcome : null,
      perspective: 1,
    });
    canvas.style.cursor = outcome?.ok ? 'pointer' : 'default';
  }

  async function act(index) {
    const move = wanted();
    if (view.busy) return view.skip();
    if (!move) return undefined;
    if (index !== move.index || whyIllegal(state, move)) {
      app.audio.play('error');
      text.textContent = `Not that one. ${forDevice(move.say)} It is cell ${coord(state, move.index)}.`;
      return undefined;
    }
    const { state: after, events } = applyAction(state, move);
    const at = lesson;
    state = after;
    step += 1;
    const running = view.play(events, state);
    refresh();
    await running;
    if (lesson !== at || state !== after || !el.isConnected) return undefined;
    describe();
    return refresh();
  }

  const onKey = (event) => {
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') app.show('menu');
    else if (input.key(event)) event.preventDefault();
  };
  const observer = new ResizeObserver(() => view.resize());

  return {
    el,
    title: 'Tutorial',
    ready() {
      open(0);
      observer.observe(square);
      addEventListener('keydown', onKey);
      canvas.focus({ preventScroll: true });
    },
    destroy() {
      removeEventListener('keydown', onKey);
      observer.disconnect();
      input.destroy();
      view.destroy();
    },
  };
}
