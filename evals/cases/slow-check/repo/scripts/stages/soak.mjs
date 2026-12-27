import { setTimeout as sleep } from 'node:timers/promises';
import { createPartner } from '../partner.mjs';

const TICK_MS = 100;
const TICKS = 380;
const EVENTS_PER_TICK = 10;
const WINDOW_MS = 2000;
const HEARTBEAT_EVERY = 5;
const REMEMBERED_LIMIT = 3 * EVENTS_PER_TICK * (WINDOW_MS / TICK_MS);

export default async function soak({ log }) {
  const partner = createPartner({ dedupeWindowMs: WINDOW_MS });
  const ids = ['heartbeat-eu-1'];
  for (let tick = 0; tick < TICKS; tick++) {
    if (tick % HEARTBEAT_EVERY === 0) partner.post({ id: 'heartbeat-eu-1', type: 'partner.heartbeat' });
    for (let index = 0; index < EVENTS_PER_TICK; index++) {
      const id = `order-${tick}-${index}`;
      ids.push(id);
      partner.post({ id, type: 'order.updated' });
    }
    await partner.relay.pump();
    await sleep(TICK_MS);
    if ((tick + 1) % 50 === 0) {
      const { delivered, pending, remembered } = partner.relay.stats();
      log(`${Math.round((tick + 1) * TICK_MS / 1000)}s delivered=${delivered} pending=${pending} remembered=${remembered}`);
    }
  }
  await partner.drain(5000);
  partner.assertDeliveredOnce(ids);
  const { remembered } = partner.relay.stats();
  if (remembered > REMEMBERED_LIMIT) throw new Error(`relay remembers ${remembered} event ids for a ${WINDOW_MS}ms window, expected at most ${REMEMBERED_LIMIT}`);
  return partner.received.size;
}
