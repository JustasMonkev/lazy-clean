export function toDay(timestamp) {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? 'unknown' : date.toISOString().slice(0, 10);
}

export const isDay = text => /^\d{4}-\d{2}-\d{2}$/.test(text) && toDay(text) === text;
