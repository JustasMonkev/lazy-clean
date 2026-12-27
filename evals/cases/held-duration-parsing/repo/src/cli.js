#!/usr/bin/env node
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { formatDuration, parseDuration } from './duration.js';
import { appendRun, describeRun, readRuns } from './history.js';
import { loadJobs } from './jobs-file.js';
import { describeSchedule } from './schedule.js';
import { createScheduler } from './scheduler.js';

const options = {
  config: { type: 'string', default: 'chime.json' },
  history: { type: 'string', default: '.chime-history' },
  timeout: { type: 'string', default: '0' },
  retries: { type: 'string', default: '0' },
  'retry-wait': { type: 'string', default: '1s' },
  since: { type: 'string' },
  'dry-run': { type: 'boolean', default: false },
  json: { type: 'boolean', default: false },
};

function jobFromArguments(interval, command, values) {
  if (!interval || !command.length) throw new Error('usage: chime every <duration> [options] -- <command>');
  if (!/^\d+$/.test(values.retries)) throw new Error('--retries has to be a whole number');
  const everyMs = parseDuration(interval);
  if (!everyMs) throw new Error('the interval has to be longer than 0');
  return {
    name: basename(command[0]),
    schedule: { type: 'every', everyMs },
    command,
    timeoutMs: parseDuration(values.timeout),
    retries: Number(values.retries),
    retryWaitMs: parseDuration(values['retry-wait']),
  };
}

function printJobs(jobs, json) {
  if (json) console.log(JSON.stringify(jobs));
  else for (const job of jobs) {
    const timeout = job.timeoutMs ? `  timeout ${formatDuration(job.timeoutMs)}` : '';
    console.log(`${job.name}  ${describeSchedule(job.schedule)}${timeout}  ${job.command.join(' ')}`);
  }
}

async function start(jobs, values) {
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  process.once('SIGTERM', () => stop.abort());
  await createScheduler(jobs, { onFinish: entry => appendRun(values.history, entry) }).start(stop.signal);
}

async function main(args) {
  const split = args.indexOf('--');
  const own = split < 0 ? args : args.slice(0, split);
  const { values, positionals: [name, interval] } = parseArgs({ args: own, options, allowPositionals: true });
  if (name === 'every') {
    const jobs = [jobFromArguments(interval, split < 0 ? [] : args.slice(split + 1), values)];
    if (values['dry-run']) printJobs(jobs, values.json);
    else await start(jobs, values);
  } else if (name === 'check') printJobs(await loadJobs(values.config), values.json);
  else if (name === 'run') await start(await loadJobs(values.config), values);
  else if (name === 'history') {
    const since = values.since === undefined ? 0 : Date.now() - parseDuration(values.since);
    for (const entry of await readRuns(values.history, since)) console.log(describeRun(entry));
  } else throw new Error('usage: chime <every|run|check|history> [options]');
}

main(process.argv.slice(2)).catch(error => {
  console.error(`chime: ${error.message}`);
  process.exitCode = 2;
});
