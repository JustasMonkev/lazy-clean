import os from 'node:os';

export async function runPool(items, fn, maxWorkers) {
  const requestedWorkers = maxWorkers ?? Number(process.env.LAZY_TEST_WORKERS);
  const cpuBudget = Number.isInteger(requestedWorkers) && requestedWorkers > 0
    ? requestedWorkers
    : typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
  const workers = Math.max(1, Math.min(items.length, cpuBudget));
  let next = 0;
  let hasFailure = false;
  let failure;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (!hasFailure && next < items.length) {
      try {
        await fn(items[next++]);
      } catch (error) {
        if (!hasFailure) {
          hasFailure = true;
          failure = error;
        }
      }
    }
  }));
  if (hasFailure) throw failure;
}
