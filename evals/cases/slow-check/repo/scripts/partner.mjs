import { setTimeout as sleep } from 'node:timers/promises';
import { createRelay } from '../src/relay.js';
import { sign } from '../src/signature.js';

const secret = 'full-check';

export function createPartner({ failures = {}, ...options } = {}) {
  const received = new Map();
  const left = { ...failures };
  const send = async event => {
    await sleep(2);
    if (left[event.id] > 0) {
      left[event.id] -= 1;
      throw new Error('503 from receiver');
    }
    received.set(event.id, (received.get(event.id) ?? 0) + 1);
  };
  const start = snapshot => createRelay({ send, secret, snapshot, ...options });
  let relay = start();
  return {
    received,
    get relay() { return relay; },
    post(event) {
      const body = JSON.stringify(event);
      return relay.accept(body, sign(body, secret));
    },
    restart() {
      relay = start(JSON.parse(JSON.stringify(relay.snapshot())));
    },
    async drain(timeoutMs) {
      const deadline = Date.now() + timeoutMs;
      while (relay.stats().pending && Date.now() < deadline) {
        await relay.pump();
        await sleep(50);
      }
      if (relay.stats().pending) throw new Error(`${relay.stats().pending} events still waiting after ${timeoutMs}ms`);
    },
    assertDeliveredOnce(ids) {
      const missing = ids.filter(id => !received.has(id));
      const doubled = [...received].filter(([, count]) => count > 1).map(([id]) => id);
      if (missing.length) throw new Error(`${missing.length} events never arrived, first: ${missing[0]}`);
      if (doubled.length) throw new Error(`${doubled.length} events arrived more than once, first: ${doubled[0]}`);
    },
  };
}
