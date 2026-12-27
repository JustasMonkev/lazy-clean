import { setTimeout as delay } from 'node:timers/promises';

const LONGEST_TIMER = 2 ** 31 - 1;

export const systemClock = {
  now: () => Date.now(),
  async sleep(ms, signal) {
    const end = Date.now() + ms;
    for (let left = ms; left > 0; left = end - Date.now()) {
      await delay(Math.min(left, LONGEST_TIMER), undefined, { signal });
    }
  },
};
