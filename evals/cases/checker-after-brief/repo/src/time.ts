const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/u;
const DAY_MINUTES = 24 * 60;

function clockMinutes(clock: string): number {
  const match = CLOCK.exec(clock);
  if (!match) throw new Error(`"${clock}" is not a time like 09:30`);
  return Number(match[1]) * 60 + Number(match[2]);
}

export function minutesBetween(start: string, end: string): number {
  const worked = clockMinutes(end) - clockMinutes(start);
  return worked < 0 ? worked + DAY_MINUTES : worked;
}

export function formatMinutes(minutes: number): string {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

export function formatDay(date: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}
