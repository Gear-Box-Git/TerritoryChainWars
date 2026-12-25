import { TERRAIN } from '../../engine/index.js';
import { COLOR, PLAYER } from './theme.js';
import { dropletColors } from './effects.js';
import { orbsSpent } from './timeline.js';

/** Chains shorter than this do not show a counter. */
const TALLY_FROM = 5;

/**
 * Turns timed steps into actions on the stage (the board view). An action's
 * `run(now)` is called when the clock reaches `at`. `outcome` marks the end of
 * the match, which is announced even when the animation is skipped.
 *
 * @param {import('./timeline.js').Step[]} steps
 * @returns {Array<{at: number, run: (now: number) => void, outcome?: () => void}>}
 */
export function choreograph(stage, steps, events, state) {
  const spent = orbsSpent(events, stage.cells.map((c) => c.energy));
  const scenes = stage.reduced ? stillScenes : scenesInMotion;
  const actions = [];
  for (const step of steps) {
    const add = (delay, run, extra) => actions.push({ at: step.at + delay, run, ...extra });
    if (step.kind === 'over') {
      const outcome = () => announce(stage, step.events[0]);
      add(0, outcome, { outcome });
    }
    scenes[step.kind]?.({ stage, step, event: step.events[0], add, spent, state });
  }
  return actions.sort((a, b) => a.at - b.at);
}

function announce(stage, { winner }) {
  const viewer = stage.perspective;
  stage.cue(winner === 3 ? 'draw' : !viewer || viewer === winner ? 'victory' : 'defeat');
}

const burn = (stage, event, spent) => {
  const cell = stage.cells[event.index];
  stage.change(event.index, { energy: cell.energy - spent.get(event), owner: event.player });
};

/** The new contents of a cell that an explosion or an attack has taken. */
const taken = (player, energy, capacity) => ({ owner: player, energy, capacity, fort: 0, supplied: true });

const applySupply = (stage, { cut, linked }) => {
  for (const i of cut) stage.change(i, { supplied: false });
  for (const i of linked) stage.change(i, { supplied: true });
};

const lostFort = (stage, index) => stage.cells[index].capacity - stage.cells[index].fort;

