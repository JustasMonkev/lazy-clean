const DAY_MS = 24 * 60 * 60 * 1000;

export function parseDay(text) {
  const [year, month, day] = text.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function monthKey(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function previousMonth(text) {
  const date = parseDay(text);
  date.setUTCDate(0);
  return monthKey(date);
}

export function daysBetween(from, to) {
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

export function isWeekend(date) {
  const day = date.getUTCDay();
  return day === 0 || day === 6;
}

export function nextWorkday(date) {
  const next = new Date(date.getTime() + DAY_MS);
  while (isWeekend(next)) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}
