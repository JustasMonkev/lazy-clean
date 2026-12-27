import { isDay, toMinutes } from './dates.js';

const LINE = /^(\S+)\s+(\d{2}:\d{2})-(\d{2}:\d{2})\s+(\S+)(?:\s+(.*))?$/;

function parseLine(line, number) {
  const match = LINE.exec(line);
  if (!match || !isDay(match[1])) throw new SyntaxError(`Line ${number}: cannot read "${line}"`);
  const [, day, start, end, project, note = ''] = match;
  const minutes = toMinutes(end) - toMinutes(start);
  if (toMinutes(end) === null || toMinutes(start) === null || minutes <= 0) {
    throw new SyntaxError(`Line ${number}: ${start}-${end} is not a valid range`);
  }
  return { day, start, end, project, note, minutes };
}

export function parseLog(text) {
  const entries = [];
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (line && !line.startsWith('#')) entries.push(parseLine(line, index + 1));
  }
  return entries.sort((a, b) => `${a.day}${a.start}`.localeCompare(`${b.day}${b.start}`));
}

export const inRange = (entries, first = '', last = '9999-12-31') => entries
  .filter(entry => entry.day >= first && entry.day <= last);
