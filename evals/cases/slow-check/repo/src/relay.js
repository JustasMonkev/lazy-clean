import { readConfig } from './config.js';
import { createDedupe } from './dedupe.js';
import { createMetrics } from './metrics.js';
import { createOutbox } from './outbox.js';
import { verify } from './signature.js';

export function createRelay({ send, secret, now = Date.now, snapshot = {}, ...options }) {
  const config = readConfig(options);
  const metrics = createMetrics();
  const dedupe = createDedupe({ windowMs: config.dedupeWindowMs, now, entries: snapshot.seen });
  const outbox = createOutbox({ config, now, ...snapshot.outbox });

  async function deliver(event) {
    try {
      await send(event);
    } catch (error) {
      metrics.add('retried');
      outbox.retry(event.id, error.message);
      return;
    }
    metrics.add('delivered');
    outbox.done(event.id);
  }

  return {
    accept(body, signature) {
      if (!verify(body, signature, secret)) {
        metrics.add('rejected');
        return { status: 401 };
      }
      const event = JSON.parse(body);
      if (dedupe.seen(event.id)) {
        metrics.add('repeated');
        return { status: 200, repeated: true };
      }
      outbox.add(event);
      metrics.add('accepted');
      return { status: 202 };
    },
    async pump() {
      await Promise.all(outbox.claim(config.batchSize).map(deliver));
    },
    snapshot() {
      return { seen: dedupe.entries(), outbox: outbox.snapshot() };
    },
    stats() {
      return { ...metrics.read(), pending: outbox.pending, parked: outbox.parked.length, remembered: dedupe.size };
    },
  };
}
