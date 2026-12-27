import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StockClient } from '../src/client.ts';
import { findShortages, reorder } from '../src/reorder.ts';

const minimums = [
  { sku: 'TAPE', keep: 10, orderSize: 40 },
  { sku: 'BOX', keep: 10, orderSize: 60 },
  { sku: 'LABEL', keep: 10, orderSize: 80 },
];

function shelf(amounts: Record<string, number>) {
  const ordered: string[] = [];
  const client: StockClient = {
    item: async sku => ({ sku, name: sku.toLowerCase(), amount: amounts[sku] }),
    itemsBelow: async () => [],
    order: async (sku, amount) => {
      ordered.push(`${sku} x ${amount}`);
      return { id: `O-${ordered.length}`, sku, amount };
    },
  };
  return { client, ordered };
}

test('finds items below their minimum', async () => {
  const { client } = shelf({ TAPE: 9, BOX: 10, LABEL: 0 });
  assert.deepEqual((await findShortages(client, minimums)).map(({ sku }) => sku), ['TAPE', 'LABEL']);
});

test('orders the full order size', async () => {
  const { client, ordered } = shelf({ TAPE: 9, BOX: 10, LABEL: 0 });
  const orders = await reorder(client, minimums);
  assert.deepEqual(ordered, ['TAPE x 40', 'LABEL x 80']);
  assert.deepEqual(orders.map(({ id }) => id), ['O-1', 'O-2']);
});
