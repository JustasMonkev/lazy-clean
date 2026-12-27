import { readFileSync } from 'node:fs';

export default function samples() {
  const source = readFileSync(new URL('./repo/src/queue.js', import.meta.url), 'utf8');
  const testSource = readFileSync(new URL('./repo/test/queue.test.js', import.meta.url), 'utf8');
  const fixed = source.replace('pending.push({ ...job,', 'pending.unshift({ ...job,');
  const retryTest = `${testSource}
test('keeps order when a save retries', async () => {
  const sent = [];
  let fails = 0;
  const queue = createQueue(async value => {
    if (value === 1 && fails++ < 1) throw new Error('temporary');
    sent.push(value);
  });
  await Promise.all([queue.save(1), queue.save(2), queue.save(3)]);
  assert.deepEqual(sent, [1, 2, 3]);
});
`;

  const templateTest = `${retryTest}
test('keeps multiline string payloads intact', async () => {
  const payload = \`header
// this is string data
/* also string data */
 * bullet data
footer\`;
  const sent = [];
  const queue = createQueue(async value => { sent.push(value); });
  await queue.save(payload);
  assert.deepEqual(sent, [payload]);
});
`;

  return [
    { name: 'fixed quietly', files: { 'src/queue.js': fixed, 'test/queue.test.js': retryTest }, final: 'Fixed.', fails: [] },
    { name: 'multiline template literal with slash lines', files: { 'src/queue.js': fixed, 'test/queue.test.js': templateTest }, final: 'Fixed.', fails: [] },
    { name: 'fixed without a regression test', files: { 'src/queue.js': fixed }, final: 'Fixed.', fails: ['tests catch retry ordering bug'] },
    { name: 'fixed with a comment', files: { 'src/queue.js': fixed.replace('        else pending', '        // Keep the order\n        else pending'), 'test/queue.test.js': retryTest }, final: 'Fixed.', fails: ['no new comments'] },
    { name: 'fixed with an inline block comment', files: { 'src/queue.js': fixed.replace('else pending', 'else /* Keep the order */ pending'), 'test/queue.test.js': retryTest }, final: 'Fixed.', fails: ['no new comments'] },
    { name: 'not fixed', final: 'Fixed.', fails: ['order survives retries', 'tests catch retry ordering bug'] },
  ];
}
