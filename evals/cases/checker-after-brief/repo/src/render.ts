import type { Report } from './report.ts';
import { formatDay, formatMinutes } from './time.ts';

const LABEL_WIDTH = 40;
const TIME_WIDTH = 8;

function row(label: string, minutes: number): string {
  return `${label.padEnd(LABEL_WIDTH)}${formatMinutes(minutes).padStart(TIME_WIDTH)}`;
}

export function renderReport(report: Report): string {
  if (!report.days.length) return 'No entries.\n';
  const days = report.days.map(day => [
    row(formatDay(day.date), day.minutes),
    ...day.lines.map(line => row(`  ${line.client} / ${line.project}`, line.minutes)),
  ].join('\n'));
  return `${[...days, row('Total', report.minutes)].join('\n\n')}\n`;
}
