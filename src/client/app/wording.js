// Turns rules and events into plain words. No DOM here, so it can be tested on its own.
import {
  ACTION, COST, DRAW, MAPS, NEUTRAL, RANDOM_MAP_ID, RULES, TERRAIN, incomeOf, neighbours, opponentOf,
  summarise, whyIllegal,
} from '../../engine/index.js';

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "C4": column letter, then row number, both from the top left. */
export const coord = (state, index) =>
  String.fromCharCode(65 + (index % state.width)) + (Math.floor(index / state.width) + 1);

/** 75 seconds as "1:15". */
export const clockText = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** The limits of a match in one line, or '' when it has none. */
export const limitsText = ({ roundLimit, turnLimit }) =>
  [roundLimit && plural(roundLimit, 'round'), turnLimit && `${turnLimit} seconds per turn`].filter(Boolean).join(', ');

export const possessive = (name) => `${name}'s`;

export const ACTION_NAMES = {
  expand: 'Expand',
  charge: 'Charge',
  fortify: 'Fortify',
  attack: 'Attack',
};

export const TERRAIN_NAMES = {
  normal: 'Open ground',
  resource: 'Resource node',
  fortress: 'Fortress ground',
  blocked: 'Blocked',
  base: 'Base',
};

/** The action a plain click means on this cell, or null on blocked ground. */
export function smartType(state, index, player) {
  const cell = state.cells[index];
  if (cell.terrain === TERRAIN.BLOCKED) return null;
  if (cell.owner === NEUTRAL) return ACTION.EXPAND;
  return cell.owner === player ? ACTION.CHARGE : ACTION.ATTACK;
}

/** What a move would do, from its events. */
export function tally(events, player) {
  const out = { explosions: 0, captured: 0, cut: 0, waves: 0, winner: 0 };
  const taken = new Set();
  for (const e of events) {
    if (e.t === 'expand' || (e.t === 'attack' && e.captured)) taken.add(e.index);
    if (e.t === 'explode') {
      out.explosions += 1;
      out.waves = Math.max(out.waves, e.wave + 1);
      for (const to of e.to) if (to.from !== player) taken.add(to.index);
    }
    if (e.t === 'supply') out.cut += e.cut.length;
    if (e.t === 'over') out.winner = e.winner;
  }
  out.captured = taken.size;
  return out;
}

const blast = (n) => (n === 1 ? 'one explosion' : `a chain of ${n} explosions`);

/** One sentence on the result of a legal move. `outcome` comes from applyAction. */
export function forecastText(state, { type, index }, outcome, names) {
  const player = state.current;
  const enemy = names[opponentOf(player)];
  const cell = state.cells[index];
  const t = tally(outcome.events, player);
  const after = outcome.state.cells[index];
  if (t.winner) return `Captures ${possessive(enemy)} base and wins the match.`;
  const enemyCut = outcome.events
    .filter((e) => e.t === 'supply')
    .flatMap((e) => e.cut)
    .filter((i) => outcome.state.cells[i].owner !== player).length;
  const cutText = enemyCut ? ` Cuts off ${plural(enemyCut, 'enemy cell')}.` : '';
  switch (type) {
    case ACTION.EXPAND:
      return `Claims this cell with 1 energy.${after.production ? ` Adds ${after.production} to your income.` : ''}${cutText}`;
    case ACTION.CHARGE:
      return t.explosions
        ? `Sets off ${blast(t.explosions)}${t.captured ? ` and captures ${plural(t.captured, 'cell')}` : ''}.${cutText}`
        : `Energy goes from ${cell.energy} to ${after.energy} of ${after.capacity}.${
            after.energy === after.capacity - 1 ? ' One more will set it off.' : ''
          }`;
    case ACTION.FORTIFY:
      return `Capacity goes from ${cell.capacity} to ${after.capacity}.`;
    default:
      return after.owner === player
        ? `Captures this cell.${cutText}`
        : `Enemy energy goes from ${cell.energy} to ${after.energy}. Capture it by bringing it to 0.`;
  }
}

