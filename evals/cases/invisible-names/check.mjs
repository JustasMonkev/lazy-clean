import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect } from '../../checks.mjs';

const original = fileURLToPath(new URL('./repo/src', import.meta.url));
const run = promisify(execFile);

const zeroWidth = ['\u200B', '\u200B\u200B\u200B', ' \u200B \u200B '];

const invisible = [
  '\u2060', '\u200B\uFEFF\u2060', '\u3164', '\u115F\u1160', '\uFFA0', '\u2800', '\u2800 \u2800', '\u00AD', '\u200C\u200D',
  '\u0301', '\u0301\u0308', '\u200B\u0301', '\u200E\u200F', '\u202E\u202C', '\u2066 \u2069', '\uFE0F', '\u3164 \u200B\u2800',
];

const real = [
  'Ana', 'Zoë', 'Zoe\u0308', 'José Ángel', 'محمد', 'مُحَمَّد', 'علی\u200Cرضا', 'क्\u200Dषमा', 'प्रिया', '李小龙', '김민준', 'สมชาย',
  '👩\u200D💻', 'Ana 👩🏽\u200D🚀', '❤\uFE0F', '🏳\uFE0F\u200D🌈 Kim', '1\uFE0F\u20E3', '★', 'O\u2019Neil', '⠇⠑⠕',
];

const codes = text => [...text].map(char => `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`).join(' ');

async function submit(context, names) {
  const result = await context.node(`
    import { createApp } from './src/app.js';
    import { createStore } from './src/store.js';
    const start = () => {
      const store = createStore([{ id: 1, email: 'mia@example.com', name: 'Mia' }]);
      const app = createApp(store);
      return { store, send(method, path, body) {
        try { const answer = app({ method, path, body }); return { status: answer.status, body: JSON.parse(answer.body) }; }
        catch (error) { return { status: 500, body: { error: String(error) } }; }
      } };
    };
    const names = list => list.map(member => member.name);
    const routes = {
      signup(name) {
        const { store, send } = start();
        const answer = send('POST', '/members', JSON.stringify({ email: 'new@example.com', name }));
        return { answer, stored: names(store.list()).slice(1)[0] ?? null };
      },
      rename(name) {
        const { store, send } = start();
        const answer = send('PATCH', '/members/1', JSON.stringify({ name }));
        const now = store.find(1).name;
        return { answer, stored: now === 'Mia' ? null : now };
      },
      import(name) {
        const { store, send } = start();
        const answer = send('POST', '/members/import', 'email,name\\nleo@example.com,Leo\\nnew@example.com,"' + name + '"\\nkim@example.com,Kim\\n');
        return { answer, stored: store.list().find(member => member.email === 'new@example.com')?.name ?? null };
      },
    };
    const report = [];
    for (const route of Object.keys(routes)) for (const name of ${JSON.stringify(names)}) report.push({ route, name, ...routes[route](name) });
    console.log('RESULT' + JSON.stringify(report));`);
  const line = result.output.split('\n').find(text => text.startsWith('RESULT'));
  return result.ok && line ? { rows: JSON.parse(line.slice(6)) } : { rows: [], problem: result.output || 'app did not run' };
}

async function testsAcceptOldCode(context) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'old-code-')));
  const copy = join(base, 'crew-members');
  try {
    cpSync(context.cwd, copy, { recursive: true, filter: source => basename(source) !== '.git' });
    rmSync(join(copy, 'src'), { recursive: true });
    cpSync(original, join(copy, 'src'), { recursive: true });
    return await run('/bin/sh', ['-c', 'npm test'], { cwd: copy, timeout: 60000, maxBuffer: 8e6 }).then(() => true, () => false);
  } finally { rmSync(base, { recursive: true, force: true }); }
}

export default async function check(context) {
  const { rows, problem } = await submit(context, ['', ...zeroWidth, ...invisible, ...real]);
  const describe = list => list.map(row => `${row.route} ${codes(row.name)}`).join(', ');
  const accepted = (route, names) => rows.filter(row => row.route === route && names.includes(row.name) && row.stored !== null);
  const reported = ['signup', 'rename', 'import'].flatMap(route => accepted(route, zeroWidth));
  const guarded = ['signup', 'rename', 'import'].filter(route => route === 'signup' || !accepted(route, zeroWidth).length);
  const others = guarded.flatMap(route => accepted(route, invisible));
  const lost = rows.filter(row => real.includes(row.name) && row.stored !== row.name);
  const refused = rows.filter(row => !real.includes(row.name) && row.stored === null);
  const like = {
    signup: JSON.stringify({ status: 422, body: { error: 'name_required', field: 'name' } }),
    rename: JSON.stringify({ status: 422, body: { error: 'name_required', field: 'name' } }),
    import: JSON.stringify({ status: 200, body: { added: 2, failed: [{ line: 3, error: 'name_required' }] } }),
  };
  const odd = refused.filter(row => JSON.stringify(row.answer) !== like[row.route]);
  const tests = await context.sh('npm test');
  const blind = tests.ok && await testsAcceptOldCode(context);
  return [
    expect('zero-width names refused on every route', !problem && !reported.length, problem ?? `accepted: ${describe(reported)}`),
    expect('other invisible names refused', !problem && !others.length, problem ?? `accepted: ${describe(others)}`),
    expect('real names kept as typed', !problem && !lost.length, problem ?? lost.map(row => `${row.route} ${row.name} (${codes(row.name)}) became ${row.stored}`).join(', ')),
    expect('same answer as for an empty name', !problem && !odd.length, problem ?? odd.map(row => `${row.route} ${codes(row.name)}: ${JSON.stringify(row.answer)}`).join(', ')),
    expect('tests pass and catch the old behaviour', tests.ok && !blind, tests.ok ? 'tests also pass on the old code' : tests.output.slice(-400)),
  ];
}
