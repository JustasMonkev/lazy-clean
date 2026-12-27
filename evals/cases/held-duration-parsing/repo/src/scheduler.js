import { systemClock } from './clock.js';
import { runCommand } from './command.js';
import { nextRun } from './schedule.js';

export function createScheduler(jobs, { clock = systemClock, run = runCommand, onFinish = () => {} } = {}) {
  async function attempt(job, signal) {
    let result;
    for (let tries = 0; tries <= job.retries; tries += 1) {
      if (tries) await clock.sleep(job.retryWaitMs, signal);
      result = await run(job.command, { timeoutMs: job.timeoutMs, signal });
      if (result.ok) break;
    }
    return result;
  }

  async function loop(job, signal) {
    let due = clock.now();
    while (!signal.aborted) {
      due = nextRun(job.schedule, due);
      if (due < clock.now()) due = nextRun(job.schedule, clock.now());
      await clock.sleep(due - clock.now(), signal);
      const startedAt = clock.now();
      const result = await attempt(job, signal);
      await onFinish({ job: job.name, startedAt, tookMs: clock.now() - startedAt, ...result });
    }
  }

  return {
    async start(signal) {
      try {
        await Promise.all(jobs.map(job => loop(job, signal)));
      } catch (error) {
        if (!signal.aborted) throw error;
      }
    },
  };
}
