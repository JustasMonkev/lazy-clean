export const UNITS = { w: 604_800_000, d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000, ms: 1 };

export function parseDuration(text) {
  if (/^\d+$/.test(text)) return Number(text) * UNITS.s;
  const match = /(\d+) ?(ms|s|m|h|d|w)/.exec(text);
  if (!match) throw new RangeError(`"${text}" is not a duration, use for example 45s, 10m or 2h`);
  return Number(match[1]) * UNITS[match[2]];
}

export function formatDuration(ms) {
  let rest = Math.round(ms);
  let text = '';
  for (const [unit, size] of Object.entries(UNITS)) {
    const amount = Math.floor(rest / size);
    if (amount) text += `${amount}${unit}`;
    rest -= amount * size;
  }
  return text || '0';
}
