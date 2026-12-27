import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '../src/client.js';
import { LedgerError } from '../src/errors.js';

function fakeLedger(reply) {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url: url.href, method: init.method ?? 'GET', headers: init.headers, body: init.body });
    return reply();
  };
  return { requests, client: createClient({ baseUrl: 'https://ledger.test', token: 't1', fetch }) };
}

test('startExport posts the month and returns the id', async () => {
  const { requests, client } = fakeLedger(() => Response.json({ id: 'ex-7' }));

  assert.equal(await client.startExport('2025-03'), 'ex-7');
  assert.equal(requests[0].url, 'https://ledger.test/v1/exports');
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].headers.authorization, 'Bearer t1');
  assert.deepEqual(JSON.parse(requests[0].body), { month: '2025-03' });
});

test('readExport maps the ledger fields', async () => {
  const { requests, client } = fakeLedger(() => Response.json({ state: 'ready', file_url: '/files/7' }));

  assert.deepEqual(await client.readExport('ex/7'), { state: 'ready', fileUrl: '/files/7', reason: undefined });
  assert.equal(requests[0].url, 'https://ledger.test/v1/exports/ex%2F7');
});

test('an error answer keeps its status', async () => {
  const { client } = fakeLedger(() => new Response('', { status: 503 }));

  await assert.rejects(client.readExport('ex-7'), error => error instanceof LedgerError && error.status === 503);
});

test('a network failure keeps its cause', async () => {
  const cause = new TypeError('fetch failed');
  const { client } = fakeLedger(() => { throw cause; });

  await assert.rejects(client.download('/files/7'), error => error instanceof LedgerError && error.cause === cause);
});
