import { COLOR, HEADING_FONT, PLAYER, alpha, mix } from './theme.js';
import { ACTION_ICON, roundedRect, star } from './shapes.js';
import { paintCutBadge } from './tiles.js';

/**
 * Hints on top of the board: where an action can be used, the focused cell and
 * the forecast of a move.
 *
 * @typedef {Object} Grid
 * @property {number} u  Cell size in canvas pixels.
 * @property {number} dpr
 * @property {number} columns
 * @property {(index: number) => {x: number, y: number}} corner Top left of a cell.
 * @property {(index: number, cells: object[]) => void} preview Draws a cell as it will be in `cells`.
 */

const outlined = (ctx, width, color, under) => {
  ctx.strokeStyle = under;
  ctx.lineWidth = width * 2;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
};

/** @param {Grid} grid */
export function drawOverlay(ctx, grid, cells, bases, { targets = [], dim = false, focus = -1, forecast = null }) {
  ctx.save();
  ctx.lineJoin = 'round';
  if (dim) drawDim(ctx, grid, cells, targets);
  if (forecast) drawForecast(ctx, grid, cells, bases, forecast);
  const badges = new Map();
  for (const { index, type } of targets) {
    if (!cells[index] || !ACTION_ICON[type]) continue;
    const slot = badges.get(index) ?? 0;
    badges.set(index, slot + 1);
    // Own cells are many, so they get a badge alone.
    if (type === 'expand' || type === 'attack') drawTarget(ctx, grid, index, type);
    drawBadge(ctx, grid, index, type, slot);
  }
  if (cells[focus]) drawFocus(ctx, grid, focus);
  if (forecast) drawExplosionCount(ctx, grid, forecast, focus);
  ctx.restore();
}

/** Puts every cell that the chosen action cannot use in the shade. */
function drawDim(ctx, { u, corner }, cells, targets) {
  const usable = new Set(targets.map(({ index }) => index));
  ctx.fillStyle = alpha(COLOR.shadow, 0.5);
  cells.forEach((_, i) => {
    if (usable.has(i)) return;
    const { x, y } = corner(i);
    ctx.fillRect(x, y, u, u);
  });
}

/** Corner brackets around a cell that the action can be used on. */
function drawTarget(ctx, { u, dpr, corner }, index, type) {
  const { x, y } = corner(index);
  const inset = u * 0.045;
  const arm = u * 0.2;
  const size = u - inset * 2;
  ctx.beginPath();
  for (const [cx, cy, sx, sy] of [[0, 0, 1, 1], [size, 0, -1, 1], [size, size, -1, -1], [0, size, 1, -1]]) {
    const [px, py] = [x + inset + cx, y + inset + cy];
    ctx.moveTo(px + sx * arm, py);
    ctx.lineTo(px, py);
    ctx.lineTo(px, py + sy * arm);
  }
  ctx.lineCap = 'round';
  const width = Math.max(1.6 * dpr, u * 0.045);
  outlined(ctx, width, type === 'attack' ? COLOR.amber : '#ffffff', alpha(COLOR.shadow, 0.75));
}

function drawBadge(ctx, { u, dpr, corner }, index, type, slot) {
  const { x, y } = corner(index);
  const r = Math.max(5.5 * dpr, u * 0.15);
  const attack = type === 'attack';
  ctx.save();
  ctx.translate(slot % 2 ? x + r * 0.9 : x + u - r * 0.9, y + u - r * 0.9);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = attack ? '#1c130b' : COLOR.ink;
  ctx.fill();
  ctx.strokeStyle = attack ? COLOR.amber : COLOR.table;
  ctx.lineWidth = Math.max(dpr, r * 0.14);
  ctx.stroke();
  ctx.fillStyle = attack ? COLOR.amber : COLOR.table;
  ACTION_ICON[type](ctx, r * 0.6);
  ctx.restore();
}

function drawFocus(ctx, { u, dpr, corner }, index) {
  const { x, y } = corner(index);
  const out = u * 0.01;
  roundedRect(ctx, x - out, y - out, u + out * 2, u + out * 2, u * 0.16);
  outlined(ctx, Math.max(2 * dpr, u * 0.06), COLOR.ink, alpha(COLOR.shadow, 0.9));
}

