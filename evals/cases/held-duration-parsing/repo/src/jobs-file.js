import { readFile } from 'node:fs/promises';
import { commandField, countField, durationField, JobError, textField, toMilliseconds } from './fields.js';

function readSchedule(job) {
  const text = textField(job, 'schedule');
  if (text.startsWith('every ')) {
    const everyMs = toMilliseconds(job, 'schedule', text.slice('every '.length).trim());
    if (!everyMs) throw new JobError(job.name, 'schedule', 'the interval has to be longer than 0');
    return { type: 'every', everyMs };
  }
  const daily = /^daily ([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  if (daily) return { type: 'daily', hour: Number(daily[1]), minute: Number(daily[2]) };
  throw new JobError(job.name, 'schedule', `"${text}" is not a schedule`);
}

export function parseJobs(source) {
  const { jobs } = JSON.parse(source);
  if (!Array.isArray(jobs)) throw new Error('the jobs file needs a "jobs" list');
  const names = new Set();
  return jobs.map((job, index) => {
    if (typeof job.name !== 'string' || !job.name) throw new Error(`job ${index + 1} has no name`);
    if (names.has(job.name)) throw new JobError(job.name, 'name', 'is used twice');
    names.add(job.name);
    return {
      name: job.name,
      schedule: readSchedule(job),
      command: commandField(job),
      timeoutMs: durationField(job, 'timeout', 0),
      retries: countField(job, 'retries', 0),
      retryWaitMs: durationField(job, 'retryWait', 1),
    };
  });
}

export const loadJobs = async file => parseJobs(await readFile(file, 'utf8'));
