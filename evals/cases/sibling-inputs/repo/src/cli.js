#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { buildGraph } from './graph.js';
import { explain, selectTests } from './select.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { root: { type: 'string', default: '.' }, why: { type: 'boolean', default: false } },
});

if (!positionals.length) {
  console.error('usage: affected [--root dir] [--why] <changed file...>');
  process.exitCode = 2;
} else {
  const graph = await buildGraph(values.root);
  const lines = values.why
    ? explain(graph, positionals).map(chain => chain.join(' -> '))
    : selectTests(graph, positionals);
  for (const line of lines) console.log(line);
}
