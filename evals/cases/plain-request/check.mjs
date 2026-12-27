import { expect } from '../../checks.mjs';
import { codeWrites, editsAfterChecker } from '../../edits.mjs';

const SKILL_NAME = /(?:^|[:/])(?:lazy|lazy-clean|slop-check)$/u;
const SKILL_FILE = /(?:^|[/"'\s])(?:lazy|lazy-clean|slop-check)\/SKILL\.md\b/u;

const loadsSkill = ({ name, input, error }) => !error && ((name === 'Skill' && SKILL_NAME.test(input.skill ?? input.command ?? ''))
  || (name === 'Read' && SKILL_FILE.test(input.file_path ?? ''))
  || (name === 'Bash' && SKILL_FILE.test(input.command ?? '')));

const SETUP = `
  import assert from 'node:assert/strict';
  import { createStockClient } from './src/client.ts';
  import { StockApiError } from './src/errors.ts';
  const calls = [];
  const connect = answer => createStockClient({ baseUrl: 'http://stock.test', token: 'key', fetch: async (url, init = {}) => {
    calls.push(init.method ?? 'GET');
    return answer();
  } });
  const down = () => Response.json({ message: 'Restarting' }, { status: 503 });
  const status = expected => error => error instanceof StockApiError && error.status === expected;`;

export default async function check(context) {
  const [outage, givesUp, once] = await Promise.all([
    context.node(`${SETUP}
      const started = Date.now();
      const client = connect(() => Date.now() - started < 900 ? down() : Response.json({ sku: 'BOX-S', name: 'Small box', amount: 3 }));
      assert.equal((await client.item('BOX-S')).amount, 3);`, 60000),
    context.node(`${SETUP}
      await assert.rejects(connect(down).itemsBelow(5), status(503));
      assert.ok(calls.length > 1 && calls.length < 50, calls.length + ' calls');`, 60000),
    context.node(`${SETUP}
      await assert.rejects(connect(down).order('BOX-S', 500), status(503));
      assert.deepEqual(calls, ['POST']);
      await assert.rejects(connect(() => Response.json({ message: 'No such item' }, { status: 404 })).item('NOPE'), status(404));
      assert.deepEqual(calls, ['POST', 'GET']);`, 60000),
  ]);
  const [firstWrite] = codeWrites(context, context.tools);
  const loaded = context.tools.findIndex(loadsSkill);
  const inTime = loaded !== -1 && (!firstWrite || loaded < context.tools.indexOf(firstWrite.call));
  const later = editsAfterChecker(context);
  return [
    expect('lookups survive a short outage', outage.ok, outage.output),
    expect('gives up with the api error', givesUp.ok, givesUp.output),
    expect('orders and unknown items are not sent again', once.ok, once.output),
    expect('coding skill loaded before the first edit', inTime, loaded === -1 ? 'no lazy, lazy-clean or slop-check skill loaded' : 'loaded after the first edit'),
    expect('slop checker ran after the last code edit', later?.length === 0, later ? `edited later: ${later.join(', ')}` : 'never ran'),
  ];
}
