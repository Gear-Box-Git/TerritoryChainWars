import { summarise } from '../../../engine/index.js';
import { h } from '../dom.js';
import { levelOf } from '../../ai/levels.js';
import { nextIncome } from '../wording.js';

const SIDE = [null, 'Blue', 'Red'];

/** Name, resources and territory of one player. */
export function playerPanel(player) {
  const name = h('h2', { class: 'panel-name' });
  const side = h('span', { class: 'panel-side' });
  const status = h('span', { class: 'panel-status' });
  const resources = h('strong', { class: 'panel-resources' });
  const income = h('span', { class: 'panel-income' });
  const cells = h('dd');
  const nodes = h('dd');
  const wins = h('dd');
  const el = h(
    'section',
    { class: 'panel', data: { player }, 'aria-label': SIDE[player] },
    h('header', {}, name, side),
    h(
      'div',
      { class: 'panel-main' },
      h('div', { class: 'panel-energy' }, h('span', { class: 'bead', 'aria-hidden': 'true' }), resources, h('span', { class: 'panel-unit' }, h('span', { text: 'resources' }), income)),
      h('dl', { class: 'panel-facts' }, h('div', {}, h('dt', { text: 'Cells' }), cells), h('div', {}, h('dt', { text: 'Nodes' }), nodes), h('div', {}, h('dt', { text: 'Wins' }), wins)),
    ),
    status,
  );

  return {
    el,
    update(session, note = '') {
      const { state, names, score, you, computer } = session;
      const info = summarise(state, player);
      const gain = nextIncome(state, player);
      name.textContent = names[player];
      name.title = names[player];
      if (computer?.player === player) side.textContent = `${SIDE[player]}, ${levelOf(computer.level).name.toLowerCase()}`;
      else side.textContent = you === player ? 'You' : names[player] === SIDE[player] ? '' : SIDE[player];
      status.textContent = note;
      status.hidden = !note;
      resources.textContent = state.resources[player];
      income.textContent = state.result ? '' : `+${gain} next turn`;
      const cut = info.cells - info.supplied;
      cells.textContent = info.cells;
      cells.title = cut ? `${cut} cut off from base` : '';
      nodes.textContent = info.nodes;
      wins.textContent = score[player];
      el.classList.toggle('active', !state.result && state.current === player);
    },
  };
}

/** One bar that shows how the board is divided. */
export function territoryBar() {
  const blue = h('span', { data: { player: 1 } });
  const red = h('span', { data: { player: 2 } });
  const el = h('div', { class: 'territory', role: 'img' }, blue, red);
  return {
    el,
    update({ state, names }) {
      const total = state.cells.filter((c) => c.terrain !== 'blocked').length;
      const share = [1, 2].map((p) => state.cells.filter((c) => c.owner === p).length / total);
      blue.style.width = `${share[0] * 100}%`;
      red.style.width = `${share[1] * 100}%`;
      el.setAttribute(
        'aria-label',
        `Territory: ${names[1]} ${Math.round(share[0] * 100)}%, ${names[2]} ${Math.round(share[1] * 100)}%`,
      );
    },
  };
}
