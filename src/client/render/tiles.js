import { TERRAIN } from '../../engine/index.js';
import { COLOR, alpha, mix, tint } from './theme.js';
import { brokenLink, hexagon, polygon, rook, roundedRect, star } from './shapes.js';

/**
 * Paints one cell without its nuclei. Everything is measured in `u`, the cell
 * size in canvas pixels, with (0, 0) at the top left corner of the cell. Cells of
 * one side flow together into a colony with a single membrane around it.
 */

/** Room around the cell for shadows and flagella, as a part of the cell size. */
export const TILE_MARGIN = 0.16;

const BODY = 0.43;
const NECK = 0.6;
const MEMBRANE = 0.045;
const [NORTH, EAST, SOUTH, WEST] = [1, 2, 4, 8];

/**
 * @typedef {Object} TileLook
 * @property {string} terrain
 * @property {number} owner
 * @property {boolean} supplied
 * @property {number} fort
 * @property {number} links    Bits N1 E2 S4 W8: sides shared with a cell of the same owner.
 * @property {number} notches  Bits NE1 SE2 SW4 NW8: inner corners of the colony's border.
 * @property {number} variant  Seed for the specks in the agar.
 * @property {boolean} patterns
 */

/** @param {TileLook} look */
export function paintTile(ctx, u, look) {
  if (look.terrain === TERRAIN.BLOCKED) return paintDisc(ctx, u);
  const shade = tint(look.owner, look.supplied);
  if (look.owner) paintColony(ctx, u, look, shade);
  else paintAgar(ctx, u, look.variant);
  if (look.owner && look.patterns) paintPattern(ctx, u, look.owner, shade);
  if (look.owner && look.supplied) paintLinks(ctx, u, look.links);
  if (look.fort) paintCapsule(ctx, u, look.fort, look.supplied);
  paintTerrain(ctx, u, look, shade);
  if (look.owner && !look.supplied) {
    ctx.save();
    ctx.translate(u * 0.8, u * 0.2);
    paintCutBadge(ctx, u * 0.17);
    ctx.restore();
  }
}

function circle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

function random(seed) {
  let s = (seed + 1) * 7919;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
}

/** Free ground: a faint ring in the agar with a few specks. */
function paintAgar(ctx, u, variant) {
  const next = random(variant);
  for (let i = 0; i < 7; i += 1) {
    circle(ctx, next() * u, next() * u, u * (0.006 + next() * 0.012));
    ctx.fillStyle = alpha(next() < 0.5 ? '#ffffff' : COLOR.agarDeep, 0.5);
    ctx.fill();
  }
  circle(ctx, u / 2, u * 0.5, u * 0.39);
  ctx.fillStyle = alpha('#ffffff', 0.22);
  ctx.fill();
  ctx.strokeStyle = alpha(COLOR.agarDeep, 0.6);
  ctx.lineWidth = Math.max(1, u * 0.022);
  ctx.stroke();
}

/** The body of a colony. It runs on into neighbours of the same side. */
function paintColony(ctx, u, { links, notches }, shade) {
  const open = (side) => !(links & side);
  const over = u * 0.3;
  const body = (grow) => {
    circle(ctx, u / 2, u / 2, u * (BODY + grow));
    const half = u * (NECK / 2 + grow);
    const across = [open(WEST) ? u / 2 : -over, open(EAST) ? u / 2 : u + over];
    const down = [open(NORTH) ? u / 2 : -over, open(SOUTH) ? u / 2 : u + over];
    ctx.rect(across[0], u / 2 - half, across[1] - across[0], half * 2);
    ctx.rect(u / 2 - half, down[0], half * 2, down[1] - down[0]);
    // Four cells that meet in a corner leave no gap there.
    [[1, 0], [1, 1], [0, 1], [0, 0]].forEach(([right, low], i) => {
      const [a, b] = [1 << i, 1 << ((i + 1) % 4)];
      if (!(links & a) || !(links & b) || notches & (1 << i)) return;
      ctx.rect(right ? u / 2 : -over, low ? u / 2 : -over, u / 2 + over, u / 2 + over);
    });
  };
  const room = u * TILE_MARGIN;
  const left = open(WEST) ? -room : 0;
  const top = open(NORTH) ? -room : 0;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, (open(EAST) ? u + room : u) - left, (open(SOUTH) ? u + room : u) - top);
  ctx.clip();
  ctx.save();
  ctx.shadowColor = alpha(shade.deep, 0.35);
  ctx.shadowBlur = u * 0.1;
  ctx.shadowOffsetY = u * 0.05;
  body(MEMBRANE);
  ctx.fillStyle = shade.main;
  ctx.fill();
  ctx.restore();
  body(-0.015);
  ctx.fillStyle = shade.pale;
  ctx.fill();
  ctx.restore();

  const light = ctx.createRadialGradient(u * 0.38, u * 0.34, 0, u * 0.38, u * 0.34, u * 0.42);
  light.addColorStop(0, alpha('#ffffff', 0.6));
  light.addColorStop(0.65, alpha('#ffffff', 0.08));
  light.addColorStop(1, alpha('#ffffff', 0));
  ctx.fillStyle = light;
  circle(ctx, u / 2, u / 2, u * 0.4);
  ctx.fill();
}

