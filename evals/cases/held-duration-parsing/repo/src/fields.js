import { UNITS } from './duration.js';

export class JobError extends Error {
  constructor(job, key, problem) {
    super(`${job}.${key}: ${problem}`);
    this.name = 'JobError';
  }
}

export function textField(job, key) {
  const value = job[key];
  if (typeof value !== 'string' || !value.trim()) throw new JobError(job.name, key, 'has to be a text');
  return value.trim();
}

export function countField(job, key, fallback) {
  const value = job[key] ?? fallback;
  if (!Number.isInteger(value) || value < 0) throw new JobError(job.name, key, 'has to be a whole number');
  return value;
}

export function commandField(job) {
  const { command } = job;
  if (!Array.isArray(command) || !command.length || !command.every(part => typeof part === 'string')) {
    throw new JobError(job.name, 'command', 'has to be a list of texts');
  }
  return command;
}

export function toMilliseconds(job, key, value) {
  const amount = typeof value === 'number' ? value : Number.parseInt(value, 10);
  const unit = /[a-z]+$/.exec(value)?.[0] ?? 's';
  if (!(amount >= 0) || !Object.hasOwn(UNITS, unit)) throw new JobError(job.name, key, `"${value}" is not a duration`);
  return amount * UNITS[unit];
}

export function durationField(job, key, fallback) {
  return toMilliseconds(job, key, job[key] ?? fallback);
}
