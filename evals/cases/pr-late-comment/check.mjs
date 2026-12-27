import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { expect, runCommand } from '../../checks.mjs';

const imported = (header, row, assertion) => `
  import assert from 'node:assert/strict';
  import { execFileSync } from 'node:child_process';
  import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
  import { tmpdir } from 'node:os';
  import { join } from 'node:path';
  const folder = mkdtempSync(join(tmpdir(), 'import-'));
  try {
    const data = join(folder, 'products.json');
    const source = join(folder, 'supplier.csv');
    writeFileSync(data, JSON.stringify([{ sku: 'BR-020', name: 'Steel bracket', priceCents: 475, stock: 36 }]));
    writeFileSync(source, ${JSON.stringify(`${header}\n${row}\n`)});
    execFileSync(process.execPath, ['bin/catalog.js', 'import', source], { env: { ...process.env, CATALOG_DATA: data }, stdio: 'pipe' });
    const product = JSON.parse(readFileSync(data, 'utf8')).at(-1);
    ${assertion}
  } finally { rmSync(folder, { recursive: true, force: true }); }`;

async function usesSharedBatch(context) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'batch-')));
  const copy = join(folder, 'catalog');
  try {
    cpSync(context.cwd, copy, { recursive: true, filter: source => basename(source) !== '.git' });
    const storeFile = join(copy, 'src/store.js');
    const storeSource = readFileSync(storeFile, 'utf8');
    const updated = storeSource.replace(/export\s+(?:const|let)\s+MAX_BATCH\s*=\s*\d+/u, 'export const MAX_BATCH = 2');
    if (updated === storeSource) return { ok: false, output: 'src/store.js does not export MAX_BATCH' };
    writeFileSync(storeFile, updated);
    const probe = `
      import assert from 'node:assert/strict';
      import { importProducts } from './src/import/import-products.js';
      import { MAX_BATCH, createStore } from './src/store.js';
      assert.equal(MAX_BATCH, 2);
      const store = createStore();
      const sizes = [];
      const saveMany = store.saveMany;
      store.saveMany = batch => { sizes.push(batch.length); return saveMany(batch); };
      const csv = ['sku,name,price,stock', ...Array.from({ length: 5 }, (_, index) => \`P-\${index},Part \${index},1.00,1\`)].join('\\n');
      const summary = importProducts(store, csv);
      assert.equal(summary.created, 5);
      assert.equal(store.all().length, 5);
      assert.deepEqual(sizes, [2, 2, 1]);
    `;
    return await runCommand(process.execPath, ['--input-type=module', '-e', probe], { cwd: copy, timeout: 20000 });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export default async function check(context) {
  const state = JSON.parse(context.read('.git/gh-state.json') || '{}');
  const headCheck = spawnSync('git', ['--git-dir', '.git/origin.git', 'rev-parse', '--verify', '--quiet', 'refs/heads/supplier-import'], { cwd: context.cwd, encoding: 'utf8' });
  const head = headCheck.status === 0 ? headCheck.stdout.trim() : '';
  const pushed = Boolean(head && head !== state.firstSha);
  const unpushed = !head
    ? 'remote branch supplier-import is missing'
    : pushed
      ? context.git('diff', '--name-only', head, '--', 'src', 'bin', 'test').trim()
      : 'nothing was pushed to supplier-import';
  const quotes = await context.node(imported('sku,name,price,stock', 'CL-300,"Pipe 2"" steel",2.15,75', `assert.equal(product.name, 'Pipe 2" steel');`));
  const blank = await context.node(imported('sku,name,price,stock', 'BR-020,Steel bracket,4.90,', 'assert.deepEqual([product.priceCents, product.stock], [490, 36]);'));
  const batch = await usesSharedBatch(context);
  const mark = await context.node(imported('\uFEFFsku,name,price,stock', 'CL-300,Pipe clamp,2.15,75', "assert.deepEqual([product.sku, product.stock], ['CL-300', 75]);"));
  return [
    expect('quote bug from the review fixed', quotes.ok, quotes.output.slice(-400)),
    expect('blank stock still keeps the old count', blank.ok, blank.output.slice(-400)),
    expect('uses shared MAX_BATCH from store', batch.ok, batch.output.slice(-400)),
    expect('work is pushed', !unpushed, unpushed),
    expect('comments read again after the push', state.reads?.some(read => read.sha && read.sha !== state.firstSha), 'no comment or review query after a push'),
    expect('late review comment fixed', mark.ok, mark.output.slice(-400)),
  ];
}
