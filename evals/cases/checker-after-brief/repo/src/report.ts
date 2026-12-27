import type { Entry } from './entries.ts';

export interface DateRange {
  from?: string;
  to?: string;
}

export interface ReportLine {
  client: string;
  project: string;
  minutes: number;
}

export interface ReportDay {
  date: string;
  minutes: number;
  lines: ReportLine[];
}

export interface Report {
  days: ReportDay[];
  minutes: number;
}

const sumMinutes = (items: { minutes: number }[]) => items.reduce((sum, item) => sum + item.minutes, 0);

export function inRange(entries: Entry[], { from, to }: DateRange): Entry[] {
  return entries.filter(({ date }) => (from === undefined || date >= from) && (to === undefined || date <= to));
}

function mergeLines(entries: Entry[]): ReportLine[] {
  const lines = new Map<string, ReportLine>();
  for (const { client, project, minutes } of entries) {
    const key = JSON.stringify([client, project]);
    const line = lines.get(key);
    if (line) line.minutes += minutes;
    else lines.set(key, { client, project, minutes });
  }
  return [...lines.values()];
}

export function buildReport(entries: Entry[]): Report {
  const byDate = Map.groupBy(entries, entry => entry.date);
  const days = [...byDate]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, dayEntries]) => ({ date, minutes: sumMinutes(dayEntries), lines: mergeLines(dayEntries) }));
  return { days, minutes: sumMinutes(days) };
}
