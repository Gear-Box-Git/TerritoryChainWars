import { TERRAIN } from '../../engine/index.js';
import { COLOR, PLAYER } from './theme.js';
import { hexagon, roundedRect, star } from './shapes.js';

/** Draws a small plan of a map. The size comes from CSS, or else from the canvas attributes. */
export function drawMapThumbnail(canvas, map) {
  const { width, height, terrain } = map;
  const dpr = globalThis.devicePixelRatio || 1;
  if (canvas.clientWidth) {
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round((canvas.clientHeight || canvas.clientWidth) * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const u = Math.floor(Math.min(canvas.width / (width + 0.3), canvas.height / (height + 0.3)));
  const left = Math.floor((canvas.width - u * width) / 2);
  const top = Math.floor((canvas.height - u * height) / 2);
  const last = terrain.length - 1;
  const ownerAt = (i) => {
    if ([0, 1, width, width + 1].includes(i)) return 1;
    return [0, 1, width, width + 1].includes(last - i) ? 2 : 0;
  };

  const pad = u * 0.12;
  roundedRect(ctx, left - pad, top - pad, u * width + pad * 2, u * height + pad * 2, u * 0.9);
  ctx.fillStyle = COLOR.agar;
  ctx.fill();
  const disc = (r, color) => {
    ctx.beginPath();
    ctx.arc(0, 0, u * r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  terrain.forEach((kind, i) => {
    const owner = ownerAt(i);
    const shade = PLAYER[owner];
    ctx.save();
    ctx.translate(left + ((i % width) + 0.5) * u, top + (Math.floor(i / width) + 0.5) * u);
    if (kind === TERRAIN.BLOCKED) {
      disc(0.46, '#8fa3a6');
      disc(0.34, COLOR.paper);
    } else if (owner) {
      disc(0.5, shade.main);
      if (kind !== TERRAIN.BASE) disc(0.36, shade.pale);
    } else disc(0.13, COLOR.agarDeep);
    if (kind === TERRAIN.RESOURCE) {
      roundedRect(ctx, -u * 0.31, -u * 0.31, u * 0.62, u * 0.62, u * 0.12);
      ctx.fillStyle = '#ffb01f';
      ctx.fill();
      ctx.strokeStyle = COLOR.amberDeep;
      ctx.lineWidth = Math.max(0.75, u * 0.08);
      ctx.stroke();
    } else if (kind === TERRAIN.FORTRESS) {
      hexagon(ctx, u * 0.42);
      ctx.fillStyle = COLOR.violet;
      ctx.fill();
    } else if (kind === TERRAIN.BASE) {
      star(ctx, u * 0.36);
      ctx.fillStyle = COLOR.paper;
      ctx.fill();
    }
    ctx.restore();
  });
}
