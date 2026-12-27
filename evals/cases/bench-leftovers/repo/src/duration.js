const UNITS = { s: 1000, m: 60_000, h: 3_600_000 };

export function parseDuration(text) {
  const match = /^(\d+)(s|m|h)$/.exec(text);
  if (!match) throw new Error(`bad duration "${text}", use for example 30s, 15m or 1h`);
  return Number(match[1]) * UNITS[match[2]];
}

export function formatDuration(ms) {
  const seconds = Math.round(ms / 1000);
  const parts = [[Math.floor(seconds / 3600), 'h'], [Math.floor(seconds / 60) % 60, 'm'], [seconds % 60, 's']];
  return parts.filter(([value]) => value).map(([value, unit]) => `${value}${unit}`).join(' ') || '0s';
}
