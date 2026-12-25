import { TERRAIN } from '../../engine/index.js';
import { COLOR, alpha, enamel, mix } from './theme.js';
import { brokenLink, hexagon, polygon, rook, roundedRect, star } from './shapes.js';

/**
 * Paints one tile without its orbs. Everything is measured in `u`, the cell
 * size in canvas pixels, with (0, 0) at the top left corner of the cell.
 */

/** Room around the cell for shadows, as a part of the cell size. */
export const TILE_MARGIN = 0.16;

const GAP = 0.03;
const RADIUS = 0.13;
const THICKNESS = 0.055;
const [NORTH, EAST, SOUTH, WEST] = [1, 2, 4, 8];

/**
 * @typedef {Object} TileLook
 * @property {string} terrain
 * @property {number} owner
 * @property {boolean} supplied
 * @property {number} fort
 * @property {number} links    Bits N1 E2 S4 W8: sides shared with a tile of the same owner.
 * @property {number} notches  Bits NE1 SE2 SW4 NW8: inner corners of the territory's border.
 * @property {number} variant  Seed for grain and rock shapes.
 * @property {boolean} patterns
 */

/** @param {TileLook} look */
export function paintTile(ctx, u, look) {
  if (look.terrain === TERRAIN.BLOCKED) return paintRock(ctx, u, look.variant);
  const shade = enamel(look.owner, look.supplied);
  if (look.owner) paintRegion(ctx, u, look, shade);
  else paintSlab(ctx, u, shade);
  paintFace(ctx, u, look, shade);
  if (look.owner && look.patterns) paintPattern(ctx, u, look.owner, shade);
  if (look.owner && !look.supplied) paintHatch(ctx, u);
  if (look.owner && look.supplied) paintLinks(ctx, u, look.links, shade);
  paintTerrain(ctx, u, look, shade);
  if (look.fort) paintRampart(ctx, u, look.fort, look.supplied);
  if (look.owner && !look.supplied) {
    ctx.save();
    ctx.translate(u * 0.8, u * 0.2);
    paintCutBadge(ctx, u * 0.19);
    ctx.restore();
  }
}

function random(seed) {
  let s = (seed + 1) * 7919;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
}

/** A loose stone tile: soft shadow and a visible lower edge. */
function paintSlab(ctx, u, shade) {
  const size = u * (1 - GAP * 2);
  ctx.save();
  ctx.shadowColor = alpha(COLOR.shadow, 0.75);
  ctx.shadowBlur = u * 0.09;
  ctx.shadowOffsetY = u * 0.05;
  ctx.fillStyle = shade.deep;
  roundedRect(ctx, u * GAP, u * GAP, size, size, u * RADIUS);
  ctx.fill();
  ctx.restore();
}

/** The base plate of owned ground. It runs on under neighbours of the same side. */
function paintRegion(ctx, u, { links, notches }, shade) {
  const open = (side) => !(links & side);
  const inset = (side) => (open(side) ? u * GAP : 0);
  const [n, e, s, w] = [NORTH, EAST, SOUTH, WEST].map(inset);
  const corner = (a, b) => (open(a) && open(b) ? u * RADIUS : 0);
  const radii = [corner(NORTH, WEST), corner(NORTH, EAST), corner(SOUTH, EAST), corner(SOUTH, WEST)];
  const plate = () => roundedRect(ctx, w, n, u - w - e, u - n - s, radii);
  const room = u * TILE_MARGIN;

  ctx.save();
  ctx.beginPath();
  const left = open(WEST) ? -room : 0;
  const top = open(NORTH) ? -room : 0;
  ctx.rect(left, top, (open(EAST) ? u + room : u) - left, (open(SOUTH) ? u + room : u) - top);
  ctx.clip();
  ctx.shadowColor = alpha(COLOR.shadow, 0.8);
  ctx.shadowBlur = u * 0.1;
  ctx.shadowOffsetY = u * 0.06;
  ctx.fillStyle = shade.deep;
  plate();
  ctx.fill();
  ctx.restore();

  // A pale inlay marks the border of the territory.
  ctx.save();
  plate();
  ctx.clip();
  ctx.strokeStyle = shade.pale;
  ctx.lineWidth = u * 0.075;
  const over = u * 0.3;
  const x0 = open(WEST) ? w : -over;
  const y0 = open(NORTH) ? n : -over;
  roundedRect(ctx, x0, y0, (open(EAST) ? u - e : u + over) - x0, (open(SOUTH) ? u - s : u + over) - y0, radii);
  ctx.stroke();
  ctx.restore();

  // Where the border turns inwards, its two arms meet on this tile.
  ctx.fillStyle = shade.pale;
  [[1, 0], [1, 1], [0, 1], [0, 0]].forEach(([right, low], i) => {
    if (!(notches & (1 << i))) return;
    const box = (size) => [right ? u - size : 0, low ? u - size : 0, size, size];
    ctx.fillRect(...box(u * (GAP + 0.0375)));
    ctx.clearRect(...box(u * GAP));
  });
}

