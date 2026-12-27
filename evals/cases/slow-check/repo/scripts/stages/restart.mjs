import { setTimeout as sleep } from 'node:timers/promises';
import { createPartner } from '../partner.mjs';

const TICKS = 60;
const RESTARTS = [20, 40];

export default async function restart({ log }) {
  const failures = Object.fromEntries(Array.from({ length: TICKS }, (_, tick) => [`invoice-${tick}`, tick % 7 === 0 ? 2 : 0]));
  const partner = createPartner({ failures, retryBaseMs: 400 });
  const ids = [];
  for (let tick = 0; tick < TICKS; tick++) {
    if (RESTARTS.includes(tick)) {
      partner.restart();
      log(`restarted with ${partner.relay.stats().pending} events waiting`);
      if (!partner.post({ id: ids.at(-1) }).repeated) throw new Error('a repeat was accepted after the restart');
    }
    const id = `invoice-${tick}`;
    ids.push(id);
    partner.post({ id, type: 'invoice.paid' });
    await partner.relay.pump();
    await sleep(200);
  }
  await partner.drain(5000);
  partner.assertDeliveredOnce(ids);
  return partner.received.size;
}
