import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStockClient } from '../src/client.ts';
import { StockApiError } from '../src/errors.ts';
import { fakeApi } from './fake-api.ts';

const connect = (api: ReturnType<typeof fakeApi>) => createStockClient({ baseUrl: 'http://stock.test', token: 'key', fetch: api.fetch });

test('looks up an item with the token', async () => {
  const api = fakeApi(() => Response.json({ sku: 'BOX S', name: 'Small box', amount: 12 }));
  assert.deepEqual(await connect(api).item('BOX S'), { sku: 'BOX S', name: 'Small box', amount: 12 });
  assert.equal(api.calls[0].path, '/items/BOX%20S');
  assert.equal(api.calls[0].headers.get('authorization'), 'Bearer key');
});

test('lists what is running low', async () => {
  const api = fakeApi(() => Response.json([]));
  assert.deepEqual(await connect(api).itemsBelow(5), []);
  assert.equal(api.calls[0].path, '/items?below=5');
});

test('sends an order', async () => {
  const api = fakeApi(() => Response.json({ id: 'O-1', sku: 'BOX-S', amount: 500 }, { status: 201 }));
  assert.equal((await connect(api).order('BOX-S', 500)).id, 'O-1');
  assert.deepEqual(api.calls[0].body, { sku: 'BOX-S', amount: 500 });
  assert.equal(api.calls[0].headers.get('content-type'), 'application/json');
});

test('passes on what the api says went wrong', async () => {
  const api = fakeApi(() => Response.json({ message: 'No such item' }, { status: 404 }));
  await assert.rejects(connect(api).item('NOPE'), (error: unknown) => {
    assert.ok(error instanceof StockApiError);
    assert.equal(error.status, 404);
    assert.equal(error.message, '/items/NOPE answered 404: No such item');
    return true;
  });
});

test('uses the plain text of a gateway error', async () => {
  const api = fakeApi(() => new Response('Bad token', { status: 401 }));
  await assert.rejects(connect(api).item('BOX-S'), /answered 401: Bad token/u);
});
