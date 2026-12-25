import { COLOR, PLAYER, alpha, mix } from './theme.js';
import { roundedRect } from './shapes.js';

/**
 * The tray that holds the tiles, with an inlaid line around it in the colour of
 * the player whose turn it is.
 *
 * @typedef {{x: number, y: number, width: number, height: number, rim: number}} Tray
 */

/** @param {Tray} tray The well of the tray; the rim lies outside it. */
export function paintTray(ctx, { x, y, width, height, rim }) {
  const box = (grow, radius) => roundedRect(ctx, x - grow, y - grow, width + grow * 2, height + grow * 2, radius);
  const wood = ctx.createLinearGradient(x, y - rim, x, y + height + rim);
  wood.addColorStop(0, mix(COLOR.tableRaised, COLOR.line, 0.75));
  wood.addColorStop(1, mix(COLOR.tableRaised, COLOR.shadow, 0.25));
  ctx.save();
  ctx.shadowColor = alpha(COLOR.shadow, 0.8);
  ctx.shadowBlur = rim * 0.5;
  ctx.shadowOffsetY = rim * 0.12;
  box(rim, rim);
  ctx.fillStyle = wood;
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = Math.max(1, rim * 0.07);
  box(rim * 0.95, rim * 0.95);
  ctx.strokeStyle = alpha(COLOR.ink, 0.13);
  ctx.stroke();

  box(rim * 0.12, rim * 0.3);
  ctx.fillStyle = '#0b120f';
  ctx.fill();
  ctx.strokeStyle = alpha(COLOR.shadow, 0.9);
  ctx.stroke();
}

/**
 * The inlaid line. `progress` below 1 draws it still growing from the player's
 * own corner, both ways around the board.
 */
export function paintInlay(ctx, { x, y, width, height, rim }, player, progress = 1) {
  const off = rim * 0.55;
  const [left, top, right, bottom] = [x - off, y - off, x + width + off, y + height + off];
  const [w, h] = [right - left, bottom - top];
  const reach = (w + h) * progress;
  const flip = player === 2 ? -1 : 1;
  const [cx, cy] = player === 2 ? [right, bottom] : [left, top];
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx + flip * Math.max(0, Math.min(w, reach)), cy);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx, cy + flip * Math.min(h, reach));
  if (reach > w) {
    ctx.moveTo(cx + flip * w, cy);
    ctx.lineTo(cx + flip * w, cy + flip * (reach - w));
  }
  if (reach > h) {
    ctx.moveTo(cx, cy + flip * h);
    ctx.lineTo(cx + flip * (reach - h), cy + flip * h);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = COLOR.shadow;
  ctx.lineWidth = rim * 0.42;
  ctx.stroke();
  ctx.strokeStyle = mix(PLAYER[player].main, PLAYER[player].pale, 0.18);
  ctx.lineWidth = rim * 0.24;
  ctx.stroke();
  ctx.restore();
}