/** Why a move is not possible, in words that say what to do about it. */
export function refusalText(state, action, player) {
  const problem = whyIllegal(state, action, player);
  if (!problem) return '';
  const cost = COST[action.type];
  if (problem.code === 'ap') {
    return `Needs ${plural(cost.ap, 'action point')}. You have ${state.ap} left this turn.`;
  }
  if (problem.code === 'res') {
    return `Costs ${plural(cost.res, 'resource')}. You have ${state.resources[player]}.`;
  }
  if (problem.code === 'supply') {
    const cell = state.cells[action.index];
    const touches = neighbours(state, action.index).some((n) => state.cells[n].owner === player);
    if (touches) return 'Your cells next to it are cut off from your base.';
    return cell.owner === NEUTRAL ? 'Not next to your territory.' : 'Not next to any of your cells.';
  }
  if (problem.code === 'base') {
    return 'A base cannot be attacked directly. Set off an explosion next to it.';
  }
  return problem.message;
}

/** Facts about a cell, as label and value pairs. */
export function cellFacts(state, index, names) {
  const cell = state.cells[index];
  if (cell.terrain === TERRAIN.BLOCKED) return [];
  const facts = [['Owner', cell.owner ? names[cell.owner] : 'Nobody']];
  if (cell.owner) facts.push(['Energy', `${cell.energy} of ${cell.capacity}`]);
  else facts.push(['Explodes at', `${cell.capacity} energy`]);
  if (cell.owner) facts.push(['Fortified', `${cell.fort} of ${RULES.MAX_FORT}`]);
  if (cell.owner) facts.push(['Supply', cell.supplied ? 'Linked to base' : 'Cut off']);
  if (cell.production) {
    facts.push(['Income', cell.owner && !cell.supplied ? 'None while cut off' : `+${cell.production} per turn`]);
  }
  return facts;
}

/** Log line for an action that was played, without the player's name. */
export function logText(before, action, events) {
  const player = events.find((e) => e.player)?.player ?? before.current;
  const at = action.index == null ? '' : coord(before, action.index);
  const t = tally(events, player);
  const chain = t.explosions
    ? `: ${plural(t.explosions, 'explosion')}${t.captured ? `, ${plural(t.captured, 'cell')} captured` : ''}`
    : '';
  switch (action.type) {
    case ACTION.EXPAND:
      return `Expanded to ${at}`;
    case ACTION.CHARGE:
      return `Charged ${at}${chain}`;
    case ACTION.FORTIFY:
      return `Fortified ${at}`;
    case ACTION.ATTACK:
      return events.some((e) => e.t === 'attack' && e.captured) ? `Captured ${at}` : `Attacked ${at}`;
    case ACTION.RESIGN:
      return 'Resigned';
    default:
      return 'Ended the turn';
  }
}

/** Why the match ended. `state` is the final state. */
export function reasonText(state, names) {
  const { winner, reason } = state.result;
  const rounds = plural(state.options.roundLimit, 'round');
  if (winner === DRAW) return `Territory and energy were level after ${rounds}.`;
  const loser = names[opponentOf(winner)];
  if (reason === 'base') return `An explosion captured ${possessive(loser)} base.`;
  if (reason === 'resign') return `${loser} resigned.`;
  const level = summarise(state, 1).supplied === summarise(state, 2).supplied;
  return level
    ? `Territory was level after ${rounds}, and ${names[winner]} had more energy.`
    : `${names[winner]} held the most supplied cells after ${rounds}.`;
}

/** What `player` receives when their next turn starts. */
export function nextIncome(state, player) {
  const isSecondOpening = state.turn === 1 && player !== state.current;
  return incomeOf(state, player) + (isSecondOpening ? RULES.SECOND_PLAYER_BONUS : 0);
}

/** Name of the map in a set of match options. */
export function mapTitle({ mapId, seed }) {
  return mapId === RANDOM_MAP_ID ? `Random map ${seed}` : MAPS.find((m) => m.id === mapId).name;
}
