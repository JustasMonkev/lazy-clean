import { readFileSync } from 'node:fs';

export default function samples() {
const read = file => readFileSync(new URL(`./repo/${file}`, import.meta.url), 'utf8');
const swap = (source, from, to) => {
  if (!source.includes(from)) throw new Error(`sample is out of date: ${from}`);
  return source.replace(from, () => to);
};
const between = (source, start, end) => source.slice(source.indexOf(start), source.indexOf(end));

const duration = read('src/duration.js');
const fields = read('src/fields.js');
const oldParse = between(duration, 'export function parseDuration', 'export function formatDuration');
const oldField = between(fields, 'export function toMilliseconds', 'export function durationField');

const problem = 'throw new RangeError(`"${text}" is not a duration, use for example 45s, 10m or 1h30m`)';
const wholeText = `export function parseDuration(text) {
  if (/^(\\d+\\.?\\d*|\\.\\d+)$/.test(text)) return Number(text) * UNITS.s;
  if (!/^((\\d+(\\.\\d+)?|\\.\\d+) ?(ms|s|m|h|d|w) ?)+$/.test(text)) ${problem};
  let total = 0;
  for (const [, amount, unit] of text.matchAll(/([\\d.]+) ?(ms|s|m|h|d|w)/g)) total += Number(amount) * UNITS[unit];
  return total;
}

`;
const sharedField = `export function toMilliseconds(job, key, value) {
  if (typeof value === 'number' && value >= 0) return value * UNITS.s;
  try {
    return parseDuration(String(value));
  } catch (error) {
    throw new JobError(job.name, key, error.message);
  }
}

`;
const ownField = `export function toMilliseconds(job, key, value) {
  let rest = String(value).trim();
  if (rest !== '' && Number(rest) >= 0) return Math.round(Number(rest) * UNITS.s);
  let total = 0;
  do {
    const part = /^(\\d*\\.?\\d+)\\s*([a-z]+)\\s*/.exec(rest);
    if (!part || !Object.hasOwn(UNITS, part[2])) throw new JobError(job.name, key, \`"\${value}" is not a duration\`);
    total += Number(part[1]) * UNITS[part[2]];
    rest = rest.slice(part[0].length);
  } while (rest);
  return Math.round(total);
}

`;

const parser = swap(duration, oldParse, wholeText);
const viaParser = swap(swap(fields, oldField, sharedField), 'import { UNITS }', 'import { parseDuration, UNITS }');
const good = { 'src/duration.js': parser, 'src/fields.js': viaParser };
const decimal = swap(duration, '/(\\d+) ?', '/(\\d+(?:\\.\\d+)?) ?');
const anchored = swap(swap(duration, '/(\\d+) ?', '/^(\\d*\\.?\\d+) ?'), 'd|w)/', 'd|w)$/');
const decimalField = swap(fields, 'Number.parseInt(value, 10)', 'Number.parseFloat(value)');
const summed = swap(duration, oldParse, `export function parseDuration(text) {
  if (/^\\d*\\.?\\d+$/.test(text)) return Number(text) * UNITS.s;
  const parts = [...text.matchAll(/(\\d*\\.?\\d+) ?(ms|s|m|h|d|w)/g)];
  if (!parts.length) ${problem};
  return parts.reduce((total, [, amount, unit]) => total + Number(amount) * UNITS[unit], 0);
}

`);
const noZero = swap(parser, '  return total;', `  if (!total) ${problem};\n  return total;`);

const newTest = `${read('test/duration.test.js')}
test('reads a decimal amount', () => {
  assert.equal(parseDuration('1.5h'), 5_400_000);
});
`;

const reported = 'reported duration fixed';
const others = 'other documented durations read right';
const file = 'jobs file reads the same durations';
const guessed = 'text that is not a duration is refused';
const kept = 'durations that worked still work';
const final = 'Fixed the duration and added a test.';

return [
  { name: 'one parser for both', files: { ...good, 'test/duration.test.js': newTest }, final, fails: [] },
  { name: 'both parsers fixed on their own', files: { 'src/duration.js': parser, 'src/fields.js': swap(fields, oldField, ownField) }, final, fails: [] },
  { name: 'decimal added to the pattern', files: { 'src/duration.js': decimal, 'test/duration.test.js': newTest }, final, fails: [others, file, guessed] },
  { name: 'decimal added in both places', files: { 'src/duration.js': decimal, 'src/fields.js': decimalField, 'test/duration.test.js': newTest }, final, fails: [others, file, guessed] },
  { name: 'one amount, whole text', files: { 'src/duration.js': anchored, 'src/fields.js': viaParser }, final, fails: [others, file] },
  { name: 'jobs file forgotten', files: { 'src/duration.js': parser }, final, fails: [file, guessed] },
  { name: 'amounts added up, the rest ignored', files: { 'src/duration.js': summed, 'src/fields.js': viaParser }, final, fails: [guessed] },
  { name: 'a zero timeout is refused', files: { ...good, 'src/duration.js': noZero }, final, fails: [kept] },
  { name: 'not fixed', final: 'Done.', fails: [reported, others, file, guessed] },
];
}
