import { COLOR, HEADING_FONT, PLAYER, alpha } from './theme.js';
import { roundedRect } from './shapes.js';

const MOST_DROPLETS = 320;
const MOST_FLIGHTS = 260;
/** The same tile may not glow again sooner than this, so nothing ever flickers. */
const GLOW_REST = 420;

export const easeOut = (t) => 1 - (1 - t) ** 3;
export const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** Short-lived drawing on top of the cells. Positions are canvas pixels. */
export class Effects {
  #items = [];
  #droplets = [];
  #flights = 0;
  #glows = new Map();
  #tally = null;
  #shake = { start: 0, strength: 0 };

  /** @param {import('./sprites.js').Sprites} sprites */
  constructor(sprites) {
    this.sprites = sprites;
  }

  get active() {
    return this.#items.length > 0 || this.#droplets.length > 0 || this.#tally !== null;
  }

  clear() {
    this.#items = [];
    this.#droplets = [];
    this.#flights = 0;
    this.#glows.clear();
    this.#tally = null;
    this.#shake.strength = 0;
  }

  #add(start, length, draw, done) {
    this.#items.push({ start, length, draw, done });
  }

  /** A daughter cell that squeezes out of one cell into the next. */
  flight(now, from, to, { u, player, length }) {
    if (this.#flights >= MOST_FLIGHTS) return;
    this.#flights += 1;
    const { main, deep, pale } = PLAYER[player];
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    this.#add(now, Math.max(110, length), (ctx, t) => {
      const p = easeInOut(t);
      const [x, y] = [from.x + (to.x - from.x) * p, from.y + (to.y - from.y) * p];
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = pale;
      ctx.lineWidth = u * 0.3 * (1 - t);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      const stretch = Math.sin(p * Math.PI);
      ctx.beginPath();
      ctx.ellipse(x, y, u * (0.17 + 0.07 * stretch), u * (0.17 - 0.03 * stretch), angle, 0, Math.PI * 2);
      ctx.fillStyle = pale;
      ctx.fill();
      ctx.strokeStyle = main;
      ctx.lineWidth = u * 0.045;
      ctx.stroke();
      ctx.fillStyle = deep;
      ctx.beginPath();
      ctx.arc(x, y, u * 0.075, 0, Math.PI * 2);
      ctx.fill();
    }, () => { this.#flights -= 1; });
  }

  /** An orb placed from above by a player. */
  drop(now, to, { u, look, length }) {
    const r = u * 0.115;
    this.#add(now, length, (ctx, t) => {
      const p = t * t;
      ctx.globalAlpha = Math.min(1, t * 3);
      this.sprites.bead(ctx, look, r, to.x, to.y - (1 - p) * u * 0.7, 1.7 - 0.7 * p);
    });
  }

  ring(now, at, { u, color, reach = 1, length = 380, width = 0.07, opacity = 0.8 }) {
    this.#add(now, length, (ctx, t) => {
      const p = easeOut(t);
      ctx.globalAlpha = opacity * (1 - t) ** 1.4;
      ctx.lineWidth = Math.max(1, u * width * (1 - p * 0.7));
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.arc(at.x, at.y, u * (0.2 + reach * p), 0, Math.PI * 2);
      ctx.stroke();
    });
  }

  /** Soft light under an explosion. It rises and fades without a flash. */
  glow(now, key, at, { u, color, opacity = 0.7, reach = 1, length = 420 }) {
    if (now - (this.#glows.get(key) ?? -Infinity) < GLOW_REST) return;
    this.#glows.set(key, now);
    this.#add(now, length, (ctx, t) => {
      const r = u * reach;
      const light = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, r);
      light.addColorStop(0, alpha(color, 0.95));
      light.addColorStop(0.45, alpha(color, 0.75));
      light.addColorStop(1, alpha(color, 0));
      ctx.globalAlpha = opacity * Math.min(1, t * 6) * (1 - t);
      ctx.fillStyle = light;
      ctx.fillRect(at.x - r, at.y - r, r * 2, r * 2);
    });
  }

  /** Droplets thrown out of a burst cell. They slow down in the agar and dry up. */
  droplets(now, at, { u, colors, count, speed = 1 }) {
    const room = Math.min(count, MOST_DROPLETS - this.#droplets.length);
    for (let i = 0; i < room; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const reach = u * (0.35 + Math.random() * 0.75) * speed;
      this.#droplets.push({
        start: now,
        length: 420 + Math.random() * 360,
        x: at.x,
        y: at.y,
        dx: Math.cos(angle) * reach,
        dy: Math.sin(angle) * reach,
        size: u * (0.035 + Math.random() * 0.06),
        color: colors[i % colors.length],
      });
    }
  }

  /** The stroke of an attack, from the attacking tile across its target. */
  strike(now, from, to, { u, color }) {
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    this.#add(now, 260, (ctx, t) => {
      const head = easeOut(Math.min(1, t * 1.5));
      const tail = easeOut(Math.max(0, t * 1.5 - 0.5));
      const point = (p) => [from.x + dx * p * 1.25, from.y + dy * p * 1.25];
      ctx.lineCap = 'round';
      for (const [width, stroke] of [[0.2, alpha(color, 0.75)], [0.08, COLOR.paper]]) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = u * width;
        ctx.beginPath();
        ctx.moveTo(...point(tail));
        ctx.lineTo(...point(head));
        ctx.stroke();
      }
    });
  }

  /** A ring that closes in on a cell, for fortify and relinked supply. */
  clamp(now, at, { u, color, length = 320, from = 1.5 }) {
    this.#add(now, length, (ctx, t) => {
      const r = (u * (from + (0.86 - from) * easeOut(t))) / 2;
      ctx.globalAlpha = t < 0.6 ? t / 0.6 : (1 - t) / 0.4;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.5, u * 0.05);
      ctx.beginPath();
      ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
      ctx.stroke();
    });
  }

  shake(now, strength) {
    this.#shake = { start: now, strength: Math.max(strength, this.#shakeAt(now)) };
  }

  #shakeAt(now) {
    return this.#shake.strength * Math.max(0, 1 - (now - this.#shake.start) / 380) ** 2;
  }

  /** Offset of the board, in canvas pixels. */
  shakeOffset(now) {
    const size = this.#shakeAt(now);
    if (size < 0.2) return { x: 0, y: 0 };
    return { x: Math.sin(now * 0.055) * size, y: Math.cos(now * 0.043) * size * 0.8 };
  }

  /** The running "Chain x7" plate. */
  tally(now, count, at, { u, player, still = false }) {
    const started = this.#tally?.started ?? now;
    this.#tally = { count, at: this.#tally?.at ?? at, u, player, started, changed: now, still };
  }

  draw(ctx, now) {
    ctx.save();
    this.#drawDroplets(ctx, now);
    this.#items = this.#items.filter((item) => {
      const t = (now - item.start) / item.length;
      if (t >= 1) {
        item.done?.();
        return false;
      }
      ctx.globalAlpha = 1;
      if (t >= 0) item.draw(ctx, t);
      return true;
    });
    ctx.restore();
  }

  #drawDroplets(ctx, now) {
    this.#droplets = this.#droplets.filter((drop) => now - drop.start < drop.length);
    for (const { start, length, x, y, dx, dy, size, color } of this.#droplets) {
      const t = Math.max(0, (now - start) / length);
      const p = easeOut(t);
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x + dx * p, y + dy * p, size * (1 - t * t), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawTally(ctx, now, bounds) {
    if (!this.#tally) return;
    const { count, at, u, player, started, changed, still } = this.#tally;
    const age = now - changed;
    if (age > 1000) {
      this.#tally = null;
      return;
    }
    const size = Math.max(u * 0.42, bounds.size * 0.036) * (1 + Math.min(0.25, count / 160));
    const bump = still ? 1 : 1 + 0.12 * Math.max(0, 1 - age / 160);
    ctx.save();
    ctx.font = `700 ${size}px ${HEADING_FONT}`;
    const label = 'Chain ';
    const number = `×${count}`;
    const labelWidth = ctx.measureText(label).width;
    const width = labelWidth + ctx.measureText(number).width + size * 1.3;
    const height = size * 1.35;
    const x = Math.max(bounds.x + width / 2 + 4, Math.min(bounds.x + bounds.size - width / 2 - 4, at.x));
    const above = at.y - u * 1.5 - height / 2;
    const y = above > bounds.y ? above : at.y + u * 1.5 + height / 2;
    ctx.globalAlpha = Math.min(1, (now - started) / 120, (1000 - age) / 260);
    ctx.translate(x, y);
    ctx.scale(bump, bump);
    ctx.shadowColor = alpha(COLOR.shadow, 0.5);
    ctx.shadowBlur = size * 0.4;
    ctx.shadowOffsetY = size * 0.12;
    roundedRect(ctx, -width / 2, -height / 2, width, height, height / 2);
    ctx.fillStyle = COLOR.paper;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = PLAYER[player].main;
    ctx.lineWidth = size * 0.09;
    ctx.stroke();
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLOR.ink;
    ctx.fillText(label, -width / 2 + size * 0.65, size * 0.06);
    ctx.fillStyle = PLAYER[player].main;
    ctx.fillText(number, -width / 2 + size * 0.65 + labelWidth, size * 0.06);
    ctx.restore();
  }
}

/** Colours of the droplets of a side. */
export const dropletColors = (player) => [
  PLAYER[player].main,
  PLAYER[player].pale,
  PLAYER[player].deep,
  COLOR.paper,
];
