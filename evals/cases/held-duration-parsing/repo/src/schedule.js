import { formatDuration } from './duration.js';

export function nextRun(schedule, previous) {
  if (schedule.type === 'every') return previous + schedule.everyMs;
  const next = new Date(previous);
  next.setHours(schedule.hour, schedule.minute, 0, 0);
  if (next.getTime() <= previous) next.setDate(next.getDate() + 1);
  return next.getTime();
}

const twoDigits = value => String(value).padStart(2, '0');

export function describeSchedule(schedule) {
  if (schedule.type === 'every') return `every ${formatDuration(schedule.everyMs)}`;
  return `daily ${twoDigits(schedule.hour)}:${twoDigits(schedule.minute)}`;
}