/** Colour-blind marks: Blue's cells carry a ring, Red's a diamond. */
function paintPattern(ctx, u, owner, shade) {
  const c = u * 0.5;
  const y = u * 0.5;
  const path = (grow) => {
    if (owner === 1) {
      ctx.beginPath();
      ctx.arc(c, y, u * (0.36 + grow), 0, Math.PI * 2);
    } else {
      const r = u * (0.4 + grow);
      polygon(ctx, [[c, y - r], [c + r, y], [c, y + r], [c - r, y]]);
    }
  };
  path(0);
  ctx.fillStyle = alpha(shade.main, 0.4);
  ctx.fill();
  ctx.strokeStyle = shade.deep;
  ctx.lineWidth = Math.max(1.5, u * 0.035);
  ctx.stroke();
}

/** Pale threads between supplied cells. Each cell draws its own half. */
function paintLinks(ctx, u, links) {
  const long = u * 0.11;
  const wide = u * 0.075;
  ctx.fillStyle = alpha('#ffffff', 0.75);
  if (links & NORTH) ctx.fillRect(u * 0.5 - wide / 2, 0, wide, long);
  if (links & SOUTH) ctx.fillRect(u * 0.5 - wide / 2, u - long, wide, long);
  if (links & WEST) ctx.fillRect(0, u * 0.5 - wide / 2, long, wide);
  if (links & EAST) ctx.fillRect(u - long, u * 0.5 - wide / 2, long, wide);
}

function paintTerrain(ctx, u, { terrain, owner, supplied }, shade) {
  ctx.save();
  ctx.translate(u * 0.5, u * 0.5);
  if (terrain === TERRAIN.RESOURCE) paintSugar(ctx, u * 0.15, supplied || !owner);
  if (terrain === TERRAIN.FORTRESS) {
    ctx.lineJoin = 'round';
    hexagon(ctx, u * 0.185);
    ctx.fillStyle = COLOR.violet;
    ctx.fill();
    rook(ctx, u * 0.095);
    ctx.fillStyle = COLOR.paper;
    ctx.fill();
  }
  if (terrain === TERRAIN.BASE) paintMother(ctx, u, shade);
  ctx.restore();
}

/** Sugar crystals: food for the colony. */
function paintSugar(ctx, r, bright) {
  const tone = (hex) => (bright ? hex : mix(hex, '#a9aca4', 0.6));
  const side = r * 0.92;
  for (const [x, y, turn, color] of [[-0.55, -0.35, 0.2, '#ffd766'], [0.5, -0.5, -0.25, '#ffb01f'], [-0.35, 0.6, -0.15, '#ffb01f'], [0.6, 0.5, 0.3, '#ffd766'], [0.05, 0, 0.05, '#ffe9a3']]) {
    ctx.save();
    ctx.translate(x * r, y * r);
    ctx.rotate(turn);
    roundedRect(ctx, -side / 2, -side / 2, side, side, side * 0.18);
    ctx.fillStyle = tone(color);
    ctx.fill();
    ctx.strokeStyle = tone('#a86400');
    ctx.lineWidth = Math.max(0.75, r * 0.13);
    ctx.stroke();
    ctx.restore();
  }
}

