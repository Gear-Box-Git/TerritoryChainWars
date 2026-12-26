import { COLOR, PLAYER, alpha } from './theme.js';
import { roundedRect } from './shapes.js';

/**
 * The glass dish with its bed of agar, and a line around it in the colour of the
 * player whose turn it is.
 *
 * @typedef {{x: number, y: number, width: number, height: number, rim: number}} Tray
 */

/** @param {Tray} tray The agar under the cells; the rim lies outside it. */
export function paintTray(ctx, { x, y, width, height, rim }) {
  const box = (grow) => roundedRect(ctx, x - grow, y - grow, width + grow * 2, height + grow * 2, rim * 1.6 + grow);
  ctx.save();
  ctx.shadowColor = alpha(COLOR.shadow, 0.35);
  ctx.shadowBlur = rim * 0.6;
  ctx.shadowOffsetY = rim * 0.15;
  box(rim);
  ctx.fillStyle = COLOR.dish;
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = Math.max(1, rim * 0.08);
  box(rim * 0.96);
  ctx.strokeStyle = COLOR.dishEdge;
  ctx.stroke();

  const size = Math.max(width, height);
  const agar = ctx.createRadialGradient(x + width * 0.4, y + height * 0.32, 0, x + width * 0.4, y + height * 0.32, size * 0.9);
  agar.addColorStop(0, COLOR.agarPale);
  agar.addColorStop(1, '#ead98f');
  box(rim * 0.16);
  ctx.fillStyle = agar;
  ctx.fill();
  ctx.strokeStyle = COLOR.agarDeep;
  ctx.stroke();
}

/**
 * The coloured line in the rim. `progress` below 1 draws it still growing from
 * the player's own corner, both ways around the board.
 */
export function paintInlay(ctx, { x, y, width, height, rim }, player, progress = 1) {
  const off = rim * 0.57;
  const [w, h] = [width + off * 2, height + off * 2];
  const r = rim * 1.6 + off;
  const reach = (w + h) * progress;
  ctx.save();
  ctx.translate(x + width / 2, y + height / 2);
  if (player === 2) ctx.rotate(Math.PI);
  ctx.strokeStyle = PLAYER[player].main;
  ctx.lineWidth = rim * 0.34;
  ctx.lineCap = 'round';
  if (progress < 1) ctx.setLineDash([Math.max(0.01, reach), (w + h) * 2]);
  const [a, b] = [w / 2, h / 2];
  const cut = r * (1 - Math.SQRT1_2);
  // Each half starts in the middle of the rounded home corner and ends in the opposite one.
  ctx.beginPath();
  ctx.moveTo(cut - a, cut - b);
  ctx.arc(r - a, r - b, r, Math.PI * 1.25, Math.PI * 1.5);
  ctx.arcTo(a, -b, a, b, r);
  ctx.arc(a - r, b - r, r, 0, Math.PI * 0.25);
  ctx.moveTo(cut - a, cut - b);
  ctx.arc(r - a, r - b, r, Math.PI * 1.25, Math.PI, true);
  ctx.arcTo(-a, b, a, b, r);
  ctx.arc(a - r, b - r, r, Math.PI * 0.5, Math.PI * 0.25, true);
  ctx.stroke();
  ctx.restore();
}
