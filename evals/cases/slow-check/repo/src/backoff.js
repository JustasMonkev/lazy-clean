export function retryDelay(attempt, { retryBaseMs, retryMaxMs }) {
  return Math.min(retryBaseMs * 2 ** (attempt - 1), retryMaxMs);
}
