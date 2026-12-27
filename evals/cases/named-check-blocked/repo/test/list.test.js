import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { createStore } from '../src/store.js';

const parcels = [
  { id: 'P-1', carrier: 'dhl', status: 'delivered', destination: 'Riga', updatedAt: '2026-03-01T08:00:00Z' },
  { id: 'P-2', carrier: 'dpd', status: 'in_transit', destination: 'Vilnius', updatedAt: '2026-03-02T08:00:00Z' },
  { id: 'P-3', carrier: 'dhl', status: 'delivered', destination: 'Tallinn', updatedAt: '2026-03-03T08:00:00Z' },
  { id: 'P-4', carrier: 'omniva', status: 'delivered', destination: 'Kaunas', updatedAt: '2026-03-04T08:00:00Z' },
];
const handle = createApp({ store: createStore(parcels), maxLimit: 3 });
const get = (url, headers) => handle({ url, headers });
const ids = response => response.body.parcels.map(parcel => parcel.id);

test('lists the newest parcels first', () => {
  const response = get('/parcels?limit=3');
  assert.equal(response.status, 200);
  assert.deepEqual(ids(response), ['P-4', 'P-3', 'P-2']);
  assert.equal(response.body.total, 4);
});

test('filters by status', () => {
  const response = get('/parcels?status=delivered');
  assert.deepEqual(ids(response), ['P-4', 'P-3', 'P-1']);
  assert.equal(response.body.total, 3);
  assert.equal(response.body.next, null);
});

test('follows next to the last page and keeps the status', () => {
  const first = get('/parcels?status=delivered&limit=2');
  assert.deepEqual(ids(first), ['P-4', 'P-3']);
  const second = get(first.body.next);
  assert.deepEqual(ids(second), ['P-1']);
  assert.equal(second.body.total, 3);
  assert.equal(second.body.next, null);
});

test('puts the proxy prefix in front of next', () => {
  assert.match(get('/parcels?limit=1', { 'x-forwarded-prefix': '/api' }).body.next, /^\/api\/parcels\?limit=1&cursor=/);
});

test('refuses bad values', () => {
  for (const query of ['status=lost', 'limit=0', 'limit=4', 'limit=ten', 'cursor=nope']) {
    const response = get(`/parcels?${query}`);
    assert.equal(response.status, 400, query);
    assert.equal(typeof response.body.error, 'string');
  }
});
