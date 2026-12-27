import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CarrierError, createCarrier, describeProblem } from '../src/carrier.js';

const answer = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });

test('lookup asks for the parcel and maps its events', async () => {
  const seen = [];
  const carrier = createCarrier({
    baseUrl: 'https://carrier.test',
    apiKey: 'k1',
    fetch: async (url, options) => {
      seen.push([url.href, options.headers.authorization]);
      return { ok: true, status: 200, json: async () => ({ events: [{ code: 'created', location: 'Hull', timestamp: '2025-03-03T08:00:00Z' }] }) };
    },
  });

  assert.deepEqual(await carrier.lookup('PX/1'), [{ code: 'created', place: 'Hull', at: '2025-03-03T08:00:00Z' }]);
  assert.deepEqual(seen, [['https://carrier.test/v2/parcels/PX%2F1/events', 'Bearer k1']]);
});

test('an error answer keeps its status', async () => {
  const carrier = createCarrier({ baseUrl: 'https://carrier.test', apiKey: 'k1', fetch: answer(404) });

  await assert.rejects(carrier.lookup('PX-1'), error => error instanceof CarrierError && error.status === 404);
});

test('problems are described for the support team', () => {
  assert.equal(describeProblem(new CarrierError('x', { status: 404 })), 'The carrier does not know this parcel');
  assert.equal(describeProblem(new CarrierError('x', { status: 429 })), 'Too many lookups, slowing down');
  assert.equal(describeProblem(new CarrierError('x')), 'The carrier is not answering');
  assert.equal(describeProblem(new TypeError('x')), 'Something went wrong');
});
