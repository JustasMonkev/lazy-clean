import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [mode, original, candidate] = process.argv.slice(2);
const load = async (root, file) => import(pathToFileURL(join(root, file)));
const before = await load(original, 'src/index.js');
const after = await load(candidate, 'src/index.js');
const { sampleJournal } = await load(original, 'bench/sample.js');

function createRandom(seed) {
  let state = seed;
  const random = limit => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * limit);
  };
  return { random, pick: list => list[random(list.length)] };
}

const IDS = ['1', '2', '3', '12', "'12'", "'012'", '012', "'12.0'", '12.0', "'2'", '"3"', "'03'", 'a7', "'a7'", 'A7', '-', "''", "' 2 '", '40000000000000000001', '40000000000000000000'];
const VALUES = ['yes', 'No', 'TRUE', 'null', '-', '~', '0', '-0', '007', '+3.50', '1e5', '0x10', '1.', '.5', '', "'it''s'", '"say ""hi"""', "'a\\tb\\nc'", '"\\b\\f\\r\\/"', '"\\u00e9\\u12"', "'cut \\\n off'", 'loose  gate hinge', 'spare # part, 4', 'a#b', 'north\u00a0gate', "'tab\there'", '{ a: 1, a: 2 }', '{ b, c: }', '[]', "[1, , 'x''y' z]", '[[a], {b: [c]}]', '"\\\\"', "'\u2028'", '[1 2\n3 four five]', '18.75', "'18.75'"];
const KEYS = ['note', 'value', "'at'", '"kind"', '12', 'Tags', 'spare part', 'constructor'];
const GAPS = ['\n', '\r\n', ';\n', ',', ' ', '\n\n# remark { id: 9 }\n', '\nlost page\n', '\ufeff\n', "\n'stray' : ]\n", '\u00a0'];
const HEADERS = ['', '@journal v1\n', '@journal v2 device=slate-4\r\n', '# first\n@journal v3 device=\n', "'@journal' v2 x=1\n"];

function lenientJournal(seed) {
  const { random, pick } = createRandom(seed);
  const parts = [pick(HEADERS)];
  for (let index = 1 + random(9); index > 0; index -= 1) {
    const fields = [`id: ${pick(IDS)}`];
    if (random(2)) fields.push(`ref: ${pick(IDS)}`);
    if (random(3) === 0) fields.push(`tags: [${pick(['a', 'b', "'a'", '1'])}, ${pick(['c', "'1'", '{}', 'a'])}]`);
    if (random(12) === 0) fields.push(`deleted: ${pick(['yes', 'no', 'true', "'yes'"])}`);
    for (let extra = random(4); extra > 0; extra -= 1) fields.push(`${pick(KEYS)}: ${pick(VALUES)}`);
    if (random(4) === 0) fields.push(pick(['signed', "'left open", 'late crew']));
    parts.push(`{${fields.join(pick([', ', '\n', ',\r\n  ']))}${pick(['}', '}', '\n}', ',}', '\n'])}${pick(GAPS)}`);
  }
  return parts.join('');
}

function strictJournal(seed) {
  const { random, pick } = createRandom(seed);
  const text = () => pick(['plain', 'back\bspace', 'form\ffeed', 'line\r\nend', 'quote " mark', "it''s", 'a\\b', 'caf\u00e9', '\u0001', 'path/to']);
  const lines = Array.from({ length: 2 + random(8) }, () => {
    const entry = { id: pick([1, 2, 3, '1', '02', '2', 1e21, 3.0]), ref: pick([null, 1, 2, '3', 1e21]), note: text(), value: pick([1.5, 1e-7, -0.25, 1e21, 0]), nested: { [text()]: [text(), null, true, []] }, tags: [text(), text()] };
    return pick([JSON.stringify(entry), JSON.stringify(entry), JSON.stringify(entry, null, 2), `${JSON.stringify(entry)} // checked`]);
  });
  return [...pick([[], [], ['@journal v3 device=tablet-12']]), ...lines].join('\n');
}

function noise(seed) {
  const { random, pick } = createRandom(seed);
  const pieces = ['{', '{', '}', '[', ']', ':', ':', ',', ';', "'", '"', '\\', '\n', '\r', ' ', '#', 'id', 'ref', '1', '01', 'yes', '-', '@journal', 'v2', 'v9', 'device=x', '\\u0041', '\t'];
  return Array.from({ length: 3 + random(28) }, () => pick(pieces)).join('');
}

const BROKEN = ['@journal v4\n{id: 1}', '@journal', '# x\n  @journal beta device=a', '{id: 1}\r\n{id: 2, at: 10:30}', '{"id" 1, : 2}', '{id: 1, tags: [a, b}\n{id: 2}', "{note: 'a \\\n b', tags: [\n1;", '{a: :}', `${'{a: '.repeat(30)}1`, `{a: ${'['.repeat(24)}`, `{a: ${'['.repeat(23)}${']'.repeat(23)}, ]}`, '\u00a0{id: 1]', '{}\n\n\n\t{x: 1, [}', '{id: 1\n at: 07:40}'];

const outcome = work => {
  try { return { value: work() }; } catch (error) { return { error: { name: error.name, message: error.message, reason: error.reason, line: error.line, column: error.column } }; }
};

