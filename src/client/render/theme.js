/** Canvas equivalents of the colour tokens in styles/tokens.css. */
export const COLOR = Object.freeze({
  table: '#cfe9e4',
  dish: '#ffffff',
  dishEdge: '#a7cfc8',
  agar: '#f3e6ad',
  agarPale: '#fdf7cf',
  agarDeep: '#cdb967',
  ink: '#1b3a38',
  inkSoft: '#46625f',
  paper: '#ffffff',
  amber: '#ffc02e',
  amberDeep: '#8a5200',
  violet: '#7546ab',
  shadow: '#1f5a5a',
});

/** Shades by owner: membrane, nucleus and body. Index 0 is bare agar; 3 is a drawn match. */
export const PLAYER = Object.freeze([
  { main: '#cdb967', deep: '#9a8438', pale: '#fdf7cf' },
  { main: '#1d6fb8', deep: '#0c3f78', pale: '#7cc4ea' },
  { main: '#c22f4d', deep: '#7a1030', pale: '#f79aa2' },
  { main: '#5f7c79', deep: '#2f4a47', pale: '#dcebe8' },
]);

export const HEADING_FONT = 'Comfortaa, "Trebuchet MS", sans-serif';

const channels = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

/** Blends two hex colours; `t` 0 gives `a`, 1 gives `b`. */
export function mix(a, b, t) {
  const [from, to] = [channels(a), channels(b)];
  return `#${from.map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

export function alpha(hex, opacity) {
  return `rgba(${channels(hex).join(',')},${opacity})`;
}

/** Shades of a colony cell. Without supply it starves and loses most of its colour. */
export function tint(owner, supplied = true) {
  const shade = PLAYER[owner];
  if (supplied || owner === 0) return shade;
  return {
    main: mix(shade.main, '#8b9694', 0.6),
    deep: mix(shade.deep, '#5c6664', 0.6),
    pale: mix(shade.pale, '#cfd3cc', 0.78),
  };
}
