import { ACTION, applyAction, incomeOf, legalTargets, opponentOf } from '../../engine/index.js';

/**
 * Picks a plausible move for the demonstration match on the main menu. It looks
 * one move ahead: land, income, large explosions, and getting closer to the enemy base.
 */
export function demoMove(state, random = Math.random) {
  const player = state.current;
  const goal = state.cells[state.bases[opponentOf(player)]];
  const away = (cell) => Math.abs(cell.x - goal.x) + Math.abs(cell.y - goal.y);
  const worth = (s) => {
    let score = incomeOf(s, player) * 3 - incomeOf(s, opponentOf(player)) * 3;
    for (const cell of s.cells) {
      if (cell.owner) score += (cell.owner === player ? 1 : -1.2) * (cell.supplied ? 1 : 0.5);
    }
    const front = Math.min(...s.cells.filter((c) => c.owner === player && c.supplied).map(away));
    return score - front * 1.5 + (s.result ? 1000 : 0);
  };
  const before = worth(state);
  let best = { type: ACTION.END };
  let bestScore = 0;
  for (const type of [ACTION.EXPAND, ACTION.ATTACK, ACTION.CHARGE, ACTION.FORTIFY]) {
    for (const index of legalTargets(state, type)) {
      const action = { type, index };
      const after = applyAction(state, action).state;
      let score = worth(after) - before + random() * 1.5;
      if (type === ACTION.CHARGE) {
        const { energy, capacity } = after.cells[index];
        score += (energy / capacity) * (away(after.cells[index]) < 4 ? 4 : 1.2);
      }
      if (type === ACTION.FORTIFY) score -= 1;
      if (score > bestScore) [best, bestScore] = [action, score];
    }
  }
  return best;
}