function drawForecast(ctx, grid, cells, bases, { state, events }) {
  const { u, dpr, corner, columns } = grid;
  const next = state.cells;
  const taken = new Set();
  cells.forEach((cell, i) => {
    if (next[i].owner !== cell.owner) taken.add(i);
  });
  if (!taken.size && !events.some((e) => e.t === 'supply')) return;

  for (const player of [1, 2]) {
    const mine = [...taken].filter((i) => next[i].owner === player);
    if (!mine.length) continue;
    for (const i of mine) grid.preview(i, next);
    // One outline around everything that changes hands together.
    const same = (i) => taken.has(i) && next[i].owner === player;
    ctx.beginPath();
    for (const i of mine) {
      const { x, y } = corner(i);
      const column = i % columns;
      if (!same(i - columns)) { ctx.moveTo(x, y); ctx.lineTo(x + u, y); }
      if (!same(i + columns)) { ctx.moveTo(x, y + u); ctx.lineTo(x + u, y + u); }
      if (column === 0 || !same(i - 1)) { ctx.moveTo(x, y); ctx.lineTo(x, y + u); }
      if (column === columns - 1 || !same(i + 1)) { ctx.moveTo(x + u, y); ctx.lineTo(x + u, y + u); }
    }
    ctx.lineCap = 'round';
    outlined(ctx, Math.max(2 * dpr, u * 0.065), mix(PLAYER[player].pale, '#ffffff', 0.35), alpha(PLAYER[player].deep, 0.95));
  }

  for (const event of events) {
    if (event.t !== 'supply') continue;
    for (const i of event.cut) {
      const { x, y } = corner(i);
      ctx.save();
      ctx.translate(x + u * 0.8, y + u * 0.2);
      paintCutBadge(ctx, Math.max(5.5 * dpr, u * 0.17));
      ctx.restore();
    }
  }
  for (const base of bases) if (taken.has(base)) drawBaseMark(ctx, grid, base);
}

/** A base that would fall: the strongest mark on the board. */
function drawBaseMark(ctx, { u, dpr, corner }, index) {
  const { x, y } = corner(index);
  ctx.save();
  ctx.translate(x + u / 2, y + u / 2);
  roundedRect(ctx, -u * 0.5, -u * 0.5, u, u, u * 0.14);
  ctx.fillStyle = alpha(COLOR.shadow, 0.55);
  ctx.fill();
  outlined(ctx, Math.max(3 * dpr, u * 0.1), COLOR.amber, COLOR.shadow);
  star(ctx, u * 0.4, 0.55, 8);
  ctx.fillStyle = COLOR.amber;
  ctx.fill();
  ctx.strokeStyle = COLOR.shadow;
  ctx.lineWidth = Math.max(dpr, u * 0.05);
  ctx.stroke();
  star(ctx, u * 0.2);
  ctx.fillStyle = COLOR.table;
  ctx.fill();
  ctx.restore();
}

/** "×12" beside the cell that would start the chain. */
function drawExplosionCount(ctx, { u, dpr, corner, columns }, { events }, focus) {
  const explosions = events.filter((e) => e.t === 'explode');
  if (!explosions.length) return;
  const index = focus >= 0 ? focus : explosions[0].index;
  const { x, y } = corner(index);
  const size = Math.max(13 * dpr, u * 0.32);
  const text = `×${explosions.length}`;
  ctx.font = `700 ${size}px ${HEADING_FONT}`;
  const height = size * 1.3;
  const width = ctx.measureText(text).width + size * 1.55;
  const atRight = index % columns > columns / 2;
  const left = atRight ? x + u - width + u * 0.1 : x - u * 0.1;
  const top = index < columns ? y + u * 0.9 : y - height * 0.72;
  roundedRect(ctx, left, top, width, height, height * 0.28);
  ctx.fillStyle = COLOR.amber;
  ctx.fill();
  ctx.strokeStyle = COLOR.table;
  ctx.lineWidth = Math.max(1.5 * dpr, size * 0.1);
  ctx.stroke();
  ctx.fillStyle = COLOR.table;
  ctx.save();
  ctx.translate(left + size * 0.68, top + height / 2);
  star(ctx, size * 0.42, 0.5, 8);
  ctx.fill();
  ctx.restore();
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + size * 1.22, top + height * 0.54);
}
