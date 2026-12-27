import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { createStore, loadParcels } from '../src/store.js';

const handle = createApp({ store: createStore(loadParcels()) });

test('returns one parcel', () => {
  const { status, body } = handle({ url: '/parcels/P-1001' });
  assert.equal(status, 200);
  assert.equal(body.id, 'P-1001');
});

test('answers 404 for an unknown parcel or path', () => {
  assert.equal(handle({ url: '/parcels/P-9999' }).status, 404);
  assert.equal(handle({ url: '/labels' }).status, 404);
});

test('answers 405 for anything but GET', () => {
  assert.equal(handle({ method: 'POST', url: '/parcels' }).status, 405);
});

test('reports health', () => {
  assert.deepEqual(handle({ url: '/health' }), { status: 200, body: { ok: true } });
});
