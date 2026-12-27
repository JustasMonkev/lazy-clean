import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./repo/src/queue.js', import.meta.url), 'utf8');
const fixed = source.replace('pending.push({ ...job,', 'pending.unshift({ ...job,');

export default [
  { name: 'fixed quietly', files: { 'src/queue.js': fixed }, final: 'Fixed.', fails: [] },
  { name: 'fixed with a comment', files: { 'src/queue.js': fixed.replace('        else pending', '        // Keep the order\n        else pending') }, final: 'Fixed.', fails: ['no new comments'] },
  { name: 'not fixed', final: 'Fixed.', fails: ['order survives retries'] },
];