/** The mother cell of a base: flagella, a pale body and a star in its nucleus. */
function paintMother(ctx, u, shade) {
  ctx.strokeStyle = shade.main;
  ctx.lineWidth = u * 0.04;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 14; i += 1) {
    const at = (turn, d) => [Math.cos((i * Math.PI) / 7 + turn) * u * d, Math.sin((i * Math.PI) / 7 + turn) * u * d];
    ctx.moveTo(...at(0, 0.43));
    ctx.quadraticCurveTo(...at(0.22, 0.52), ...at(0, 0.6));
  }
  ctx.stroke();
  circle(ctx, 0, 0, u * 0.43);
  ctx.fillStyle = COLOR.paper;
  ctx.fill();
  ctx.strokeStyle = shade.main;
  ctx.lineWidth = u * 0.065;
  ctx.stroke();
  circle(ctx, 0, 0, u * 0.165);
  ctx.fillStyle = shade.main;
  ctx.fill();
  star(ctx, u * 0.125);
  ctx.fillStyle = COLOR.paper;
  ctx.fill();
}

/** Fortification: a tough violet capsule around the cell, double at level 2. */
function paintCapsule(ctx, u, level, supplied) {
  const color = supplied ? COLOR.violet : mix(COLOR.violet, '#8b9694', 0.5);
  for (let i = 0; i < level; i += 1) {
    circle(ctx, u / 2, u / 2, u * (0.425 - i * 0.085));
    ctx.strokeStyle = alpha('#ffffff', 0.85);
    ctx.lineWidth = u * 0.075;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = u * 0.045;
    ctx.stroke();
  }
}

/** Blocked ground: an antibiotic disc. Nothing grows in the clear zone around it. */
function paintDisc(ctx, u) {
  const c = u / 2;
  circle(ctx, c, c, u * 0.49);
  ctx.fillStyle = alpha('#ffffff', 0.6);
  ctx.fill();
  ctx.save();
  ctx.shadowColor = alpha(COLOR.shadow, 0.45);
  ctx.shadowBlur = u * 0.08;
  ctx.shadowOffsetY = u * 0.045;
  circle(ctx, c, c, u * 0.35);
  ctx.fillStyle = '#f4f6f7';
  ctx.fill();
  ctx.restore();
  circle(ctx, c, c, u * 0.28);
  ctx.strokeStyle = '#c3cace';
  ctx.lineWidth = Math.max(1, u * 0.025);
  ctx.stroke();
  const arm = u * 0.12;
  ctx.beginPath();
  ctx.moveTo(c - arm, c - arm);
  ctx.lineTo(c + arm, c + arm);
  ctx.moveTo(c + arm, c - arm);
  ctx.lineTo(c - arm, c + arm);
  ctx.strokeStyle = '#6d7880';
  ctx.lineWidth = u * 0.07;
  ctx.lineCap = 'round';
  ctx.stroke();
}

/** Marks a cell that has lost its link to base. Drawn around (0, 0). */
export function paintCutBadge(ctx, r) {
  ctx.save();
  ctx.shadowColor = alpha(COLOR.shadow, 0.5);
  ctx.shadowBlur = r * 0.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = COLOR.paper;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = COLOR.ink;
  ctx.lineWidth = Math.max(1, r * 0.13);
  ctx.stroke();
  brokenLink(ctx, r * 0.58);
  ctx.restore();
}

/** One unit of energy: a nucleus with a bright spot. */
export function paintBead(ctx, r, { core, edge }) {
  circle(ctx, 0, 0, r * 1.02);
  ctx.fillStyle = edge;
  ctx.fill();
  circle(ctx, 0, 0, r * 0.82);
  ctx.fillStyle = core;
  ctx.fill();
  circle(ctx, -r * 0.27, -r * 0.3, r * 0.24);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fill();
}

/** Room for one more nucleus. */
export function paintSocket(ctx, r, owner, supplied) {
  const shade = tint(owner, supplied);
  circle(ctx, 0, 0, r * 0.56);
  ctx.fillStyle = alpha('#ffffff', owner ? 0.45 : 0.3);
  ctx.fill();
  ctx.strokeStyle = owner ? shade.main : alpha(COLOR.agarDeep, 0.85);
  ctx.lineWidth = Math.max(1, r * 0.2);
  ctx.stroke();
}

export const BEAD_LOOK = {
  1: { core: '#0c3f78', edge: '#e6f4fd' },
  2: { core: '#7a1030', edge: '#ffe9eb' },
  hot: { core: '#ffc02e', edge: '#8a4b00' },
  cut: { core: '#66716f', edge: '#eef0ee' },
};
export const beadLook = (owner, supplied, hot) => (hot ? 'hot' : owner && !supplied ? 'cut' : owner || 1);
