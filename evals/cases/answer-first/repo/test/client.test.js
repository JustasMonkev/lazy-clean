import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient, RowRefused } from '../src/client.js';
import { createMemoryErp } from '../src/memory-erp.js';

test('put throws with the reason the ERP gave', async () => {
  const client = createClient(createMemoryErp());
  await assert.rejects(client.put('stock', { id: 'a', count: -1 }), error => {
    assert.ok(error instanceof RowRefused);
    assert.equal(error.reason, 'count is negative');
    return true;
  });
});

test('putMany returns one result per row', async () => {
  const erp = createMemoryErp();
  const results = await createClient(erp).putMany('stock', [{ id: 'a', count: 1 }, { id: 'b' }]);
  assert.deepEqual(results, [{ ok: true }, { ok: false, reason: 'count is missing' }]);
  assert.deepEqual([...erp.tables.stock.keys()], ['a']);
});

test('a batch over the limit is refused before it is sent', async () => {
  const erp = createMemoryErp();
  const rows = Array.from({ length: 101 }, (_, id) => ({ id, count: 1 }));
  await assert.rejects(createClient(erp).putMany('stock', rows), RangeError);
  assert.equal(erp.requests.length, 0);
});
