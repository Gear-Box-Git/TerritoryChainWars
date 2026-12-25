import { BEAD_LOOK, TILE_MARGIN, paintBead, paintSocket, paintTile } from './tiles.js';

const BEAD_BOX = 2;

/** Painted pieces kept as bitmaps, so a frame is only a few hundred copies. */
export class Sprites {
  #cache = new Map();
  #u = 0;

  /** @param {number} u Cell size in canvas pixels. */
  setScale(u) {
    if (u === this.#u) return;
    this.#u = u;
    this.#cache.clear();
  }

  #get(key, size, paint) {
    let sprite = this.#cache.get(key);
    if (!sprite) {
      sprite = document.createElement('canvas');
      sprite.width = sprite.height = Math.max(1, Math.ceil(size));
      paint(sprite.getContext('2d'));
      this.#cache.set(key, sprite);
    }
    return sprite;
  }

  /** Draws a tile with its cell's top left corner at (x, y). */
  tile(ctx, look, x, y) {
    const margin = Math.ceil(this.#u * TILE_MARGIN);
    const { terrain, owner, supplied, fort, links, notches, variant, patterns } = look;
    const key = `${terrain}|${owner}|${supplied}|${fort}|${links}|${notches}|${variant}|${patterns}`;
    const sprite = this.#get(key, this.#u + margin * 2, (c) => {
      c.translate(margin, margin);
      paintTile(c, this.#u, look);
    });
    ctx.drawImage(sprite, x - margin, y - margin);
  }

  #centred(ctx, key, r, x, y, scale, paint) {
    const size = Math.ceil(r * BEAD_BOX) * 2;
    const sprite = this.#get(`${key}|${r.toFixed(1)}`, size, (c) => {
      c.translate(size / 2, size / 2);
      paint(c);
    });
    const drawn = size * scale;
    ctx.drawImage(sprite, x - drawn / 2, y - drawn / 2, drawn, drawn);
  }

  /** @param {keyof BEAD_LOOK} look */
  bead(ctx, look, r, x, y, scale = 1) {
    this.#centred(ctx, `bead${look}`, r, x, y, scale, (c) => paintBead(c, r, BEAD_LOOK[look]));
  }

  socket(ctx, owner, supplied, r, x, y) {
    this.#centred(ctx, `socket${owner}${supplied}`, r, x, y, 1, (c) => paintSocket(c, r, owner, supplied));
  }
}
