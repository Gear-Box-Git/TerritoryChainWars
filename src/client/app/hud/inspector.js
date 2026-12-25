import { ACTION, COST, RULES, TERRAIN, applyAction, whyIllegal } from '../../../engine/index.js';
import { h, icon } from '../dom.js';
import {
  ACTION_NAMES, TERRAIN_NAMES, cellFacts, coord, forecastText, plural, refusalText,
} from '../wording.js';

const PRESS = { mouse: 'Click', touch: 'Tap again', keyboard: 'Enter' };
const PRESS_ALT = { mouse: 'Right-click', keyboard: 'Shift + Enter' };

const TERRAIN_NOTES = {
  [TERRAIN.RESOURCE]: `Gives ${RULES.PRODUCTION.resource} resource per turn while linked to your base.`,
  [TERRAIN.FORTRESS]: 'Holds one more energy than other cells before it explodes.',
  [TERRAIN.BLOCKED]: 'Nothing can enter or cross it. Cells beside it explode sooner.',
  [TERRAIN.BASE]: 'Falls only to an explosion next to it. Whoever loses their base loses the match.',
};

/**
 * Explains the cell under the pointer: what it is, and what a click would do.
 * `type` is the action a plain press means there, or null.
 */
export function inspectorPanel() {
  const el = h('section', { class: 'inspector', 'aria-label': 'Cell details' });

  function line(session, { index, type, key, showForecast }) {
    const { state, names } = session;
    const action = { type, index };
    const { ap, res } = COST[type];
    const legal = !whyIllegal(state, action);
    let text;
    if (!legal) text = refusalText(state, action, state.current);
    else if (showForecast) text = forecastText(state, action, applyAction(state, action), names);
    else text = `Costs ${plural(ap, 'action point')} and ${plural(res, 'resource')}.`;
    const el = h(
      'div',
      { class: `deed ${legal ? '' : 'refused'}` },
      h('p', { class: 'deed-name' }, icon(type), h('strong', { text: ACTION_NAMES[type] }), legal && key && h('kbd', { text: key })),
      h('p', { text }),
    );
    return { el, words: `${legal && key ? `${key}: ` : ''}${ACTION_NAMES[type]}. ${text}` };
  }

  return {
    el,
    /** @returns {string} the same words in one line, for screen readers. */
    update(session, { index, type, via, showForecast, touch }) {
      const { state, names } = session;
      if (index === -1) {
        el.removeAttribute('data-player');
        if (state.result) {
          el.replaceChildren(
            h('h3', { text: 'Cell details' }),
            h('p', { class: 'hint', text: `${touch ? 'Tap' : 'Point at'} a cell to see how it ended up.` }),
          );
          return '';
        }
        el.replaceChildren(
          h('h3', { text: 'Your goal' }),
          h('p', { text: 'Set off an explosion next to the enemy base.' }),
          h('p', { class: 'hint', text: touch ? 'Tap a cell to see what you can do there. Tap it again to do it.' : 'Point at a cell to see what you can do there.' }),
          h(
            'ul',
            { class: 'click-help' },
            [
              ['expand', 'Neutral cell'],
              ['charge', 'Your own cell'],
              ['attack', 'Enemy cell'],
            ].map(([t, label]) => h('li', {}, icon(t), h('span', { text: label }), h('strong', { text: ACTION_NAMES[t] }))),
          ),
        );
        return '';
      }
      const cell = state.cells[index];
      el.dataset.player = cell.owner;
      const facts = cellFacts(state, index, names);
      const deeds = [];
      if (!state.result && session.canAct()) {
        if (type) deeds.push(line(session, { index, type, key: PRESS[via], showForecast }));
        const canFortify = cell.owner === state.current && type === ACTION.CHARGE;
        if (canFortify && !whyIllegal(state, { type: ACTION.FORTIFY, index }) && PRESS_ALT[via]) {
          deeds.push(line(session, { index, type: ACTION.FORTIFY, key: PRESS_ALT[via], showForecast }));
        }
      }
      const note = TERRAIN_NOTES[cell.terrain];
      el.replaceChildren(
        h('h3', {}, h('span', { class: 'cell-coord', text: coord(state, index) }), h('span', { text: TERRAIN_NAMES[cell.terrain] })),
        note && deeds.length < 2 ? h('p', { class: 'hint', text: note }) : '',
        h('dl', { class: 'facts' }, facts.map(([k, v]) => h('div', {}, h('dt', { text: k }), h('dd', { text: v })))),
        ...deeds.map((d) => d.el),
      );
      return [
        `${coord(state, index)}, ${TERRAIN_NAMES[cell.terrain]}.`,
        ...facts.map(([k, v]) => `${k}: ${v}.`),
        ...deeds.map((d) => d.words),
      ].join(' ');
    },
  };
}
