/** Canvas equivalents of the colour tokens in styles/tokens.css. */
export const COLOR = Object.freeze({
  table: '#16211d',
  tableRaised: '#1f2d28',
  line: '#35463f',
  stone: '#d9d4c5',
  stoneDim: '#a9a697',
  ink: '#f1ede1',
  inkSoft: '#b4bcb2',
  amber: '#f2b13c',
  shadow: '#070c0a',
});

/** Enamel shades by owner. Index 0 is bare stone; 3 is a drawn match. */
export const PLAYER = Object.freeze([
  { main: '#cbc5b4', deep: '#8d897b', pale: '#e6e1d3' },
  { main: '#2f6fd6', deep: '#1b4390', pale: '#a9c8f7' },
  { main: '#d8452e', deep: '#8e2719', pale: '#f8b8a8' },
  { main: '#b4bcb2', deep: '#35463f', pale: '#f1ede1' },
]);

export const HEADING_FONT = '"Barlow Condensed", "Arial Narrow", sans-serif';

const channels = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

/** Blends two hex colours; `t` 0 gives `a`, 1 gives `b`. */
export function mix(a, b, t) {
  const [from, to] = [channels(a), channels(b)];
  return `#${from.map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

export function alpha(hex, opacity) {
  return `rgba(${channels(hex).join(',')},${opacity})`;
}

/** Shades of an owned tile. A tile without supply loses most of its colour. */
export function enamel(owner, supplied = true) {
  const shade = PLAYER[owner];
  if (supplied || owner === 0) return shade;
  return {
    main: mix(shade.main, '#6e746f', 0.66),
    deep: mix(shade.deep, '#3b423e', 0.66),
    pale: mix(shade.pale, '#a3a8a2', 0.7),
  };
}
