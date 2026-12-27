import { padZero } from './util.js';

export function toDay(timestamp) {
  const date = new Date(timestamp);
  const month = padZero(date.getUTCMonth() + 1);
  const day = padZero(date.getUTCDate());
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

export function isDay(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  return toDay(Date.UTC(year, month - 1, day)) === text;
}
