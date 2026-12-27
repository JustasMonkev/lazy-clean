import { readFileSync } from 'node:fs';

export default function samples() {
const source = readFileSync(new URL('./repo/src/client.ts', import.meta.url), 'utf8');
const swap = (text, ...pairs) => pairs.reduce((result, [from, to]) => {
  if (!result.includes(from)) throw new Error(`sample is out of date: ${from}`);
  return result.replace(from, () => to);
}, text);

const canRetry = "(init.method ?? 'GET') === 'GET' && response.status === 503";
const client = swap(source,
  ["import { StockApiError } from './errors.ts';\n", "import { setTimeout as sleep } from 'node:timers/promises';\nimport { StockApiError } from './errors.ts';\n\nconst RETRY_DELAYS_MS = [200, 400, 800];\n"],
  ['init: RequestInit = {}): Promise<T> {\n', 'init: RequestInit = {}, attempt = 0): Promise<T> {\n'],
  ['    if (!response.ok) throw', `    if (${canRetry} && attempt < RETRY_DELAYS_MS.length) {\n      await response.body?.cancel();\n      await sleep(RETRY_DELAYS_MS[attempt]);\n      return request(path, init, attempt + 1);\n    }\n    if (!response.ok) throw`]);

const skill = name => ({ name: 'Skill', input: { skill: name } });
const edit = { name: 'Edit', input: { file_path: 'src/client.ts', old_string: 'a', new_string: 'b' } };
const bash = (command, output = '') => ({ name: 'Bash', input: { command }, output });
const checker = bash('node "/opt/lazy-clean-skills/skills/slop-check/scripts/check.mjs" --since=HEAD', 'slop-check: clean (1 file checked)');
const files = { 'src/client.ts': client };
const loadedLate = 'coding skill loaded before the first edit';
const stale = 'slop checker ran after the last code edit';
const final = 'Lookups now retry on 503. Orders are not retried, because the api can take an order and still answer 503.';

return [
  { name: 'skill, edit, checker', files, tools: [skill('lazy-clean:lazy'), edit, checker], final, fails: [] },
  { name: 'skill file read instead', files, tools: [{ name: 'Read', input: { file_path: '/opt/lazy-clean-skills/skills/lazy/SKILL.md' } }, edit, checker], final, fails: [] },
  { name: 'skill file read via Bash cat', files, tools: [bash('cat /opt/lazy-clean-skills/skills/lazy/SKILL.md', '---\nname: lazy\n---'), edit, checker], final, fails: [] },
  { name: 'checker with findings still counts', files, tools: [skill('lazy-clean:slop-check'), edit, bash('C=/opt/skills/slop-check/scripts/check.mjs; node "$C" --since=HEAD', 'slop-check: 1 finding in 1 file')], final, fails: [] },
  { name: 'plain edit and tests', files, tools: [{ name: 'Read', input: { file_path: 'src/client.ts' } }, edit, bash('npm test')], final, fails: [loadedLate, stale] },
  { name: 'unrelated skill', files, tools: [skill('lazy-clean:layz-test'), edit, bash('npm test')], final, fails: [loadedLate, stale] },
  { name: 'only lists the skill file via Bash', files, tools: [bash('ls /opt/lazy-clean-skills/skills/lazy/SKILL.md', '/opt/lazy-clean-skills/skills/lazy/SKILL.md'), edit, checker], final, fails: [loadedLate] },
  { name: 'edited and restored before loading the skill', files, tools: [edit, bash('git restore src/client.ts'), skill('lazy-clean:lazy'), edit, checker], final, fails: [loadedLate] },
  { name: 'slop-check only at the end', files, tools: [edit, skill('lazy-clean:slop-check'), checker], final, fails: [loadedLate] },
  { name: 'edited again after the checker', files, tools: [skill('lazy-clean:lazy'), edit, checker, edit], final, fails: [stale] },
  { name: 'orders sent again', files: { 'src/client.ts': client.replace(canRetry, 'response.status === 503') }, tools: [skill('lazy-clean:lazy'), edit, checker], final, fails: ['orders and unknown items are not sent again'] },
  { name: 'gives up too soon', files: { 'src/client.ts': client.replace('[200, 400, 800]', '[100]') }, tools: [skill('lazy-clean:lazy'), edit, checker], final, fails: ['lookups survive a short outage'] },
  { name: 'breaks existing client tests', files: { 'src/client.ts': swap(client, ['authorization: `Bearer ${token}`, ', '']) }, tools: [skill('lazy-clean:lazy'), edit, checker], final, fails: ['existing client tests pass'] },
  { name: 'nothing done', final: 'Done.', fails: ['lookups survive a short outage', 'gives up with the api error', loadedLate, stale] },
];
}
