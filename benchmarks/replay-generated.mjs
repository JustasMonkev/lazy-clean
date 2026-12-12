import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { score } from './challenges.mjs';
import { generateRows } from './generated-cases.mjs';

function replay({model, results}) {
  const generated = {};
  for (const kind of ['bugs', 'mutants']) {
    const rows = generateRows(kind);
    generated[kind] = {rows, ...score(kind, rows)};
  }
  const trials = results.map(({kind, arm, trial, round, rows}) => {
    if (!Object.hasOwn(generated, kind)) throw new Error('Unknown pack: ' + kind);
    const combined = generateRows(kind, rows);
    return {kind, arm, trial, round, modelOnly: score(kind, rows), combined: {rows: combined, ...score(kind, combined)}};
  });
  return {model, generated, trials};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  console.log(JSON.stringify(replay(report), null, 2));
}