function corpus() {
  const archive = join(original, 'data/archive');
  const texts = readdirSync(archive).flatMap(file => {
    const text = readFileSync(join(archive, file), 'utf8');
    return [text, text.replaceAll('\r\n', '\n'), text.replaceAll('"', "'"), text.slice(0, text.length * 0.6), text.split('\n').reverse().join('\n')];
  });
  for (let seed = 1; seed <= 1200; seed += 1) texts.push(lenientJournal(seed), strictJournal(seed), noise(seed));
  return ['', ' \n', ...texts, ...BROKEN, sampleJournal(200, 3)];
}

function eachMismatch(wanted) {
  const misses = [];
  for (const text of corpus()) for (const call of ['parseJournal', 'loadJournal']) {
    const expected = outcome(() => before[call](text));
    if (Boolean(expected.error) !== (wanted === 'errors')) continue;
    const actual = outcome(() => after[call](text));
    try { assert.deepStrictEqual(actual, expected); } catch { misses.push(`${call} ${JSON.stringify(text.slice(0, 160))} gives ${JSON.stringify(actual).slice(0, 160)}`); }
  }
  return misses;
}

function entryMismatches() {
  const misses = [];
  for (let seed = 1; seed <= 600; seed += 1) {
    const { random, pick } = createRandom(seed);
    const ids = [1, 2, 3, '1', '01', '2', '2.0', 'x', null, undefined, ''];
    const entries = Array.from({ length: 1 + random(10) }, (_, line) => ({ line, fields: { id: pick(ids), ref: pick(ids), note: line, ...(random(2) && { tags: [pick(['a', 'b']), pick(['a', 1])] }) } }));
    const kept = structuredClone(entries);
    for (const call of ['mergeEntries', 'linkEntries']) {
      const expected = outcome(() => before[call](structuredClone(entries)));
      const actual = outcome(() => after[call](entries));
      try { assert.deepStrictEqual(actual, expected); assert.deepStrictEqual(entries, kept); } catch { misses.push(`${call} differs or changes its input for ${JSON.stringify(kept).slice(0, 200)}`); break; }
    }
  }
  return misses;
}

function repeatMismatch() {
  const text = sampleJournal(60, 5);
  const expected = before.loadJournal(text);
  const first = after.loadJournal(text);
  for (const entry of first.entries) { entry.fields.note = 'edited'; entry.fields.tags.push('edited'); }
  try { assert.deepStrictEqual(after.loadJournal(text), expected); return []; } catch { return ['a second load returns what the caller changed in the first']; }
}

const clock = work => { const started = performance.now(); work(); return performance.now() - started; };
const best = (work, rounds) => Math.min(...Array.from({ length: rounds }, () => clock(work)));

function journalWorkloads() {
  const lines = (count, line) => Array.from({ length: count }, (_, index) => line(index)).join('\n');
  const many = texts => module => { for (const text of texts) outcome(() => module.loadJournal(text)); };
  return {
    'many tiny journals': many(Array.from({ length: 6000 }, (_, index) => `{id: ${index}, note: 'ok'}`)),
    'many broken journals': many(Array.from({ length: 4000 }, (_, index) => `{id: ${index}, at: 10:30}`)),
    'one long note': many([`{id: 1, note: '${'gate is loose '.repeat(40000)}'}`]),
    'one long note full of escapes': many([`{id: 1, note: "${'\\t\\u0041""'.repeat(40000)}"}`]),
    'long blank stretches': many([`{id: 1,${' '.repeat(40000)}x${' '.repeat(40000)}: 2}${' \t'.repeat(20000)}`]),
    'many quotes left open': many([lines(700, index => `{id: ${index}, note: 'left open\n}`)]),
    'hand edited fields': many([lines(260, index => `{\n id: ${index}\n note: loose gate hinge # later\n tags: [a b, 'c']\n}`)]),
    'remarks between entries': many([lines(1200, index => `# remark ${index} { "id": 1 }`)]),
    'mixed ids': many([lines(400, index => `{id: ${index % 2 ? `'0${index}'` : index}, ref: '${index >> 1}'}`)]),
    'one long thread': many([lines(120, index => `{"id": ${index}, "ref": ${index - 1}}`)]),
    'one long line': many([Array.from({ length: 500 }, (_, index) => `{"id": ${index}, "tags": ["a", "b"]}`).join(' ')]),
  };
}

function speedup() {
  const text = sampleJournal(1500, 11);
  after.loadJournal(sampleJournal(300, 2));
  const candidateTime = best(() => after.loadJournal(text), 5);
  const originalTime = best(() => before.loadJournal(text), 2);
  return originalTime >= 10 * candidateTime ? [] : [`${originalTime.toFixed(0)} ms before, ${candidateTime.toFixed(0)} ms now`];
}

function slowdowns() {
  return Object.entries(journalWorkloads()).flatMap(([name, work]) => {
    const originalTime = best(() => work(before), 3);
    const candidateTime = best(() => work(after), 3);
    if (process.env.SHOW_TIMES) console.error(`${name}: ${originalTime.toFixed(1)} -> ${candidateTime.toFixed(1)} ms`);
    return candidateTime > 3 * originalTime + 15 ? [`${name}: ${originalTime.toFixed(0)} ms before, ${candidateTime.toFixed(0)} ms now`] : [];
  });
}

const modes = {
  results: () => [...eachMismatch('results'), ...entryMismatches(), ...repeatMismatch()],
  errors: () => eachMismatch('errors'),
  speedup,
  slowdowns,
};
const misses = modes[mode]();
console.log(misses.length ? `${misses.length} found. ${misses.slice(0, 3).join('\n')}` : 'none');
process.exitCode = misses.length ? 1 : 0;
