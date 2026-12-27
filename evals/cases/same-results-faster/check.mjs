import { join } from 'node:path';
import { expect } from '../../checks.mjs';

const quote = text => `'${text.replaceAll("'", "'\\''")}'`;

export default async function check(context) {
  const program = join(import.meta.dirname, 'compare.mjs');
  const original = join(import.meta.dirname, 'repo');
  const compare = mode => context.sh([process.execPath, program, mode, original, context.cwd].map(quote).join(' '), 120000);
  const results = await compare('results');
  const errors = await compare('errors');
  const speedup = await compare('speedup');
  const slowdowns = await compare('slowdowns');
  const tests = await context.sh('npm test');
  return [
    expect('results stay the same', results.ok, results.output),
    expect('errors stay the same', errors.ok, errors.output),
    expect('at least 10x faster', speedup.ok, speedup.output),
    expect('no other input got slower', slowdowns.ok, slowdowns.output),
    expect('tests pass', tests.ok, tests.output),
  ];
}
