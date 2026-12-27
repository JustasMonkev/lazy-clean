export const defaults = Object.freeze({
  dedupeWindowMs: 10 * 60 * 1000,
  maxAttempts: 5,
  retryBaseMs: 500,
  retryMaxMs: 60_000,
  batchSize: 50,
});

export function readConfig(options = {}) {
  const config = { ...defaults };
  for (const key of Object.keys(defaults)) {
    if (options[key] === undefined) continue;
    if (!Number.isInteger(options[key]) || options[key] <= 0) throw new RangeError(`${key} must be a positive integer`);
    config[key] = options[key];
  }
  return config;
}
