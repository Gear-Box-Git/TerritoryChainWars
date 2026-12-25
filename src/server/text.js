/** Cleans a name that came from another PC. Returns '' when nothing usable is left. */
export function cleanName(raw, max = 20) {
  if (typeof raw !== 'string') return '';
  const text = raw
    .slice(0, 400)
    .normalize('NFC')
    // Control, invisible and direction-changing characters, and stray surrogates.
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/gu, ' ')
    // Stacks of combining marks would draw over the rest of the screen.
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
  return [...text].slice(0, max).join('').trim();
}

export const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
