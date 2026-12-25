/** Paths and icons. Each one is drawn around (0, 0) with a radius of about `r`. */

export function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export function polygon(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

export function hexagon(ctx, r) {
  polygon(ctx, Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3 - Math.PI / 2;
    return [Math.cos(a) * r * 0.92, Math.sin(a) * r];
  }));
}

export function star(ctx, r, inner = 0.46, points = 5) {
  polygon(ctx, Array.from({ length: points * 2 }, (_, i) => {
    const a = (i * Math.PI) / points - Math.PI / 2;
    const d = i % 2 ? r * inner : r;
    return [Math.cos(a) * d, Math.sin(a) * d];
  }));
}

/** A chess rook, for fortress terrain. */
export function rook(ctx, r) {
  polygon(ctx, [
    [-0.8, -0.95], [-0.42, -0.95], [-0.42, -0.62], [-0.19, -0.62], [-0.19, -0.95],
    [0.19, -0.95], [0.19, -0.62], [0.42, -0.62], [0.42, -0.95], [0.8, -0.95],
    [0.8, -0.28], [0.5, -0.06], [0.58, 0.5], [0.88, 0.62], [0.88, 0.95],
    [-0.88, 0.95], [-0.88, 0.62], [-0.58, 0.5], [-0.5, -0.06], [-0.8, -0.28],
  ].map(([x, y]) => [x * r, y * r]));
}

function plus(ctx, r) {
  const a = r * 0.26;
  polygon(ctx, [
    [-a, -r], [a, -r], [a, -a], [r, -a], [r, a], [a, a],
    [a, r], [-a, r], [-a, a], [-r, a], [-r, -a], [-a, -a],
  ]);
  ctx.fill();
}

function bolt(ctx, r) {
  polygon(ctx, [[0.3, -1.05], [-0.68, 0.18], [-0.06, 0.18], [-0.3, 1.05], [0.68, -0.22], [0.06, -0.22]]
    .map(([x, y]) => [x * r, y * r]));
  ctx.fill();
}

function shield(ctx, r) {
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.85, -r * 0.66);
  ctx.bezierCurveTo(r * 0.85, r * 0.2, r * 0.55, r * 0.72, 0, r);
  ctx.bezierCurveTo(-r * 0.55, r * 0.72, -r * 0.85, r * 0.2, -r * 0.85, -r * 0.66);
  ctx.closePath();
  ctx.fill();
}

function swords(ctx, r) {
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.rotate((side * Math.PI) / 4);
    polygon(ctx, [
      [0, -1.2], [0.2, -0.95], [0.2, 0.32], [0.5, 0.32], [0.5, 0.58], [0.17, 0.58],
      [0.17, 1.1], [-0.17, 1.1], [-0.17, 0.58], [-0.5, 0.58], [-0.5, 0.32], [-0.2, 0.32], [-0.2, -0.95],
    ].map(([x, y]) => [x * r, y * r]));
    ctx.fill();
    ctx.restore();
  }
}

/** Icon of each action type, filled with the current fill style. */
export const ACTION_ICON = { expand: plus, charge: bolt, fortify: shield, attack: swords };

/** Two halves of a chain link, pulled apart. */
export function brokenLink(ctx, r) {
  ctx.save();
  ctx.rotate(-Math.PI / 4);
  ctx.lineWidth = r * 0.36;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * r * 0.3, -r * 0.42);
    ctx.lineTo(side * r * 0.62, -r * 0.42);
    ctx.arc(side * r * 0.62, 0, r * 0.42, -Math.PI / 2, Math.PI / 2, side < 0);
    ctx.lineTo(side * r * 0.3, r * 0.42);
    ctx.stroke();
  }
  ctx.restore();
}
