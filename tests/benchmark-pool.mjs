import os from 'node:os';

export function workerBudget(requestedWorkers = Number(process.env.LAZY_TEST_WORKERS)) {
  if (Number.isInteger(requestedWorkers) && requestedWorkers > 0) return requestedWorkers;
  return typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
}

export async function runPool(items, fn, maxWorkers) {
  const workers = Math.max(1, Math.min(items.length, workerBudget(maxWorkers)));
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