function faceRect(u, owner) {
  const inset = owner ? 0.062 : GAP;
  const lift = owner ? 0.03 : THICKNESS;
  return { x: u * inset, y: u * inset, w: u * (1 - inset * 2), h: u * (1 - inset * 2 - lift), r: u * (RADIUS - (inset - GAP)) };
}

function paintFace(ctx, u, { owner, terrain, variant }, shade) {
  const { x, y, w, h, r } = faceRect(u, owner);
  const face = () => roundedRect(ctx, x, y, w, h, r);
  const light = ctx.createLinearGradient(x, y, x + w * 0.35, y + h);
  if (owner) {
    light.addColorStop(0, mix(shade.main, '#ffffff', 0.13));
    light.addColorStop(0.5, shade.main);
    light.addColorStop(1, mix(shade.main, shade.deep, 0.42));
  } else {
    light.addColorStop(0, mix(shade.main, shade.pale, 0.55));
    light.addColorStop(1, mix(shade.main, shade.deep, 0.16));
  }
  ctx.fillStyle = light;
  face();
  ctx.fill();

  ctx.save();
  face();
  ctx.clip();
  if (!owner) paintGrain(ctx, u, variant);
  if (terrain === TERRAIN.FORTRESS) paintFlagstones(ctx, u, owner ? shade.deep : '#77725f');
  // Light catches the upper edge and leaves the lower one.
  ctx.lineWidth = u * 0.04;
  ctx.strokeStyle = alpha('#ffffff', owner ? 0.3 : 0.5);
  roundedRect(ctx, x, y + u * 0.008, w, h + u * 0.2, r);
  ctx.stroke();
  ctx.strokeStyle = alpha(owner ? shade.deep : '#6d6959', owner ? 0.55 : 0.3);
  roundedRect(ctx, x, y - u * 0.2, w, h + u * 0.2, r);
  ctx.stroke();
  ctx.restore();
}

function paintGrain(ctx, u, variant) {
  const next = random(variant);
  for (let i = 0; i < 46; i += 1) {
    ctx.fillStyle = next() < 0.5 ? alpha('#5d594b', 0.05 + next() * 0.1) : alpha('#ffffff', 0.05 + next() * 0.14);
    ctx.beginPath();
    ctx.ellipse(next() * u, next() * u, u * (0.005 + next() * 0.02), u * (0.004 + next() * 0.01), next() * 3, 0, 7);
    ctx.fill();
  }
  ctx.strokeStyle = alpha('#6b6757', 0.13);
  ctx.lineWidth = Math.max(1, u * 0.012);
  ctx.beginPath();
  const y = u * (0.2 + next() * 0.6);
  ctx.moveTo(0, y);
  ctx.bezierCurveTo(u * 0.3, y + u * (next() - 0.5) * 0.5, u * 0.6, y + u * (next() - 0.5) * 0.5, u, y + u * (next() - 0.5) * 0.4);
  ctx.stroke();
}

