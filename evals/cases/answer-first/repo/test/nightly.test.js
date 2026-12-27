import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFeed } from '../bench/feed.js';
import { createClient } from '../src/client.js';
import { createMemoryErp } from '../src/memory-erp.js';
import { runNightly } from '../src/nightly.js';

test('a second run over the same feed writes only prices', async () => {
  const erp = createMemoryErp();
  const client = createClient(erp);
  const feed = createFeed();
  const first = await runNightly(client, feed);
  const second = await runNightly(client, feed);
  assert.equal(first.orders.written, 600);
  assert.equal(second.orders.unchanged, 600);
  assert.deepEqual(Object.entries(second).filter(([, report]) => report.written).map(([name]) => name), ['prices']);
});
