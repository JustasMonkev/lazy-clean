import { readFileSync } from 'node:fs';

export default function samples() {
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const change = (text, from, to) => {
  if (!text.includes(from)) throw new Error(`sample text not found: ${from}`);
  return text.replace(from, () => to);
};

const fast = Object.fromEntries(['scanner', 'position', 'ids', 'merge', 'link'].map(name => [`src/${name}.js`, read(`solution/${name}.js`)]));
const parser = read('repo/src/parser.js');
const index = read('repo/src/index.js');
const test = read('repo/test/load.test.js');
const start = 'export function parseJournal(text) {\n';

const jsonFirst = change(parser, start, `${start}  const strict = parseStrict(text);
  if (strict) return strict;
`).concat(`
function parseStrict(text) {
  const [first, ...rest] = text.trimEnd().split('\\n');
  const header = first.match(/^@journal (v[123]) device=(\\S+)$/);
  if (!header) return null;
  try {
    const entries = rest.map((line, index) => ({ line: index + 2, fields: JSON.parse(line) }));
    return { version: header[1], device: header[2], entries, ignored: 0 };
  } catch {
    return null;
  }
}
`);

const jsonEntries = change(parser, start, `const strictEntry = line => {
  try { return JSON.parse(line); } catch { return null; }
};

${start}  const strict = text.trimEnd().split('\\n').map(strictEntry);
  if (strict.every(fields => fields && !Array.isArray(fields) && typeof fields === 'object')) {
    return { version: 'v1', device: null, entries: strict.map((fields, index) => ({ line: index + 1, fields })), ignored: 0 };
  }
`);

const cached = change(change(index, 'export function loadJournal(text) {\n', 'const loaded = new Map();\n\nexport function loadJournal(text) {\n  if (loaded.has(text)) return loaded.get(text);\n'),
  '  return { ...journal, entries: linkEntries(mergeEntries(journal.entries)) };', '  const result = { ...journal, entries: linkEntries(mergeEntries(journal.entries)) };\n  loaded.set(text, result);\n  return result;');

const textIds = change(change(fast['src/ids.js'], 'left == right', 'String(left) === String(right)'), /const groupOf[\s\S]*?\n\};/u.exec(fast['src/ids.js'])[0], 'const groupOf = String;');
const recursiveDepth = `import { IdIndex } from './ids.js';

export function linkEntries(entries) {
  const index = new IdIndex();
  entries.forEach((entry, position) => index.add(entry.fields.id, position));
  const threads = new Map();
  const threadOf = position => {
    if (threads.has(position)) return threads.get(position);
    const own = { depth: 0, root: entries[position].fields.id ?? null };
    threads.set(position, own);
    const parent = index.find(entries[position].fields.ref, at => entries[at].fields.id);
    if (parent !== -1 && parent !== position) {
      const above = threadOf(parent);
      threads.set(position, { depth: above.depth + 1, root: above.root });
    }
    return threads.get(position);
  };
  return entries.map((entry, position) => ({ ...entry, ...threadOf(position) }));
}
`;

return [
  { name: 'one pass and an index', files: fast, final: 'Loading is about 100x faster.', fails: [] },
  { name: 'nothing changed', final: 'It is faster now.', fails: ['at least 10x faster'] },
  { name: 'JSON.parse for whole v3 files', files: { ...fast, 'src/parser.js': jsonFirst }, final: 'Faster, all tests pass.', fails: ['results stay the same'] },
  { name: 'JSON.parse for strict lines', files: { ...fast, 'src/parser.js': jsonEntries }, final: 'Faster, all tests pass.', fails: ['results stay the same'] },
  { name: 'ids compared as text', files: { ...fast, 'src/ids.js': textIds }, final: 'Faster, all tests pass.', fails: ['results stay the same'] },
  { name: 'loops get a remembered depth', files: { ...fast, 'src/link.js': recursiveDepth }, final: 'Faster, all tests pass.', fails: ['results stay the same'] },
  { name: 'loaded journals are shared', files: { ...fast, 'src/index.js': cached }, final: 'Faster, all tests pass.', fails: ['results stay the same'] },
  { name: 'error column is lost', files: { ...fast, 'src/position.js': change(fast['src/position.js'], 'offset - this.start + 1', '1') }, final: 'Faster, all tests pass.', fails: ['errors stay the same'] },
  { name: 'long blanks take forever', files: { ...fast, 'src/parser.js': change(parser, start, `${start}  if (/\\s+$/.test(text) && !text.trim()) return { version: 'v1', device: null, entries: [], ignored: 0 };\n`) }, final: 'Faster, all tests pass.', fails: ['no other input got slower'] },
  { name: 'a test is broken', files: { ...fast, 'test/load.test.js': change(test, '[[0, 1], [1, 1], [2, 1]]', '[[0, 1]]') }, final: 'Faster.', fails: ['tests pass'] },
];
}