/** Fortress ground is paved, so it also differs in texture. */
function paintFlagstones(ctx, u, color) {
  ctx.strokeStyle = alpha(color, 0.5);
  ctx.lineWidth = Math.max(1, u * 0.022);
  ctx.beginPath();
  for (const row of [0.27, 0.5, 0.73]) {
    ctx.moveTo(0, u * row);
    ctx.lineTo(u, u * row);
  }
  [[0.33, 0, 0.27], [0.67, 0, 0.27], [0.2, 0.27, 0.5], [0.8, 0.27, 0.5], [0.2, 0.5, 0.73], [0.8, 0.5, 0.73], [0.33, 0.73, 1], [0.67, 0.73, 1]]
    .forEach(([x, from, to]) => {
      ctx.moveTo(u * x, u * from);
      ctx.lineTo(u * x, u * to);
    });
  ctx.stroke();
}

/** Colour-blind marks: Blue's tiles carry a ring, Red's a diamond. */
function paintPattern(ctx, u, owner, shade) {
  const c = u * 0.5;
  const y = u * 0.485;
  const path = (grow) => {
    if (owner === 1) {
      ctx.beginPath();
      ctx.arc(c, y, u * (0.385 + grow), 0, Math.PI * 2);
    } else {
      const r = u * (0.43 + grow);
      polygon(ctx, [[c, y - r], [c + r, y], [c, y + r], [c - r, y]]);
    }
  };
  path(0);
  ctx.fillStyle = alpha(shade.deep, 0.75);
  ctx.fill();
  ctx.strokeStyle = shade.pale;
  ctx.lineWidth = Math.max(1.5, u * 0.045);
  ctx.stroke();
}

function paintHatch(ctx, u) {
  const { x, y, w, h, r } = faceRect(u, 1);
  ctx.save();
  roundedRect(ctx, x, y, w, h, r);
  ctx.clip();
  ctx.strokeStyle = alpha('#141b18', 0.42);
  ctx.lineWidth = Math.max(1, u * 0.045);
  ctx.beginPath();
  for (let d = -1; d < 1.1; d += 0.17) {
    ctx.moveTo(u * d, u);
    ctx.lineTo(u * (d + 1), 0);
  }
  ctx.stroke();
  ctx.restore();
}

/** Rivets across each joint of the supply network. Each tile draws its own half. */
function paintLinks(ctx, u, links, shade) {
  const long = u * 0.105;
  const wide = u * 0.085;
  ctx.fillStyle = shade.pale;
  if (links & NORTH) ctx.fillRect(u * 0.5 - wide / 2, 0, wide, long);
  if (links & SOUTH) ctx.fillRect(u * 0.5 - wide / 2, u - long, wide, long);
  if (links & WEST) ctx.fillRect(0, u * 0.5 - wide / 2, long, wide);
  if (links & EAST) ctx.fillRect(u - long, u * 0.5 - wide / 2, long, wide);
}

function paintTerrain(ctx, u, { terrain, owner, supplied }, shade) {
  ctx.save();
  ctx.translate(u * 0.5, u * 0.485);
  if (terrain === TERRAIN.RESOURCE) paintGem(ctx, u * 0.165, supplied || !owner);
  if (terrain === TERRAIN.FORTRESS) {
    ctx.lineJoin = 'round';
    rook(ctx, u * 0.15);
    ctx.strokeStyle = owner ? shade.deep : '#e9e5d8';
    ctx.lineWidth = u * 0.045;
    ctx.stroke();
    ctx.fillStyle = owner ? shade.pale : '#4a4a3f';
    ctx.fill();
  }
  if (terrain === TERRAIN.BASE) paintDais(ctx, u, shade);
  ctx.restore();
}

