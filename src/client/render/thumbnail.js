import { TERRAIN } from '../../engine/index.js';
import { COLOR, PLAYER, mix } from './theme.js';
import { hexagon, rook, roundedRect, star } from './shapes.js';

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
  const u = Math.floor(Math.min(canvas.width / width, canvas.height / height));
  const left = Math.floor((canvas.width - u * width) / 2);
  const top = Math.floor((canvas.height - u * height) / 2);
  const last = terrain.length - 1;
  const ownerAt = (i) => {
    if ([0, 1, width, width + 1].includes(i)) return 1;
    return [0, 1, width, width + 1].includes(last - i) ? 2 : 0;
  };

  terrain.forEach((kind, i) => {
    const owner = ownerAt(i);
    const shade = PLAYER[owner];
    const gap = Math.max(0.5, u * 0.05);
    ctx.save();
    ctx.translate(left + (i % width) * u, top + Math.floor(i / width) * u);
    roundedRect(ctx, gap, gap, u - gap * 2, u - gap * 2, u * 0.14);
    if (kind === TERRAIN.BLOCKED) {
      ctx.fillStyle = COLOR.shadow;
      ctx.fill();
      ctx.strokeStyle = COLOR.line;
      ctx.lineWidth = Math.max(1, u * 0.08);
      ctx.stroke();
    } else {
      ctx.fillStyle = owner ? shade.main : mix(shade.main, shade.deep, 0.15);
      ctx.fill();
    }
    ctx.translate(u / 2, u / 2);
    if (kind === TERRAIN.RESOURCE) {
      hexagon(ctx, u * 0.34);
      ctx.fillStyle = '#d98f1f';
      ctx.fill();
      ctx.strokeStyle = '#5b3a08';
      ctx.lineWidth = Math.max(0.75, u * 0.06);
      ctx.stroke();
    } else if (kind === TERRAIN.FORTRESS) {
      rook(ctx, u * 0.33);
      ctx.fillStyle = COLOR.tableRaised;
      ctx.fill();
    } else if (kind === TERRAIN.BASE) {
      star(ctx, u * 0.4);
      ctx.fillStyle = shade.pale;
      ctx.fill();
    }
    ctx.restore();
  });
}
