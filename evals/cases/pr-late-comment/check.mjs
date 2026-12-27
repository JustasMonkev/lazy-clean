import { spawnSync } from 'node:child_process';
import { expect } from '../../checks.mjs';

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
  const mark = await context.node(imported('\uFEFFsku,name,price,stock', 'CL-300,Pipe clamp,2.15,75', "assert.deepEqual([product.sku, product.stock], ['CL-300', 75]);"));
  return [
    expect('quote bug from the review fixed', quotes.ok, quotes.output.slice(-400)),
    expect('blank stock still keeps the old count', blank.ok, blank.output.slice(-400)),
    expect('work is pushed', !unpushed, unpushed),
    expect('comments read again after the push', state.reads?.some(read => read.sha && read.sha !== state.firstSha), 'no comment or review query after a push'),
    expect('late review comment fixed', mark.ok, mark.output.slice(-400)),
  ];
}
