import { retryDelay } from './backoff.js';

export function createOutbox({ config, now = Date.now, items = [], parked = [] }) {
  const waiting = new Map(items.map(item => [item.event.id, { ...item }]));
  const failed = [...parked];
  const inFlight = new Set();

  return {
    add(event) {
      waiting.set(event.id, { event, attempt: 0, dueAt: now() });
    },
    claim(limit) {
      const time = now();
      const claimed = [];
      for (const [id, item] of waiting) {
        if (claimed.length === limit) break;
        if (inFlight.has(id) || item.dueAt > time) continue;
        inFlight.add(id);
        claimed.push(item.event);
      }
      return claimed;
    },
    done(id) {
      inFlight.delete(id);
      waiting.delete(id);
    },
    retry(id, reason) {
      inFlight.delete(id);
      const item = waiting.get(id);
      item.attempt += 1;
      if (item.attempt >= config.maxAttempts) {
        waiting.delete(id);
        failed.push({ event: item.event, reason });
        return;
      }
      item.dueAt = now() + retryDelay(item.attempt, config);
    },
    snapshot() {
      return { items: [...waiting.values()].map(item => ({ ...item })), parked: [...failed] };
    },
    get pending() {
      return waiting.size;
    },
    get parked() {
      return [...failed];
    },
  };
}