const scenesInMotion = {
  expand({ stage, step, event: { index, player }, add }) {
    add(0, (now) => stage.fx.drop(now, stage.centre(index), { u: stage.u, look: player, length: step.length * 0.55 }));
    add(step.length * 0.45, (now) => {
      stage.capture(now, index, { owner: player, energy: 1, supplied: true });
      stage.cue('expand');
    });
  },

  charge({ stage, step, event: { index, player, energy }, add }) {
    const land = step.length * 0.6;
    add(0, (now) => stage.fx.drop(now, stage.centre(index), { u: stage.u, look: player, length: land }));
    add(land, (now) => {
      stage.change(index, { energy });
      stage.pop(now, index);
      stage.fx.ring(now, stage.centre(index), { u: stage.u, color: PLAYER[player].main, reach: 0.3, length: 260, width: 0.04 });
      stage.cue('charge');
    });
  },

  fortify({ stage, step, event, add }) {
    const { index, fort, capacity } = event;
    add(0, (now) => stage.fx.clamp(now, stage.centre(index), { u: stage.u, color: COLOR.violet, length: step.length * 0.8 }));
    add(step.length * 0.5, (now) => {
      stage.change(index, { fort, capacity });
      stage.throb(now, index, 0.1, 240);
      stage.cue('fortify');
    });
  },

  attack({ stage, step, event: { index, from, player, captured, energy }, add }) {
    const victim = stage.cells[index].owner;
    add(0, (now) => {
      stage.fx.strike(now, stage.centre(from), stage.centre(index), { u: stage.u, color: PLAYER[player].main });
      stage.cue('attack');
    });
    add(110, (now) => {
      const at = stage.centre(index);
      stage.fx.droplets(now, at, { u: stage.u, colors: dropletColors(victim), count: captured ? 16 : 9, speed: 0.8 });
      stage.fx.shake(now, stage.u * 0.02);
      if (!captured) {
        stage.change(index, { energy });
        stage.throb(now, index, -0.05, 180);
      }
    });
    if (captured) {
      add(step.length * 0.4, (now) => {
        stage.capture(now, index, taken(player, 1, lostFort(stage, index)));
        stage.cue('capture');
      });
    }
  },

  wave({ stage, step, add, spent }) {
    add(0, (now) => {
      const { u, fx } = stage;
      const busy = step.events.length;
      for (const event of step.events) {
        const at = stage.centre(event.index);
        burn(stage, event, spent);
        stage.still(event.index);
        const { main } = PLAYER[event.player];
        fx.glow(now, event.index, at, { u, color: COLOR.paper, opacity: busy > 12 ? 0.5 : 0.9 });
        fx.ring(now, at, { u, color: main, reach: 0.75, opacity: busy > 12 ? 0.5 : 0.8 });
        fx.droplets(now, at, { u, colors: dropletColors(event.player), count: busy > 12 ? 4 : 9 });
        for (const to of event.to) {
          fx.flight(now, at, stage.centre(to.index), { u, player: event.player, length: step.length });
        }
      }
      fx.shake(now, u * 0.012 * Math.min(5, 1 + step.total / 6));
      if (step.chain >= TALLY_FROM && step.total > 1) {
        const { index, player } = step.events[0];
        fx.tally(now, step.total, stage.centre(index), { u, player });
      }
      stage.cue('explode', { wave: step.wave, count: busy });
    });
  },

  land({ stage, step, add }) {
    add(0, (now) => {
      let captured = false;
      for (const { to, player } of step.events) {
        for (const { index, from, capacity } of to) {
          const cell = stage.cells[index];
          const energy = cell.energy + 1;
          if (from === player || cell.owner === player) {
            stage.change(index, { energy, capacity });
            stage.pop(now, index);
          } else {
            captured = true;
            stage.capture(now, index, taken(player, energy, capacity));
          }
          if (energy >= capacity) stage.swell(now, index, step.length);
        }
      }
      if (captured) stage.cue('capture');
    });
  },

  supply({ stage, step, event, add }) {
    add(0, (now) => {
      applySupply(stage, event);
      if (!step.length) return;
      for (const i of event.cut) stage.throb(now, i, -0.07, 300);
      for (const i of event.linked) {
        stage.throb(now, i, 0.07, 300);
        stage.fx.clamp(now, stage.centre(i), { u: stage.u, color: COLOR.paper, from: 1.2 });
      }
      if (event.cut.length) stage.cue('cut');
    });
  },

  turn({ stage, event: { player, income }, add }) {
    add(0, (now) => {
      stage.turnTo(now, player);
      if (income) {
        stage.cells.forEach((cell, i) => {
          const pays = cell.terrain === TERRAIN.RESOURCE || cell.terrain === TERRAIN.BASE;
          if (!pays || cell.owner !== player || !cell.supplied) return;
          stage.fx.ring(now, stage.centre(i), { u: stage.u, color: COLOR.amberDeep, reach: 0.35, length: 520, width: 0.05 });
        });
      }
      stage.cue('turn', { player });
    });
  },

  over({ stage, event: { winner, reason }, add, state }) {
    if (winner === 3) return;
    const centre = state.bases[reason === 'base' ? 3 - winner : winner];
    add(0, (now) => {
      stage.turnTo(now, winner);
      const { u, fx } = stage;
      const at = stage.centre(centre);
      if (reason === 'base') {
        fx.droplets(now, at, { u, colors: [...dropletColors(winner), ...dropletColors(3 - winner)], count: 110, speed: 2.4 });
        fx.shake(now, u * 0.07);
      }
      fx.glow(now, 'finale', at, { u, color: PLAYER[winner].main, reach: 4, length: 1300, opacity: 0.9 });
      for (let i = 0; i < 4; i += 1) {
        fx.ring(now + i * 190, at, { u, color: i % 2 ? COLOR.paper : PLAYER[winner].main, reach: 5 + i * 3.5, length: 1100, width: 0.16, opacity: 0.75 });
      }
      // The winner's colony swells in a wave that runs out from the base.
      stage.cells.forEach((cell, i) => {
        if (cell.owner !== winner) return;
        const away = Math.hypot(cell.x - stage.cells[centre].x, cell.y - stage.cells[centre].y);
        stage.throb(now + 120 + away * 62, i, 0.16, 420);
      });
    });
  },
};

/** Reduced motion: every step is one quick crossfade between still pictures. */
const fadeTo = (change) => (context) => {
  context.add(0, (now) => {
    context.stage.crossfade(now);
    change(context, now);
  });
};

const stillScenes = {
  expand: fadeTo(({ stage, event: { index, player } }) => {
    stage.change(index, { owner: player, energy: 1, supplied: true });
    stage.cue('expand');
  }),
  charge: fadeTo(({ stage, event: { index, energy } }) => {
    stage.change(index, { energy });
    stage.cue('charge');
  }),
  fortify: fadeTo(({ stage, event: { index, fort, capacity } }) => {
    stage.change(index, { fort, capacity });
    stage.cue('fortify');
  }),
  attack: fadeTo(({ stage, event: { index, player, captured, energy } }) => {
    stage.change(index, captured ? taken(player, 1, lostFort(stage, index)) : { energy });
    stage.cue(captured ? 'capture' : 'attack');
  }),
  wave: fadeTo(({ stage, step, spent }, now) => {
    let captured = false;
    for (const event of step.events) {
      burn(stage, event, spent);
      for (const { index, from, capacity } of event.to) {
        captured ||= from !== event.player;
        const energy = stage.cells[index].energy + 1;
        stage.change(index, from === event.player ? { energy, capacity } : taken(event.player, energy, capacity));
      }
    }
    const { index, player } = step.events[0];
    if (step.chain >= TALLY_FROM) {
      stage.fx.tally(now, step.total, stage.centre(index), { u: stage.u, player, still: true });
    }
    stage.cue('explode', { wave: step.wave, count: step.events.length });
    if (captured) stage.cue('capture');
  }),
  supply: fadeTo(({ stage, event }) => {
    applySupply(stage, event);
    if (event.cut.length) stage.cue('cut');
  }),
  turn: fadeTo(({ stage, event: { player } }, now) => {
    stage.turnTo(now, player);
    stage.cue('turn', { player });
  }),
  over: fadeTo(({ stage, event: { winner } }, now) => stage.turnTo(now, winner)),
};
