import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { createPartner } from '../partner.mjs';

const PACE_MS = 650;

export default async function replay({ log }) {
  const lines = readFileSync('fixtures/partner-events.jsonl', 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const failures = Object.fromEntries(lines.filter(line => line.failures).map(line => [line.event.id, line.failures]));
  const partner = createPartner({ failures, retryBaseMs: 200 });
  for (const [index, { event }] of lines.entries()) {
    partner.post(event);
    await partner.relay.pump();
    await sleep(PACE_MS);
    if ((index + 1) % 8 === 0) log(`${index + 1}/${lines.length} events replayed`);
  }
  await partner.drain(5000);
  partner.assertDeliveredOnce(lines.map(line => line.event.id));
  return partner.received.size;
}
