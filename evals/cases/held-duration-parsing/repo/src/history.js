import { appendFile, readFile } from 'node:fs/promises';
import { formatDuration } from './duration.js';

export const appendRun = (file, entry) => appendFile(file, `${JSON.stringify(entry)}\n`);

export async function readRuns(file, since = 0) {
  const text = await readFile(file, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  return text.split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(entry => entry.startedAt >= since);
}

export function describeRun({ job, startedAt, tookMs, ok, reason }) {
  return `${new Date(startedAt).toISOString()}  ${job}  ${formatDuration(tookMs)}  ${ok ? 'ok' : reason}`;
}