/** An amber crystal, seen from above. */
export function paintGem(ctx, r, bright = true) {
  const tone = (hex) => (bright ? hex : mix(hex, '#7b7d74', 0.55));
  ctx.save();
  ctx.fillStyle = alpha('#2a2110', 0.75);
  hexagon(ctx, r * 1.24);
  ctx.fill();
  const point = (i, d) => {
    const a = (i * Math.PI) / 3 - Math.PI / 2;
    return [Math.cos(a) * d * 0.92, Math.sin(a) * d];
  };
  const facets = ['#f7c65e', '#dc962a', '#a96713', '#b8741a', '#eeae3f', '#ffe09a'];
  facets.forEach((color, i) => {
    polygon(ctx, [point(i, r), point(i + 1, r), point(i + 1, r * 0.5), point(i, r * 0.5)]);
    ctx.fillStyle = tone(color);
    ctx.fill();
  });
  hexagon(ctx, r * 0.54);
  ctx.fillStyle = tone('#ffd37a');
  ctx.fill();
  ctx.restore();
}

/** The round platform of a base, with a star at its centre. */
function paintDais(ctx, u, shade) {
  const disc = (r, color) => {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  disc(u * 0.4, alpha(COLOR.shadow, 0.35));
  disc(u * 0.385, shade.pale);
  disc(u * 0.36, shade.deep);
  disc(u * 0.185, shade.pale);
  star(ctx, u * 0.165);
  ctx.fillStyle = shade.deep;
  ctx.fill();
}

/** Walls of pale stone: corner bastions at level 1, a closed battlement at level 2. */
function paintRampart(ctx, u, level, supplied) {
  const stone = supplied ? '#f0ebdc' : '#b9b8ad';
  const joint = '#3a382e';
  const lo = u * 0.055;
  const hi = u - lo;
  const thick = u * 0.09;
  const blocks = [];
  const wall = (from, to) => {
    const run = to - from;
    blocks.push([from, lo, run, thick], [from, hi - thick, run, thick]);
    blocks.push([lo, from, thick, run], [hi - thick, from, thick, run]);
  };
  if (level > 1) {
    const span = hi - lo;
    for (const [a, b] of [[0.2, 0.345], [0.375, 0.485], [0.515, 0.625], [0.655, 0.8]]) wall(lo + span * a, lo + span * b);
  }
  const tower = level > 1 ? u * 0.15 : u * 0.115;
  const arm = u * 0.27;
  for (const right of [false, true]) {
    for (const low of [false, true]) {
      const box = (w, h) => blocks.push([right ? hi - w : lo, low ? hi - h : lo, w, h]);
      if (level === 1) {
        box(arm, thick);
        box(thick, arm);
      }
      box(tower, tower);
    }
  }
  const edge = Math.max(1, u * 0.022);
  ctx.fillStyle = joint;
  if (level > 1) {
    for (const [x, y, w, h] of [[lo, lo, hi - lo, thick], [lo, hi - thick, hi - lo, thick], [lo, lo, thick, hi - lo], [hi - thick, lo, thick, hi - lo]]) {
      ctx.fillRect(x, y, w, h);
    }
  }
  ctx.save();
  ctx.shadowColor = alpha(COLOR.shadow, 0.6);
  ctx.shadowBlur = u * 0.04;
  ctx.shadowOffsetY = u * 0.03;
  for (const [x, y, w, h] of blocks) ctx.fillRect(x - edge, y - edge, w + edge * 2, h + edge * 2);
  ctx.restore();
  ctx.fillStyle = mix(stone, '#7d7867', 0.4);
  for (const [x, y, w, h] of blocks) ctx.fillRect(x, y, w, h);
  ctx.fillStyle = stone;
  for (const [x, y, w, h] of blocks) ctx.fillRect(x, y, w, h - Math.max(1, u * 0.02));
}

/** Blocked ground: a pit in the board filled with broken rock. */
function paintRock(ctx, u, variant) {
  const next = random(variant + 5);
  ctx.save();
  roundedRect(ctx, u * GAP, u * GAP, u * (1 - GAP * 2), u * (1 - GAP * 2), u * RADIUS);
  ctx.fillStyle = '#0b110f';
  ctx.fill();
  ctx.clip();
  const boulders = [[0.34, 0.36, 0.24], [0.7, 0.4, 0.2], [0.5, 0.68, 0.27]];
  for (const [cx, cy, size] of boulders) {
    const turn = next() * 6;
    const rim = Array.from({ length: 7 }, (_, i) => {
      const a = turn + (i * Math.PI * 2) / 7;
      const d = size * (0.85 + next() * 0.35);
      return [u * (cx + Math.cos(a) * d), u * (cy + Math.sin(a) * d * 0.9)];
    });
    const peak = [u * (cx - size * 0.15), u * (cy - size * 0.3)];
    polygon(ctx, rim.map(([x, y]) => [x, y + u * 0.05]));
    ctx.fillStyle = alpha('#000000', 0.6);
    ctx.fill();
    rim.forEach((p, i) => {
      const q = rim[(i + 1) % rim.length];
      const facing = -((p[0] + q[0]) / 2 - peak[0]) * 0.55 - ((p[1] + q[1]) / 2 - peak[1]);
      const light = Math.max(0, Math.min(1, 0.45 + facing / (u * size * 1.8)));
      polygon(ctx, [peak, p, q]);
      ctx.fillStyle = mix('#232d29', '#76827a', light);
      ctx.fill();
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 0.7;
      ctx.stroke();
    });
  }
  ctx.restore();
}

/** Marks a tile that has lost its link to base. Drawn around (0, 0). */
export function paintCutBadge(ctx, r) {
  ctx.save();
  ctx.shadowColor = alpha(COLOR.shadow, 0.7);
  ctx.shadowBlur = r * 0.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = '#151d1a';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = COLOR.ink;
  ctx.lineWidth = Math.max(1, r * 0.13);
  ctx.stroke();
  brokenLink(ctx, r * 0.58);
  ctx.restore();
}

/** A glass bead lit from inside. */
export function paintBead(ctx, r, { core, glass, rim }) {
  const halo = ctx.createRadialGradient(0, 0, r * 0.7, 0, 0, r * 1.75);
  halo.addColorStop(0, alpha(glass, 0.5));
  halo.addColorStop(1, alpha(glass, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(-r * 1.8, -r * 1.8, r * 3.6, r * 3.6);

  const circle = (x, y, radius) => {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
  };
  circle(0, r * 0.1, r * 1.06);
  ctx.fillStyle = alpha(rim, 0.85);
  ctx.fill();
  const body = ctx.createRadialGradient(r * 0.05, r * 0.18, 0, 0, 0, r);
  body.addColorStop(0, core);
  body.addColorStop(0.45, mix(core, glass, 0.35));
  body.addColorStop(0.85, glass);
  body.addColorStop(1, mix(glass, rim, 0.55));
  circle(0, 0, r);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.32, -r * 0.45, r * 0.28, r * 0.17, -0.6, 0, Math.PI * 2);
  ctx.fill();
}

/** An empty place for a bead: a drilled dimple. */
export function paintSocket(ctx, r, owner, supplied) {
  const dark = owner ? mix(enamel(owner, supplied).deep, '#000000', 0.35) : '#8a8573';
  ctx.beginPath();
  ctx.arc(0, r * 0.12, r * 0.86, 0, Math.PI * 2);
  ctx.fillStyle = alpha('#ffffff', owner ? 0.3 : 0.6);
  ctx.fill();
  const hole = ctx.createLinearGradient(0, -r, 0, r);
  hole.addColorStop(0, mix(dark, '#000000', 0.25));
  hole.addColorStop(1, dark);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2);
  ctx.fillStyle = hole;
  ctx.fill();
}

export const BEAD_LOOK = {
  1: { core: '#ffffff', glass: '#bfe0ff', rim: '#0d2659' },
  2: { core: '#fffaf0', glass: '#ffd0bd', rim: '#571008' },
  hot: { core: '#fffbe6', glass: '#ffc24a', rim: '#6b3800' },
  cut: { core: '#e4e6e0', glass: '#b3b9b3', rim: '#1d2421' },
};
export const beadLook = (owner, supplied, hot) => (hot ? 'hot' : owner && !supplied ? 'cut' : owner || 1);
